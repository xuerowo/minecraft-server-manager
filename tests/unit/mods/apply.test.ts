import { mkdir, readdir, readFile, rename, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  applyPlan,
  listInstalled,
  recoverInterrupted,
  type InstallPlan,
  type PlannedFile,
} from '@lib/mods';
import { createContext, fabricJar, jar, planned, sha512, snapshot } from './fixtures';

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

test('程式在換檔途中被關閉時，復原會放回舊檔', async () => {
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
  const same = await fabricJar('same', { version: '2.0.0' });
  const pending = await fabricJar('pending', { version: '2.0.0' });
  await writeFile(join(mods, 'same.jar'), same);
  await writeFile(join(staging, 'new', '1.jar'), pending);
  await writeFile(
    join(staging, 'journal.json'),
    JSON.stringify({
      added: [
        { staged: '0.jar', file: 'same.jar', sha512: sha512(same) },
        { staged: '1.jar', file: 'pending.jar', sha512: sha512(pending) },
      ],
      replaced: ['same.jar', 'pending.jar'],
    }),
  );
  await listInstalled(context, { lookUp: false });
  expect(await snapshot(staging)).not.toEqual({});
  await Promise.all([recoverInterrupted(context), recoverInterrupted(context)]);
  expect(await snapshot(context.serverDir)).toEqual(before);
});

test.each<[string, (user: Buffer) => string]>([
  ['內容不是 JSON', () => '{"added":['],
  ['欄位不對', () => JSON.stringify({ added: 'x', replaced: [] })],
  [
    '要求搬走伺服器外的檔案',
    user =>
      JSON.stringify({
        added: [{ staged: '0.jar', file: '../../outside.jar', sha512: sha512(user) }],
        replaced: [],
      }),
  ],
  [
    '暫存名稱指向別處',
    user =>
      JSON.stringify({
        added: [{ staged: '../../server.jar', file: 'user.jar', sha512: sha512(user) }],
        replaced: [],
      }),
  ],
  ['放回的檔名指向別處', () => JSON.stringify({ added: [], replaced: ['..\\..\\outside.jar'] })],
  [
    '列出沒有放上去過的檔案',
    () =>
      JSON.stringify({
        added: [{ staged: '0.jar', file: 'user.jar', sha512: '0'.repeat(128) }],
        replaced: [],
      }),
  ],
])('復原紀錄%s時，不刪除也不搬動任何模組，清單照常讀取', async (_name, journal) => {
  const user = await fabricJar('user');
  const context = await createContext('fabric', '1.21.8', { 'user.jar': user });
  const serverDir = join(context.serverDir, 'server');
  await mkdir(serverDir);
  await rename(join(context.serverDir, 'mods'), join(serverDir, 'mods'));
  const outside = join(context.serverDir, 'outside.jar');
  await writeFile(outside, user);
  await writeFile(join(serverDir, 'server.jar'), 'jar');
  const before = await snapshot(context.serverDir);
  const staging = join(serverDir, '.worldstead-mods');
  await mkdir(join(staging, 'old'), { recursive: true });
  await writeFile(join(staging, 'journal.json'), journal(user));

  const inner = { ...context, serverDir };
  await recoverInterrupted(inner);
  expect((await listInstalled(inner, { lookUp: false })).mods.map(mod => mod.file)).toEqual([
    'user.jar',
  ]);
  expect(await snapshot(context.serverDir)).toMatchObject(before);
});

test('復原時原位置已經有別的檔案，兩份都保留，之後仍可安裝', async () => {
  const context = await createContext('fabric', '1.21.8', { 'same.jar': await fabricJar('newer') });
  const staging = join(context.serverDir, '.worldstead-mods');
  await mkdir(join(staging, 'old'), { recursive: true });
  await writeFile(join(staging, 'old', 'same.jar'), 'original');
  await writeFile(
    join(staging, 'journal.json'),
    JSON.stringify({ added: [], replaced: ['same.jar'] }),
  );
  await recoverInterrupted(context);
  await applyPlan(context, plan(serve('later.jar', await fabricJar('later'))));
  const folder = (await readdir(context.serverDir)).find(name => name.startsWith('.worldstead'));
  expect(await readFile(join(context.serverDir, folder ?? '', 'old', 'same.jar'), 'utf8')).toBe(
    'original',
  );
  expect((await listInstalled(context, { lookUp: false })).mods.map(mod => mod.file)).toEqual([
    'later.jar',
    'same.jar',
  ]);
});

test('暫存資料夾是連到別處的捷徑時，不碰另一邊的檔案', async () => {
  const context = await createContext('fabric', '1.21.8', { 'user.jar': await fabricJar('user') });
  const elsewhere = await createContext('fabric', '1.21.8', { 'theirs.jar': 'theirs' });
  const staging = join(context.serverDir, '.worldstead-mods');
  await mkdir(staging);
  await symlink(join(elsewhere.serverDir, 'mods'), join(staging, 'old'), 'junction');
  await writeFile(
    join(staging, 'journal.json'),
    JSON.stringify({ added: [], replaced: ['theirs.jar'] }),
  );
  const before = await snapshot(elsewhere.serverDir);
  await recoverInterrupted(context);
  expect(await snapshot(elsewhere.serverDir)).toEqual(before);
});

test('Paper 外掛缺少必要相依時不會裝上，也不影響原本的外掛', async () => {
  const context = await createContext('paper', '1.21.8', {
    'base.jar': await jar({ 'plugin.yml': 'name: Base\nversion: 1\n' }),
  });
  const before = await snapshot(context.serverDir);
  const needy = await jar({ 'plugin.yml': 'name: Needy\nversion: 1\ndepend: [Vault]\n' });
  await expect(applyPlan(context, plan(serve('needy.jar', needy)))).rejects.toMatchObject({
    code: 'mod-dependency-missing',
    params: { name: 'Needy', missing: 'Vault' },
  });
  expect(await snapshot(context.serverDir)).toEqual(before);
  const fine = await jar({ 'plugin.yml': 'name: Fine\nversion: 1\ndepend: [Base]\n' });
  expect(await applyPlan(context, plan(serve('fine.jar', fine)))).toEqual(['fine.jar']);
});
