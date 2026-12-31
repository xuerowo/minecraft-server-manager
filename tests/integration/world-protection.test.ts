import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { resolveServer } from '@lib/catalog';
import { downloadFile } from '@lib/http';
import { AppError } from '@shared/errors';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('world-protection');
});

const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');
const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));

test('世界資訊損壞或版本較新時不啟動，避免世界被覆蓋', async () => {
  const { manager, create, servers } = await openWorkspace(guard);
  const id = await create('保護測試', '1.16.5', 25726);
  const server = manager.get(id);
  await manager.start(id);
  await running(server);
  server.runCommand('say 你好，世界');
  await expect
    .poll(async () => (await server.history()).map(line => line.text).join('\n'))
    .toContain('[Server] 你好，世界');
  await manager.stop(id);

  const level = join(server.worldDirectory, 'level.dat');
  const intact = await readFile(level);
  const jar = join(servers, id, 'server.jar');
  const older = await resolveServer('vanilla', '1.12.2');
  const current = await readFile(jar);
  await downloadFile(older.url, jar, older.verification);
  await expect(manager.start(id).catch(code)).resolves.toBe('world-newer-than-server');
  await writeFile(jar, current);

  await writeFile(level, 'broken');
  await writeFile(`${level}_old`, 'broken');
  await expect(manager.start(id).catch(code)).resolves.toBe('level-unreadable');
  expect(await readFile(level, 'utf8')).toBe('broken');
  await writeFile(level, intact);
  await manager.start(id);
  await running(server);
  await manager.stop(id);
}, 240_000);
