import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { exists } from '@lib/files';
import { AppError } from '@shared/errors';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('live-backup');
});

const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');
const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));

test('建立、啟動、執行中備份、還原，全程用真的伺服器', async () => {
  const { manager, backups, create, servers, stop } = await openWorkspace(guard);
  const id = await create('備份測試', '1.21.8', 25721);
  const server = manager.get(id);
  expect(server.facts).toMatchObject({
    kind: 'vanilla',
    version: '1.21.8',
    eulaAccepted: true,
    port: 25721,
  });
  expect(await readdir(servers)).toEqual([id]);

  await manager.start(id);
  await running(server);
  await expect(manager.start(id).catch(code)).resolves.toBe('server-running');
  server.runCommand('setblock 0 0 0 minecraft:diamond_block');
  server.runCommand('scoreboard objectives add before dummy');
  const path = await backups.create(id, 'manual', '改動前');
  await expect
    .poll(async () => (await server.history()).map(line => line.text).join('\n'))
    .toMatch(/saving is now disabled[\s\S]*Saved the game[\s\S]*saving is now enabled/);
  server.runCommand('scoreboard objectives add after dummy');
  await stop(id);
  expect(server.meta.data.lastExit?.outcome).toBe('clean');

  const scoreboard = join(server.worldDirectory, 'data/scoreboard.dat');
  const before = await readFile(scoreboard);
  const [afterStop, backup] = await backups.list(id);
  expect(afterStop).toMatchObject({ reason: 'after-stop', expires: true });
  expect(backup).toMatchObject({
    id: path,
    reason: 'manual',
    note: '改動前',
    version: '1.21.8',
    expires: false,
  });
  await writeFile(join(server.worldDirectory, '後來多的檔案.txt'), 'x');
  await backups.restore(id, path, {
    world: server.facts.worldName,
    program: false,
    settings: false,
    playerLists: false,
    mods: false,
  });
  expect(await exists(join(server.worldDirectory, '後來多的檔案.txt'))).toBe(false);
  expect(await readFile(scoreboard)).not.toEqual(before);
  expect((await backups.list(id)).map(info => info.reason)).toEqual([
    'before-restore',
    'after-stop',
    'manual',
  ]);

  await manager.start(id);
  await running(server);
  server.runCommand('scoreboard objectives list');
  await expect
    .poll(async () => (await server.history()).map(line => line.text).join('\n'))
    .toMatch(/1 objective.*before/);
  await stop(id);
}, 240_000);
