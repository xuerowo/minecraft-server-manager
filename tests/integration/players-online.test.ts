import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';
import { exists } from '@lib/files';
import { PlayerService } from '@lib/manager/PlayerService';
import { offlineUuid } from '@lib/playerLists';
import { updateProperties } from '@lib/propertiesFile';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('players-online');
});

const PORT = 25752;
const PROTOCOL_1_8 = 47;

const text = (value: string): Buffer =>
  Buffer.concat([Buffer.from([Buffer.byteLength(value)]), Buffer.from(value)]);

const packet = (...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([body.length]), body]);
};

const join18 = async (name: string): Promise<Socket> => {
  const socket = connect({ host: '127.0.0.1', port: PORT });
  onTestFinished(() => void socket.destroy());
  await once(socket, 'connect');
  socket.on('error', () => undefined).resume();
  const port = Buffer.alloc(2);
  port.writeUInt16BE(PORT);
  socket.write(packet(Buffer.from([0, PROTOCOL_1_8]), text('127.0.0.1'), port, Buffer.from([2])));
  socket.write(packet(Buffer.from([0]), text(name)));
  return socket;
};

test('正在玩的人會列出來，一鍵白名單只加玩過的人，踢出要真的離線才算', async () => {
  const { manager, servers, create } = await openWorkspace(guard);
  const players = new PlayerService(manager);
  const id = await create('在線測試', '1.8.9', PORT);
  const directory = join(servers, id);
  await updateProperties(directory, { 'online-mode': 'false' });
  await manager.get(id).refreshFacts();
  await players.setOp(id, 'NeverHere', true);
  await manager.start(id);
  const server = manager.get(id);
  await expect.poll(() => server.state, { timeout: 120_000 }).toBe('running');

  await join18('RealPlayer');
  await expect.poll(() => server.players.has('RealPlayer'), { timeout: 20_000 }).toBe(true);
  const record = async (name: string) =>
    (await players.directory(id)).players.find(player => player.name === name);
  expect(await record('RealPlayer')).toMatchObject({
    uuid: offlineUuid('RealPlayer'),
    online: true,
    whitelisted: false,
  });

  expect(await players.whitelistEveryone(id)).toBe(1);
  expect(await record('RealPlayer')).toMatchObject({ whitelisted: true });
  expect(await record('NeverHere')).toMatchObject({ whitelisted: false });
  expect((await players.directory(id)).whitelistEnabled).toBe(true);

  await players.setOp(id, 'RealPlayer', true);
  expect((await record('RealPlayer'))?.op).toBeDefined();
  await players.setOp(id, 'RealPlayer', false);
  expect((await record('RealPlayer'))?.op).toBeUndefined();
  await players.setBanned(id, 'RealPlayer', '亂拆房子');
  expect(await record('RealPlayer')).toMatchObject({
    uuid: offlineUuid('RealPlayer'),
    ban: { reason: '亂拆房子' },
  });
  await expect.poll(() => server.players.size).toBe(0);
  await players.setBanned(id, 'RealPlayer', null);
  expect((await record('RealPlayer'))?.ban).toBeUndefined();

  await join18('RealPlayer');
  await expect.poll(() => server.players.has('RealPlayer'), { timeout: 20_000 }).toBe(true);
  await players.kick(id, 'RealPlayer', 'bye');
  expect(server.players.size).toBe(0);
  const saved = join(server.worldDirectory, 'playerdata', `${offlineUuid('RealPlayer')}.dat`);
  await expect.poll(() => exists(saved)).toBe(true);
  await expect.poll(async () => (await record('RealPlayer'))?.lastSeen ?? 0).toBeGreaterThan(0);
  await manager.stop(id);
}, 240_000);
