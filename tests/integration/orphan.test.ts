import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { exists } from '@lib/files';
import { readCommand } from '@lib/launchScript';
import { isStillRunning } from '@lib/processes';
import { readSession, sessionFile } from '@lib/session';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('orphan');
});

const abandon = async (port: number, killGuard: boolean) => {
  const { root, servers, create } = await openWorkspace(guard);
  const id = await create('孤兒測試', '1.21.8', port);
  const directory = join(servers, id);
  const command = await readCommand(directory);
  const options = {
    directory,
    java: command.java,
    args: [...command.jvmArgs, ...command.target, 'nogui'],
    guard: { executable: guard.executable, script: guard.script },
  };
  const owner = spawn(process.execPath, [
    join(guard.directory, 'manager.js'),
    JSON.stringify(options),
  ]);
  let output = '';
  owner.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  await expect.poll(() => output, { timeout: 60_000 }).toMatch(/Done \(/);
  const session = (await readSession(directory))!;
  if (killGuard) spawnSync('taskkill', ['/F', '/PID', String(session.guardPid)]);
  spawnSync('taskkill', ['/F', '/PID', String(owner.pid)]);
  return { root, id, session };
};

const FAKE = '1.21.8-假的';

const fakeServer = async (
  servers: string,
  session: { javaPid: number; startedAt: number },
): Promise<string> => {
  const directory = join(servers, FAKE);
  await mkdir(join(directory, 'world'), { recursive: true });
  await mkdir(join(directory, '.worldstead'));
  await writeFile(join(directory, 'server.jar'), '');
  await writeFile(join(directory, 'world/level.dat'), 'broken');
  const record = {
    guardPid: session.javaPid,
    endedAt: null,
    exitCode: null,
    managerLost: false,
    forced: false,
    ...session,
  };
  await writeFile(sessionFile(directory), JSON.stringify(record));
  return directory;
};

test('管理程式當掉後重開，會等伺服器存檔停止再接手', async () => {
  const { root, id } = await abandon(25741, false);
  const { manager } = await openWorkspace(guard, root);
  await manager.scan();
  const server = manager.get(id);
  await expect.poll(() => server.state, { timeout: 40_000 }).toBe('stopped');
  expect(server.meta.data.lastExit?.outcome).toBe('manager-lost');
  await manager.start(id);
  await expect.poll(() => server.state, { timeout: 60_000 }).toBe('running');
  await manager.stop(id);
}, 180_000);

test('連守護程式都被結束時，說明可能沒存到檔', async () => {
  const { root, id, session } = await abandon(25742, true);
  await expect.poll(() => isStillRunning(session.javaPid, session.startedAt)).toBe(false);
  const { manager } = await openWorkspace(guard, root);
  await manager.scan();
  const server = manager.get(id);
  expect(server.state).toBe('stopped');
  expect(server.meta.data.lastExit?.outcome).toBe('interrupted');
}, 120_000);

test('接手時伺服器遲遲不停，可以強制結束', async () => {
  const { manager, servers } = await openWorkspace(guard);
  const stuck = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  const directory = await fakeServer(servers, { javaPid: stuck.pid!, startedAt: Date.now() });
  await manager.scan();
  const server = manager.get(FAKE);
  expect(server.state).toBe('stopping');
  await manager.kill(FAKE);
  expect(server.state).toBe('stopped');
  expect(isStillRunning(stuck.pid!, Date.now())).toBe(false);
  expect(await exists(sessionFile(directory))).toBe(false);
}, 30_000);

test('斷電後重開機，舊的程序編號被別人用走也不會誤判', async () => {
  const { manager, servers } = await openWorkspace(guard);
  const startedAt = Date.now() - 3 * 24 * 60 * 60_000;
  await fakeServer(servers, { javaPid: process.pid, startedAt });
  await manager.scan();
  const server = manager.get(FAKE);
  expect(server.state).toBe('stopped');
  expect(server.meta.data.lastExit).toEqual({ at: startedAt, outcome: 'interrupted' });
});
