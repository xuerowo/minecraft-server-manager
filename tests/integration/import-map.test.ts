import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { exists } from '@lib/files';
import { updateProperties } from '@lib/propertiesFile';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('import-map');
});

const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');

test('地圖壓縮檔直接變成可以玩的伺服器，版本太舊會擋下', async () => {
  const { manager, backups, provisioner, worlds, create, bin, stop } = await openWorkspace(guard);
  const source = await create('地圖來源', '1.20.1', 25724);
  await manager.start(source);
  await running(manager.get(source));
  await stop(source);
  await mkdir(join(manager.get(source).worldDirectory, 'datapacks/機關'), { recursive: true });
  await writeFile(join(manager.get(source).worldDirectory, 'datapacks/機關/pack.mcmeta'), '{}');
  const archive = await backups.create(source, 'manual');

  const preview = await provisioner.inspect(archive);
  expect(preview.worlds).toMatchObject([{ version: '1.20.1', hasDatapacks: true }]);
  const request = {
    token: preview.token,
    worldIndex: 0,
    name: '冒險 / 地圖?',
    kind: 'vanilla' as const,
    port: 25725,
    maxMemoryMb: 1024,
    acceptEula: true,
  };
  expect(() => provisioner.import({ ...request, version: '1.19.4' })).toThrow(
    /world-newer-than-server/,
  );
  const id = await provisioner.import({ ...request, version: '1.20.1' });
  expect(id).toBe('1.20.1-冒險 地圖');
  const server = manager.get(id);
  expect(server.name).toBe('冒險 / 地圖?');
  expect(server.meta.data.cover.veiled).toBe(true);
  await updateProperties(server.directory, { 'server-ip': '127.0.0.1' });
  await manager.start(id);
  await running(server);
  await stop(id);

  await worlds.startFresh(id, 'world2', '');
  expect((await worlds.list(id)).find(world => world.active)?.name).not.toBe('world');
  await worlds.activate(id, 'world');
  await manager.remove(id);
  expect(await exists(server.directory)).toBe(false);
  expect(await readdir(bin)).toContain(id);
}, 300_000);
