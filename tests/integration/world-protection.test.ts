import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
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
  const { manager, create, servers, stop } = await openWorkspace(guard);
  const id = await create('保護測試', '1.16.5', 25726);
  const server = manager.get(id);
  await manager.start(id);
  await running(server);
  server.runCommand('say 你好，世界');
  await expect
    .poll(async () => (await server.history()).map(line => line.text).join('\n'))
    .toContain('[Server] 你好，世界');
  await stop(id);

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
  await stop(id);
}, 240_000);

test('設定檔直接寫中文世界名稱時，舊版伺服器仍打開同一個世界', async () => {
  const { manager, create, servers, stop } = await openWorkspace(guard);
  const id = await create('中文世界', '1.16.5', 25729);
  const directory = join(servers, id);
  await manager.start(id);
  await running(manager.get(id));
  await stop(id);

  const name = '[1.16.5]島國勇者 V1.7 - 地圖檔';
  await rename(join(directory, 'world'), join(directory, name));
  const properties = join(directory, 'server.properties');
  const text = await readFile(properties, 'utf8');
  await writeFile(
    properties,
    text.replace(/^level-name=.*$/m, () => `level-name=${name}`),
  );
  const before = (await readdir(directory)).sort();
  await manager.start(id);
  await running(manager.get(id));
  await stop(id);
  expect((await readdir(directory)).sort()).toEqual(before);
  expect(manager.get(id).worldDirectory).toBe(join(directory, name));
}, 240_000);
