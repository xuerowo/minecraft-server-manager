import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { readCommand } from '@lib/launchScript';
import { AppError } from '@shared/errors';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('interruptions');
});

const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));
const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');

test('重新啟動、聊天冒充存檔、備份途中停止、程式外執行，都不會弄亂', async () => {
  const { manager, backups, provisioner, create, stop, servers } = await openWorkspace(guard);
  const id = await create('中斷測試', '1.21.8', 25728);
  const server = manager.get(id);
  await manager.start(id);
  await running(server);

  await manager.restart(id);
  await running(server);
  expect(await backups.list(id)).toEqual([]);

  const waiting = server.waitForSystemLine(/^Saved the (?:game|world)$/i, 2_000);
  server.runCommand('say Saved the game');
  server.runCommand('tellraw @a "Saved the game"');
  expect(await waiting).toBe(false);

  await writeFile(join(server.worldDirectory, 'large.dat'), randomBytes(400 * 1024 * 1024));
  const backup = backups.create(id, 'manual').catch(code);
  await expect.poll(() => manager.tasks.forServer(id)?.stage).toBe('compressing');
  await expect(manager.stop(id).catch(code)).resolves.toBe('server-busy');
  server.send('stop');
  expect(await backup).toBe('backup-interrupted');
  await rm(join(server.worldDirectory, 'large.dat'));
  await server.exited();
  await expect.poll(() => manager.isBusy(), { timeout: 30_000 }).toBe(false);
  expect((await backups.list(id)).map(info => info.reason)).toEqual(['after-stop']);

  const directory = join(servers, id);
  const command = await readCommand(directory);
  const outside = spawn(command.java, [...command.jvmArgs, ...command.target, 'nogui'], {
    cwd: directory,
    windowsHide: true,
  });
  let output = '';
  outside.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  await expect.poll(() => output, { timeout: 60_000 }).toMatch(/Done \(/);
  const before = (await backups.list(id)).length;
  for (const attempt of [
    () => manager.start(id),
    () => manager.remove(id),
    () => backups.create(id, 'manual'),
    () => provisioner.upgrade(id, 'vanilla', '1.21.10'),
    () => manager.acceptEula(id),
  ])
    expect(await attempt().then(() => 'done', code)).toBe('running-elsewhere');
  expect(await backups.list(id)).toHaveLength(before);
  const closed = once(outside, 'close');
  outside.stdin.write('stop\n');
  await closed;
  await manager.start(id);
  await running(server);
  await stop(id);

  await manager.stopAll();
  expect(await manager.start(id).catch(code)).toBe('cancelled');
}, 300_000);
