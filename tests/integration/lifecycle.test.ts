import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { resolveServer } from '@lib/catalog';
import { exists } from '@lib/files';
import { downloadFile } from '@lib/http';
import { readProperties } from '@lib/propertiesFile';
import { readSession } from '@lib/session';
import { readLevel } from '@lib/world/level';
import { AppError } from '@shared/errors';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('lifecycle');
});

const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');
const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));

test.concurrent(
  '建立、啟動、執行中備份、還原，全程用真的伺服器',
  async () => {
    const { manager, backups, create, servers } = await openWorkspace(guard);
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
    await manager.stop(id);
    expect(server.meta.data.lastExit?.outcome).toBe('clean');

    const scoreboard = join(server.worldDirectory, 'data/scoreboard.dat');
    const before = await readFile(scoreboard);
    const [backup] = await backups.list(id);
    expect(backup).toMatchObject({
      id: path,
      reason: 'manual',
      note: '改動前',
      version: '1.21.8',
      expires: false,
    });
    await writeFile(join(server.worldDirectory, '後來多的檔案.txt'), 'x');
    await backups.restore(id, path, {
      world: true,
      settings: false,
      playerLists: false,
      mods: false,
    });
    expect(await exists(join(server.worldDirectory, '後來多的檔案.txt'))).toBe(false);
    expect(await readFile(scoreboard)).not.toEqual(before);
    expect((await backups.list(id)).map(info => info.reason)).toEqual(['before-restore', 'manual']);

    await manager.start(id);
    await running(server);
    server.runCommand('scoreboard objectives list');
    await expect
      .poll(async () => (await server.history()).map(line => line.text).join('\n'))
      .toMatch(/1 objective.*before/);
    await manager.stop(id);
  },
  240_000,
);

test.concurrent(
  '異常結束後自動重新啟動，超過 3 次就停下來',
  async () => {
    const { manager, create, servers } = await openWorkspace(guard);
    const id = await create('重啟測試', '1.21.8', 25722);
    const server = manager.get(id);
    const killJava = async (): Promise<void> => {
      const session = await readSession(join(servers, id));
      const exit = once(server, 'exit');
      spawnSync('taskkill', ['/F', '/PID', String(session?.javaPid)]);
      await exit;
    };
    await manager.start(id);
    await running(server);
    for (let attempt = 0; attempt < 3; attempt++) {
      await killJava();
      await running(server);
    }
    await killJava();
    await expect
      .poll(() => server.meta.data.lastExit)
      .toMatchObject({ outcome: 'crashed', restartsExhausted: true });
    await new Promise(resolve => setTimeout(resolve, 7_000));
    expect(server.state).toBe('stopped');
  },
  300_000,
);

test.concurrent(
  '升級會先備份並試跑，失敗就完整退回',
  async () => {
    const { manager, backups, provisioner, create, servers } = await openWorkspace(guard);
    const id = await create('升級測試', '1.20.1', 25723);
    const server = manager.get(id);
    await manager.start(id);
    await running(server);
    await manager.stop(id);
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
    await manager.stop(id);

    const upgrade = (await backups.list(id)).find(info => info.reason === 'before-upgrade');
    await backups.restore(id, upgrade!.id, {
      world: true,
      settings: false,
      playerLists: false,
      mods: false,
    });
    expect(server.facts.version).toBe('1.20.1');
    await manager.start(id);
    await running(server);
    await manager.stop(id);
  },
  400_000,
);

test.concurrent(
  '地圖壓縮檔直接變成可以玩的伺服器，版本太舊會擋下',
  async () => {
    const { manager, backups, provisioner, worlds, create, bin } = await openWorkspace(guard);
    const source = await create('地圖來源', '1.20.1', 25724);
    await manager.start(source);
    await running(manager.get(source));
    await manager.stop(source);
    await mkdir(join(manager.get(source).worldDirectory, 'datapacks/機關'), { recursive: true });
    await writeFile(join(manager.get(source).worldDirectory, 'datapacks/機關/pack.mcmeta'), '{}');
    const archive = await backups.create(source, 'manual');

    const preview = await provisioner.inspect(archive);
    expect(preview).toMatchObject({ version: '1.20.1', hasDatapacks: true });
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
    await manager.start(id);
    await running(server);
    await manager.stop(id);

    await worlds.startFresh(id, 'world2', '');
    expect((await worlds.list(id)).find(world => world.active)?.name).not.toBe('world');
    await worlds.activate(id, 'world');
    await manager.remove(id);
    expect(await exists(server.directory)).toBe(false);
    expect(await readdir(bin)).toContain(id);
  },
  300_000,
);

test.concurrent(
  '世界資訊損壞或版本較新時不啟動，避免世界被覆蓋',
  async () => {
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
  },
  240_000,
);
