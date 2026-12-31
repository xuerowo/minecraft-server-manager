import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { exists } from '@lib/files';
import { PlayerService } from '@lib/manager/PlayerService';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('players-legacy');
});

test('1.7.6 以前的伺服器讀得懂我們寫的文字名單，它改寫後我們也讀得懂', async () => {
  const { manager, backups, servers, create, stop } = await openWorkspace(guard);
  const players = new PlayerService(manager);
  const id = await create('舊版名單', '1.6.4', 25753);
  await players.banIp(id, '203.0.113.7', 'spam');
  await players.setWhitelisted(id, 'Before', true);
  await players.setWhitelisted(id, 'Removed', true);
  await manager.start(id);
  const server = manager.get(id);
  await expect.poll(() => server.state, { timeout: 100_000 }).toBe('running');
  for (const command of [
    'whitelist add friend',
    'whitelist remove removed',
    'ban Stranger no',
    'ban-ip 203.0.113.8',
    'pardon-ip 203.0.113.7',
  ])
    server.send(command);
  server.runCommand('say 你好');
  await stop(id);
  const log = (await server.history()).map(line => line.text);
  expect(log).toContain('[Server] 你好');
  expect((await backups.list(id)).map(info => info.reason)).toEqual(['after-stop']);

  const { players: listed, ipBans } = await players.directory(id);
  expect(ipBans.map(ban => ban.ip)).toEqual(['203.0.113.8']);
  const whitelisted = listed.filter(player => player.whitelisted);
  expect(whitelisted.map(player => player.name.toLowerCase())).toEqual(['before', 'friend']);
  expect(listed.find(player => player.ban)).toMatchObject({ ban: { reason: 'no' } });
  expect(await exists(join(servers, id, 'whitelist.json'))).toBe(false);
}, 240_000);
