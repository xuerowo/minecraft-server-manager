import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { readProperties } from '@lib/propertiesFile';
import { readLevel } from '@lib/world/level';
import { AppError } from '@shared/errors';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('upgrade');
});

const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');
const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));

test('升級會先備份並試跑，失敗就完整退回', async () => {
  const { manager, backups, provisioner, create, servers, stop } = await openWorkspace(guard);
  const id = await create('升級測試', '1.20.1', 25723);
  const server = manager.get(id);
  await manager.start(id);
  await running(server);
  await stop(id);
  await expect(provisioner.upgrade(id, 'vanilla', '1.19.4').catch(code)).resolves.toBe(
    'downgrade-refused',
  );

  const script = join(servers, id, 'start.bat');
  const original = await readFile(script, 'utf8');
  const levelBefore = await readFile(join(server.worldDirectory, 'level.dat'));
  const jarBefore = (await stat(join(servers, id, 'server.jar'))).size;
  await writeFile(script, original.replace('-Xmx1024M', '-Xmx1024M -XX:+NoSuchOption'));
  await expect(provisioner.upgrade(id, 'vanilla', '1.21.8').catch(code)).resolves.toBe(
    'trial-run-failed',
  );
  expect(server.facts.version).toBe('1.20.1');
  expect((await stat(join(servers, id, 'server.jar'))).size).toBe(jarBefore);
  expect(await readFile(join(server.worldDirectory, 'level.dat'))).toEqual(levelBefore);

  await writeFile(script, original);
  await provisioner.upgrade(id, 'vanilla', '1.21.8');
  expect(server.facts).toMatchObject({ kind: 'vanilla', version: '1.21.8', port: 25723 });
  expect((await readLevel(server.worldDirectory)).versionName).toBe('1.21.8');
  expect((await readProperties(join(servers, id))).get('server-port')).toBe('25723');
  expect((await readdir(join(servers, id))).filter(name => /stage|swap/i.test(name))).toEqual([]);
  await manager.start(id);
  await running(server);
  await stop(id);

  const upgrade = (await backups.list(id)).find(info => info.reason === 'before-upgrade');
  await backups.restore(id, upgrade!.id, {
    world: server.facts.worldName,
    program: true,
    settings: false,
    playerLists: false,
    mods: false,
  });
  expect(server.facts.version).toBe('1.20.1');
  await manager.start(id);
  await running(server);
  await stop(id);
}, 400_000);
