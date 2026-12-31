import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import { checkUpdates, planInstall, planUpdates } from '@lib/mods';
import { catalog, contextWith, resetModrinth } from './fakeModrinth';
import { fabricJar } from './fixtures';

vi.mock('@lib/http', () => import('./fakeModrinth'));

beforeEach(resetModrinth);

test('必要相依查不到或不支援這種伺服器時，擋下安裝並說明是誰需要', async () => {
  catalog.set('main', { loaders: ['paper'], requires: ['gone', 'forge-lib', 'late'] });
  catalog.set('forge-lib', { loaders: ['forge'] });
  catalog.set('late', { loaders: ['paper'], unpublished: true });
  const plan = await planInstall(await contextWith('paper', {}), ['main']);
  expect(plan.blockers.sort((a, b) => a.title.localeCompare(b.title))).toEqual([
    { title: 'forge-lib', reason: 'no-version', with: 'main' },
    { title: 'gone', reason: 'no-version', with: 'main' },
    { title: 'late', reason: 'no-version', with: 'main' },
  ]);
  expect(plan.conflicts).toHaveLength(3);
});

test('同一個檔案也支援別的平台時，只有那個平台才要的相依不擋安裝', async () => {
  catalog.set('hybrid', { loaders: ['paper', 'fabric'], requires: ['fabric-only', 'client-only'] });
  catalog.set('fabric-only', { loaders: ['fabric'] });
  catalog.set('client-only', { loaders: ['minecraft'], server_side: 'unsupported' });
  const plan = await planInstall(await contextWith('paper', {}), ['hybrid']);
  expect(plan.blockers).toEqual([]);
  expect(plan.install.map(item => item.projectId)).toEqual(['hybrid']);
});

test('更新時，停用中的相依不算已經有，會換成啟用的新版', async () => {
  catalog.set('user', { loaders: ['paper'], requires: ['lib'] });
  catalog.set('lib', { loaders: ['paper'] });
  const context = await contextWith('paper', { 'user.jar': 'user', 'lib.jar.disabled': 'lib' });
  const plan = await planUpdates(context, ['user.jar']);
  expect(plan.install.map(({ file, replaces }) => [file, replaces])).toEqual([
    ['user-2.jar', 'user.jar'],
    ['lib-2.jar', 'lib.jar.disabled'],
  ]);
});

test('更新停用中的項目時維持停用，也不替它裝相依', async () => {
  catalog.set('user', { loaders: ['paper'], requires: ['lib'] });
  catalog.set('lib', { loaders: ['paper'] });
  const context = await contextWith('paper', { 'user.jar.disabled': 'user' });
  const plan = await planUpdates(context, ['user.jar.disabled']);
  expect(plan.install.map(item => item.file)).toEqual(['user-2.jar.disabled']);
});

test('檢查更新時標出查不到的項目，不當成最新', async () => {
  catalog.set('fresh', { loaders: ['fabric'] });
  catalog.set('stale', { loaders: ['fabric'], unpublished: true });
  const context = await contextWith('fabric', { 'fresh.jar': 'fresh', 'stale.jar': 'stale' });
  await writeFile(join(context.serverDir, 'mods', 'handmade.jar'), await fabricJar('handmade'));
  const found = await checkUpdates(context);
  expect(found.map(mod => [mod.file, mod.update?.version, mod.updateUnknown])).toEqual([
    ['fresh.jar', '2', undefined],
    ['handmade.jar', undefined, true],
    ['stale.jar', undefined, true],
  ]);
});
