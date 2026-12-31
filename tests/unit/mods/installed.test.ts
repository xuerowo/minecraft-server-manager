import { expect, test } from 'vitest';
import { findDependents, listInstalled, removeMods, setEnabled } from '@lib/mods';
import { createContext, fabricJar, jar, snapshot } from './fixtures';

const offline = { lookUp: false };
const byFile = async (context: Parameters<typeof listInstalled>[0]) =>
  new Map((await listInstalled(context, offline)).mods.map(mod => [mod.file, mod]));

test('離線時列出 Fabric 模組並指出缺相依、版本不符與損壞檔', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'good.jar': await fabricJar('good', {
      depends: { minecraft: '~1.21.6', java: '>=21', lib: '*' },
    }),
    'lib-bundle.jar': await fabricJar('bundle', {
      jars: [{ file: 'META-INF/jars/lib.jar' }],
    }),
    'needs.jar': await fabricJar('needs', { depends: { absent: '>=2' } }),
    'old.jar': await fabricJar('old', { depends: { minecraft: ['1.20.1', '1.20.x'] } }),
    'broken.jar': 'not a zip',
    'off.jar.disabled': await fabricJar('off', { depends: { nothing: '*' } }),
    'notes.txt': 'ignored',
  });
  const missingNested = await byFile(context);
  expect(missingNested.get('good.jar')).toMatchObject({
    problem: 'missing-dependency',
    missing: ['lib'],
  });
  expect(missingNested.get('needs.jar')).toMatchObject({ missing: ['absent'] });
  expect(missingNested.get('old.jar')).toMatchObject({ problem: 'wrong-version' });
  expect(missingNested.get('broken.jar')).toMatchObject({ name: 'broken', problem: 'unreadable' });
  expect(missingNested.get('off.jar.disabled')).toMatchObject({ enabled: false });
  expect(missingNested.get('off.jar.disabled')?.problem).toBeUndefined();
  expect(missingNested.get('good.jar')?.clientNeeded).toBeUndefined();
  expect(missingNested.has('notes.txt')).toBe(false);
});

test('內嵌模組與別名也算有相依，版本太舊則列出需要的版本', async () => {
  const inner = await fabricJar('lib', { version: '2.0.0' });
  const context = await createContext('fabric', '1.21.8', {
    'bundle.jar': await jar({
      'fabric.mod.json': {
        id: 'bundle',
        version: '1.0.0',
        provides: ['alias'],
        jars: [{ file: 'META-INF/jars/lib.jar' }],
      },
      'META-INF/jars/lib.jar': inner,
    }),
    'ok.jar': await fabricJar('ok', { depends: { lib: '>=2', alias: '*' } }),
    'newer.jar': await fabricJar('newer', { depends: { lib: '>=3' } }),
  });
  const mods = await byFile(context);
  expect(mods.get('ok.jar')?.problem).toBeUndefined();
  expect(mods.get('newer.jar')?.missing).toEqual(['lib >=3']);
});

test('fabric.mod.json 字串裡有換行時仍可讀取，只有 Quilt 資訊時指出缺少載入器', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'lenient.jar': await jar({
      'fabric.mod.json': '{"id":"lenient","version":"3","name":"Lenient","description":"a\nb"}',
    }),
    'quilt.jar': await jar({
      'quilt.mod.json': {
        quilt_loader: { id: 'q', version: '4', metadata: { name: 'Quilted' }, depends: ['z'] },
      },
    }),
  });
  const mods = await byFile(context);
  expect(mods.get('lenient.jar')).toMatchObject({ name: 'Lenient', version: '3' });
  expect(mods.get('quilt.jar')).toMatchObject({ name: 'Quilted', missing: ['quilt_loader', 'z'] });
});

test('描述檔大得不合理時當作讀不到，不會整份解開', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'bomb.jar': await jar({ 'fabric.mod.json': Buffer.alloc(80 * 1024 * 1024, 32) }),
  });
  expect((await byFile(context)).get('bomb.jar')?.problem).toBe('unreadable');
});

test('外掛讀取 plugin.yml 與 paper-plugin.yml，檢查相依與 api-version', async () => {
  const context = await createContext('paper', '1.21.8', {
    'a.jar': await jar({ 'plugin.yml': 'name: A\nversion: 1.0\ndepend: [B, Vault]\n' }),
    'b.jar': await jar({ 'plugin.yml': 'name: Base\nversion: 2\nprovides: [B]\n' }),
    'c.jar': await jar({ 'plugin.yml': "name: C\nversion: 3\napi-version: '26.1'\n" }),
    'd.jar': await jar({
      'plugin.yml': 'name: Legacy\nversion: 1\n',
      'paper-plugin.yml':
        "name: D\nversion: 4\napi-version: '1.21'\ndependencies:\n  server:\n    Vault:\n      required: false\n    Base:\n      load: BEFORE\n",
    }),
  });
  const mods = await byFile(context);
  expect(mods.get('a.jar')).toMatchObject({ version: '1.0', missing: ['Vault'] });
  expect(mods.get('c.jar')?.problem).toBe('wrong-version');
  expect(mods.get('d.jar')).toMatchObject({ name: 'D', version: '4' });
  expect(mods.get('d.jar')?.problem).toBeUndefined();
});

test('沒有模組資料夾時是空清單', async () => {
  const context = await createContext('fabric', '1.21.8');
  expect((await listInstalled({ ...context, kind: 'paper' }, offline)).mods).toEqual([]);
});

test('停用與啟用只改檔名，同一個模組不會同時啟用兩份', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'a.jar': await fabricJar('a'),
    'a-old.jar.disabled': await fabricJar('a', { version: '0.9.0' }),
  });
  await expect(setEnabled(context, 'a-old.jar.disabled', true)).rejects.toMatchObject({
    code: 'mod-duplicate',
  });
  expect(await setEnabled(context, 'a.jar', false)).toBe('a.jar.disabled');
  expect(await setEnabled(context, 'a-old.jar.disabled', true)).toBe('a-old.jar');
  expect(Object.keys(await snapshot(context.serverDir))).toEqual([
    'mods/a-old.jar',
    'mods/a.jar.disabled',
  ]);
});

test('別的模組需要時先回報，一起移除或強制時才刪除', async () => {
  const context = await createContext('fabric', '1.21.8', {
    'lib.jar': await fabricJar('lib'),
    'user.jar': await fabricJar('user', { depends: { lib: '*' } }),
  });
  const trashed: string[] = [];
  const trash = (path: string) => {
    trashed.push(path);
    return Promise.resolve();
  };
  expect(await findDependents(context, ['lib.jar'])).toEqual(['user']);
  await expect(removeMods(context, ['lib.jar'], { trash })).rejects.toMatchObject({
    code: 'mod-needed-by',
    params: { name: 'lib', dependents: 'user' },
  });
  await expect(setEnabled(context, 'lib.jar', false)).rejects.toMatchObject({
    code: 'mod-needed-by',
  });
  await expect(removeMods(context, ['../server.jar'], { trash })).rejects.toMatchObject({
    code: 'mod-not-found',
  });
  expect(trashed).toEqual([]);
  await removeMods(context, ['lib.jar', 'user.jar'], { trash });
  await removeMods(context, ['lib.jar'], { trash, force: true });
  expect(trashed).toHaveLength(3);
});
