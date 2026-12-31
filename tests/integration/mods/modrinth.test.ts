import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { fromBufferPromise } from 'yauzl';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { downloadFile, fetchJson } from '@lib/http';
import {
  applyPlan,
  applyUpdates,
  checkUpdates,
  exportClientList,
  listInstalled,
  planInstall,
  removeMods,
  searchMods,
  setEnabled,
  type ModsContext,
} from '@lib/mods';
import { createContext, fabricJar, snapshot } from '../../unit/mods/fixtures';

const FABRIC_API = 'P7dR8mSH';
const LITHIUM = 'gvQqBUqZ';

const install = async (context: ModsContext, ids: string[]): Promise<string[]> =>
  applyPlan(context, await planInstall(context, ids));

const downloadOldest = async (context: ModsContext, slug: string): Promise<string> => {
  const query = new URLSearchParams({
    loaders: '["fabric"]',
    game_versions: JSON.stringify([context.version]),
  });
  const versions = await fetchJson(
    `https://api.modrinth.com/v2/project/${slug}/version?${query.toString()}`,
    value =>
      z
        .array(z.object({ files: z.array(z.object({ url: z.string(), filename: z.string() })) }))
        .parse(value),
  );
  const file = versions.at(-1)?.files[0];
  if (!file) throw new Error('no version');
  await downloadFile(file.url, join(context.serverDir, 'mods', file.filename));
  return file.filename;
};

const readModpack = async (content: Buffer) => {
  const zip = await fromBufferPromise(content, { autoClose: false, lazyEntries: true });
  const names: string[] = [];
  let index = '';
  for await (const entry of zip.eachEntry()) {
    names.push(entry.fileName);
    index = (await buffer(await zip.openReadStreamPromise(entry))).toString('utf8');
  }
  const side = z.enum(['required', 'optional', 'unsupported']);
  return {
    names,
    index: z
      .strictObject({
        formatVersion: z.literal(1),
        game: z.literal('minecraft'),
        versionId: z.string().min(1),
        name: z.string(),
        files: z.array(
          z.strictObject({
            path: z.string().regex(/^mods\/[^/\\:]+\.jar$/),
            hashes: z.strictObject({
              sha1: z.string().regex(/^[0-9a-f]{40}$/),
              sha512: z.string().regex(/^[0-9a-f]{128}$/),
            }),
            env: z.strictObject({ client: side, server: side }),
            downloads: z.array(z.url({ protocol: /^https$/, hostname: /^cdn\.modrinth\.com$/ })),
            fileSize: z.number().int().positive(),
          }),
        ),
        dependencies: z.strictObject({ minecraft: z.string(), 'fabric-loader': z.string() }),
      })
      .parse(JSON.parse(index)),
  };
};

describe('搜尋', () => {
  test('Fabric 只給伺服器能用的模組，沒輸入時給熱門項目並可翻頁', async () => {
    const context = await createContext('fabric', '1.21.8');
    const [popular, next, lithium, clientOnly] = await Promise.all([
      searchMods(context),
      searchMods(context, { offset: 20 }),
      searchMods(context, { query: 'lithium' }),
      searchMods(context, { query: 'sodium' }),
    ]);
    expect(popular.hits).toHaveLength(20);
    expect(popular.total).toBeGreaterThan(1000);
    expect(popular.hits.map(hit => hit.downloads)).toEqual(
      popular.hits.map(hit => hit.downloads).sort((a, b) => b - a),
    );
    const firstIds = new Set(popular.hits.map(hit => hit.projectId));
    expect(next.hits.some(hit => firstIds.has(hit.projectId))).toBe(false);
    expect(lithium.hits[0]).toMatchObject({ projectId: LITHIUM, installed: false });
    expect(clientOnly.hits.map(hit => hit.slug)).not.toContain('sodium');
  });

  test('Paper 只給外掛', async () => {
    const context = await createContext('paper', '1.21.8');
    const { hits } = await searchMods(context, { query: 'luckperms' });
    expect(hits[0]?.slug).toBe('luckperms');
    const mods = await searchMods(context, { query: 'lithium' });
    expect(mods.hits.map(hit => hit.projectId)).not.toContain(LITHIUM);
  });
});

test('Paper 安裝 LuckPerms 與 ViaVersion，ViaVersion 選正式版', async () => {
  const context = await createContext('paper', '1.21.8');
  const plan = await planInstall(context, ['luckperms', 'viaversion']);
  expect(plan.conflicts).toEqual([]);
  expect(plan.install.find(item => item.title === 'ViaVersion')?.version).not.toMatch(/SNAPSHOT/);
  await applyPlan(context, plan);
  const { mods, lookedUp } = await listInstalled(context);
  expect(lookedUp).toBe(true);
  expect(mods.map(mod => [mod.slug, mod.problem, mod.clientNeeded])).toEqual([
    ['luckperms', undefined, false],
    ['viaversion', undefined, false],
  ]);
  expect((await searchMods(context, { query: 'luckperms' })).hits[0]?.installed).toBe(true);
  await expect(exportClientList(context, 'text', { name: 'Test' })).rejects.toMatchObject({
    code: 'mod-client-none',
  });
});

test('Paper 外掛需要朋友安裝時，匯出對應的 Fabric 模組而不是外掛檔', async () => {
  const context = await createContext('paper', '1.21.8');
  const [plugin] = await install(context, ['hand-shaker']);
  expect((await listInstalled(context)).mods[0]?.clientNeeded).toBe(true);
  const { content, unresolved } = await exportClientList(context, 'mrpack', { name: 'Test' });
  const { index } = await readModpack(content);
  const files = index.files.map(file => file.path.slice(5));
  expect(unresolved).toEqual([]);
  expect(files).not.toContain(plugin);
  expect(files.some(file => file.startsWith('fabric-api-'))).toBe(true);
  expect(files.length).toBeGreaterThanOrEqual(2);
});

test('Paper 外掛誤標了只有 Fabric 才有的相依時，不擋安裝', async () => {
  const context = await createContext('paper', '1.21.8');
  const plan = await planInstall(context, ['tps-hud']);
  expect(plan.blockers).toEqual([]);
  expect(plan.install.map(item => item.projectId)).not.toContain(FABRIC_API);
});

test('更新、停用、移除與已安裝的處理', async () => {
  const context = await createContext('fabric', '1.21.8');
  const old = await downloadOldest(context, 'lithium');
  const checked = await checkUpdates(context);
  expect(checked).toMatchObject([{ file: old, projectId: LITHIUM }]);
  const target = checked[0]?.update?.version;
  expect(target).toBeDefined();

  const again = await planInstall(context, [LITHIUM]);
  expect(again).toMatchObject({ install: [], alreadyInstalled: ['Lithium'] });

  const [updated = ''] = await applyUpdates(context, [old]);
  expect(await checkUpdates(context)).toMatchObject([{ file: updated, version: target }]);
  expect((await checkUpdates(context))[0]?.update).toBeUndefined();
  expect(await applyUpdates(context, [updated])).toEqual([]);

  const disabled = await setEnabled(context, updated, false);
  const reinstall = await planInstall(context, [LITHIUM]);
  expect(reinstall.install.find(item => item.projectId === LITHIUM)?.replaces).toBe(disabled);
  await applyPlan(context, reinstall);
  const { mods } = await listInstalled(context);
  expect(mods.map(mod => [mod.projectId, mod.enabled])).toEqual([
    [FABRIC_API, true],
    [LITHIUM, true],
  ]);

  await removeMods(context, [updated], { trash: path => rm(path) });
  expect((await listInstalled(context)).mods.map(mod => mod.projectId)).toEqual([FABRIC_API]);
});

test('沒有對應版本與只能裝在玩家電腦的項目會擋下安裝', async () => {
  const context = await createContext('fabric', '1.21.8');
  const plan = await planInstall(context, ['sodium']);
  expect(plan.blockers).toEqual([{ title: 'Sodium', reason: 'client-only' }]);
  await expect(applyPlan(context, plan)).rejects.toMatchObject({ code: 'mod-plan-blocked' });
  const future = await planInstall({ ...context, version: '1.0' }, [LITHIUM]);
  expect(future.blockers).toEqual([{ title: 'Lithium', reason: 'no-version' }]);
  await expect(planInstall(context, ['no-such-project-worldstead'])).rejects.toMatchObject({
    code: 'mod-not-found',
  });
  expect(await snapshot(context.serverDir)).toEqual({});
});

test('朋友要裝的清單包含相依、排除只在伺服器用的，mrpack 符合官方格式', async () => {
  const context = await createContext('fabric', '26.4.1', {
    'private.jar': await fabricJar('private-mod'),
  });
  await install(context, ['waystones', 'lithium']);
  const { mods } = await listInstalled(context);
  const needed = mods.filter(mod => mod.clientNeeded).map(mod => mod.slug);
  expect(needed).toEqual(expect.arrayContaining(['waystones', 'balm', 'fabric-api']));
  expect(needed).not.toContain('lithium');

  const text = await exportClientList(context, 'text', { name: 'Test' });
  expect(text.unresolved).toEqual(['private-mod']);
  for (const slug of needed) expect(text.content).toContain(`https://modrinth.com/mod/${slug}/`);
  expect(text.content).not.toContain('lithium');

  const pack = await exportClientList(context, 'mrpack', { name: 'Test' });
  const { names, index } = await readModpack(pack.content);
  expect(names).toEqual(['modrinth.index.json']);
  expect(index.dependencies.minecraft).toBe('26.4.1');
  expect(index.files.map(file => file.path.slice(5)).sort()).toEqual(
    mods
      .filter(mod => mod.clientNeeded)
      .map(mod => mod.file)
      .sort(),
  );
  await Promise.all(
    index.files.map((file, position) =>
      downloadFile(file.downloads[0] ?? '', join(context.serverDir, `client-${position}.jar`), {
        size: file.fileSize,
        hash: { algorithm: 'sha1', value: file.hashes.sha1 },
      }),
    ),
  );
});

test.runIf(process.platform === 'win32')('檔案被占用時說明原因，資料夾完整復原', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'fabric-api-old.jar.disabled': await fabricJar('unrelated'),
  });
  const old = await downloadOldest(context, 'lithium');
  const before = await snapshot(context.serverDir);
  const path = join(context.serverDir, 'mods', old);
  const holder = spawn(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      "$f=[IO.File]::Open($env:LOCKED,'Open','Read','Read');'locked';[void][Console]::In.ReadLine();$f.Close()",
    ],
    { env: { ...process.env, LOCKED: path }, windowsHide: true },
  );
  try {
    await once(holder.stdout, 'data');
    const locked = { code: 'file-locked', params: { file: old } };
    await expect(applyUpdates(context, [old])).rejects.toMatchObject(locked);
    await expect(setEnabled(context, old, false)).rejects.toMatchObject(locked);
    const trashed: string[] = [];
    await expect(
      removeMods(context, [old], {
        trash: target => {
          trashed.push(target);
          return Promise.resolve();
        },
      }),
    ).rejects.toMatchObject(locked);
    expect(trashed).toEqual([]);
    expect(await snapshot(context.serverDir)).toEqual(before);
  } finally {
    const closed = once(holder, 'exit');
    holder.stdin.end('\n');
    await closed;
  }
  expect(await applyUpdates(context, [old])).toHaveLength(1);
});

test('Fabric 伺服器真的載入安裝的模組', { timeout: 240_000 }, async () => {
  const context = await createContext('fabric', '26.4.1');
  const plan = await planInstall(context, ['no-chat-reports', 'lithium']);
  expect(plan.install.find(item => item.projectId === FABRIC_API)?.dependency).toBe(true);
  expect(plan.install).toHaveLength(3);
  await applyPlan(context, plan);

  const stable = (kind: string) =>
    fetchJson(
      `https://meta.fabricmc.net/v2/versions/${kind}`,
      value =>
        z
          .array(z.object({ version: z.string(), stable: z.boolean() }))
          .parse(value)
          .find(entry => entry.stable)?.version ?? '',
    );
  const [loader, installer] = await Promise.all([stable('loader'), stable('installer')]);
  await downloadFile(
    `https://meta.fabricmc.net/v2/versions/loader/${context.version}/${loader}/${installer}/server/jar`,
    join(context.serverDir, 'server.jar'),
  );
  await writeFile(join(context.serverDir, 'eula.txt'), 'eula=true\n');
  await writeFile(
    join(context.serverDir, 'server.properties'),
    'server-ip=127.0.0.1\nserver-port=25749\nlevel-type=minecraft\\:flat\nview-distance=3\nonline-mode=false\n',
  );
  const java = spawn('java', ['-Xmx2G', '-jar', 'server.jar', 'nogui'], {
    cwd: context.serverDir,
    windowsHide: true,
  });
  const exited = once(java, 'exit');
  let log = '';
  try {
    await new Promise<void>((resolve, reject) => {
      const read = (chunk: Buffer): void => {
        log += chunk.toString('utf8');
        if (/Done \([\d.]+s\)!/.test(log)) resolve();
      };
      java.stdout.on('data', read);
      java.stderr.on('data', read);
      java.once('exit', code => reject(new Error(`exit ${code}\n${log.slice(-4000)}`)));
    });
    java.stdin.write('stop\n');
    const [code] = (await exited) as [number | null];
    expect(code).toBe(0);
  } finally {
    if (java.exitCode === null)
      await once(spawn('taskkill', ['/PID', String(java.pid), '/T', '/F']), 'exit');
  }
  const loaded = /Loading \d+ mods:([\s\S]*?)\n\[/.exec(log)?.[1] ?? '';
  for (const id of ['lithium', 'nochatreports', 'fabric-api'])
    expect(loaded).toMatch(new RegExp(`- ${id} `));
});
