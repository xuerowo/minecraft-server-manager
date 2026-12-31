import { mkdir, rename, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyPlan, listInstalled, type InstallPlan, type PlannedFile } from '@lib/mods';
import { createContext, fabricJar, jar, planned, snapshot } from './fixtures';

const responses = new Map<string, Buffer | 'hang'>();
let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((request, response) => {
    const content = responses.get(request.url ?? '');
    if (content === 'hang') {
      response.writeHead(200);
      response.write('partial');
    } else if (content) response.end(content);
    else response.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const serve = (file: string, content: Buffer, extra: Partial<PlannedFile> = {}): PlannedFile => {
  responses.set(`/${file}`, content);
  return planned(`${base}/${file}`, file, content, extra);
};

const plan = (...install: PlannedFile[]): InstallPlan => ({
  install,
  conflicts: [],
  blockers: [],
  alreadyInstalled: [],
});

test('全部下載成功才放進資料夾，並回報進度', async () => {
  const context = await createContext('fabric', '1.21.8');
  const files = [
    serve('one.jar', await fabricJar('one', { depends: { two: '*' } })),
    serve('two.jar', await fabricJar('two')),
  ];
  const progress: number[] = [];
  let total = 0;
  await applyPlan(context, plan(...files), {
    onProgress: (done, all) => {
      progress.push(done);
      total = all;
    },
  });
  expect(Object.keys(await snapshot(context.serverDir))).toEqual(['mods/one.jar', 'mods/two.jar']);
  expect(progress.at(-1)).toBe(total);
  expect(total).toBe(files.reduce((sum, file) => sum + file.size, 0));
});

test.each<[string, string, () => Promise<PlannedFile>]>([
  [
    '雜湊不符',
    'download-corrupt',
    async () => serve('bad.jar', await fabricJar('bad'), { sha512: '0' }),
  ],
  [
    '檔案不存在',
    'http-status',
    async () => planned(`${base}/none.jar`, 'none.jar', await fabricJar('n')),
  ],
  ['不是模組', 'mod-unreadable', () => Promise.resolve(serve('text.jar', Buffer.from('hello')))],
  [
    '缺少相依',
    'mod-dependency-missing',
    async () => serve('dep.jar', await fabricJar('dep', { depends: { absent: '*' } })),
  ],
  [
    'Minecraft 版本不符',
    'mod-wrong-version',
    async () => serve('mc.jar', await fabricJar('mc', { depends: { minecraft: '1.20.1' } })),
  ],
  [
    '和現有模組衝突',
    'mod-incompatible',
    async () => serve('foe.jar', await fabricJar('foe', { breaks: { existing: '<2' } })),
  ],
  ['同一個模組已存在', 'mod-duplicate', async () => serve('copy.jar', await fabricJar('existing'))],
  ['檔名已被占用', 'mod-duplicate', async () => serve('existing.jar', await fabricJar('other'))],
  [
    '更新後弄壞現有模組',
    'mod-dependency-missing',
    async () =>
      serve('lib-2.jar', await fabricJar('lib', { version: '2.0.0' }), { replaces: 'lib.jar' }),
  ],
])('%s時資料夾保持原狀', async (_name, code, create) => {
  const context = await createContext('fabric', '1.21.8', {
    'existing.jar': await fabricJar('existing', { depends: { lib: '<2' } }),
    'lib.jar': await fabricJar('lib'),
  });
  const before = await snapshot(context.serverDir);
  const good = serve('good.jar', await fabricJar('good'));
  await expect(applyPlan(context, plan(good, await create()))).rejects.toMatchObject({ code });
  expect(await snapshot(context.serverDir)).toEqual(before);
});

test('新模組內嵌舊版相依時，不誤判為和現有模組衝突', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'api.jar': await fabricJar('api', { version: '2.0.0' }),
    'picky.jar': await fabricJar('picky', { breaks: { api: '<2' } }),
  });
  const host = await jar({
    'fabric.mod.json': { id: 'host', version: '1.0.0', jars: [{ file: 'api.jar' }] },
    'api.jar': await fabricJar('api'),
  });
  expect(await applyPlan(context, plan(serve('host.jar', host)))).toEqual(['host.jar']);
});

test('下載途中取消時資料夾保持原狀，進行中不接受第二個動作', async () => {
  const context = await createContext('fabric', '1.21.8', { 'keep.jar': await fabricJar('keep') });
  const before = await snapshot(context.serverDir);
  const content = await fabricJar('slow');
  responses.set('/slow.jar', 'hang');
  const abort = new AbortController();
  let second: Promise<unknown> = Promise.resolve();
  const running = applyPlan(context, plan(planned(`${base}/slow.jar`, 'slow.jar', content)), {
    signal: abort.signal,
    onProgress: () => {
      second = applyPlan(context, plan()).catch((error: unknown) => {
        abort.abort();
        return error;
      });
    },
  });
  await expect(running).rejects.toMatchObject({ code: 'cancelled' });
  expect(await second).toMatchObject({ code: 'server-busy' });
  expect(await snapshot(context.serverDir)).toEqual(before);
});

test('更新可以沿用相同檔名，停用中的項目更新後維持停用', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'same.jar': await fabricJar('same'),
    'off.jar.disabled': await fabricJar('off'),
  });
  const same = await fabricJar('same', { version: '2.0.0' });
  const off = await fabricJar('off', { version: '2.0.0' });
  await applyPlan(
    context,
    plan(serve('same.jar', same, { replaces: 'same.jar' }), {
      ...serve('off-2.jar', off, { replaces: 'off.jar.disabled' }),
      file: 'off-2.jar.disabled',
    }),
  );
  const { mods } = await listInstalled(context, { lookUp: false });
  expect(mods.map(mod => [mod.file, mod.version, mod.enabled])).toEqual([
    ['off-2.jar.disabled', '2.0.0', false],
    ['same.jar', '2.0.0', true],
  ]);
  expect(Object.keys(await snapshot(context.serverDir))).toHaveLength(2);
});

test('程式在換檔途中被關閉時，下次讀取清單會放回舊檔', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'same.jar': await fabricJar('same'),
    'pending.jar': await fabricJar('pending'),
  });
  const before = await snapshot(context.serverDir);
  const staging = join(context.serverDir, '.worldstead-mods');
  const mods = join(context.serverDir, 'mods');
  await mkdir(join(staging, 'new'), { recursive: true });
  await mkdir(join(staging, 'old'));
  await rename(join(mods, 'same.jar'), join(staging, 'old', 'same.jar'));
  await writeFile(join(mods, 'same.jar'), await fabricJar('same', { version: '2.0.0' }));
  await writeFile(join(staging, 'new', '1.jar'), await fabricJar('pending', { version: '2.0.0' }));
  await writeFile(
    join(staging, 'journal.json'),
    JSON.stringify({
      added: [
        { staged: '0.jar', file: 'same.jar' },
        { staged: '1.jar', file: 'pending.jar' },
      ],
      replaced: ['same.jar', 'pending.jar'],
    }),
  );
  await Promise.all([
    listInstalled(context, { lookUp: false }),
    listInstalled(context, { lookUp: false }),
  ]);
  expect(await snapshot(context.serverDir)).toEqual(before);
});
