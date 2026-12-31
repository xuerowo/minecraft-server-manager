import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { PropertiesService } from '@lib/manager/PropertiesService';
import { readProperties } from '@lib/propertiesFile';
import { readTree, temporaryDirectory, writeTree } from '../../helpers/temp';
import { openWorkspace } from '../../helpers/workspace';
import { encodeNbt, tag } from '../map/support';

const NOWHERE = { executable: 'none', script: 'none' };
const SCRIPT = '@echo off\r\njava -Xmx1G -jar server.jar nogui';

const open = async (files: Record<string, string>) => {
  const root = await temporaryDirectory();
  const directory = join(root, 'servers', 'a');
  await writeTree(directory, {
    'server.jar': 'jar',
    'start.bat': `${SCRIPT}\r\n`,
    'server.properties': 'level-name=world\nserver-port=25741\n',
    ...files,
  });
  await mkdir(join(directory, 'world'), { recursive: true });
  const level = gzipSync(encodeNbt({ Data: tag.compound({}) }));
  await writeFile(join(directory, 'world', 'level.dat'), level);
  const workspace = await openWorkspace(NOWHERE, root);
  await workspace.manager.scan();
  return { ...workspace, directory };
};

test('啟動腳本指定了連接埠時，在設定頁改的值不會被腳本蓋回去', async () => {
  const { manager, directory } = await open({ 'start.bat': `${SCRIPT} --port 25741\r\n` });
  await new PropertiesService(manager).write('a', { 'server-port': '25742' });
  await manager.reserve('a', () => Promise.resolve());
  expect((await readProperties(directory)).get('server-port')).toBe('25742');
  expect((await readTree(directory))['start.bat']).not.toContain('--port');
  expect(manager.get('a').facts.port).toBe(25742);
});

test('結束程式時等正在寫入的修改完成，之後不再接受新的修改', async () => {
  const { manager } = await open({});
  let finished = false;
  const edit = manager.edit('a', async () => {
    await new Promise(resolve => setTimeout(resolve, 300));
    finished = true;
  });
  await manager.stopAll();
  expect(finished).toBe(true);
  await edit;
  await expect(manager.edit('a', () => Promise.resolve())).rejects.toMatchObject({
    code: 'server-busy',
  });
});

test('世界放在伺服器資料夾外面時不換版本，也不動任何檔案', async () => {
  const { provisioner, directory } = await open({
    'start.bat': `${SCRIPT} --universe D:\\worlds\r\n`,
  });
  const before = await readTree(directory);
  await expect(provisioner.upgrade('a', 'vanilla', '1.21.8')).rejects.toMatchObject({
    code: 'launch-script-invalid',
  });
  expect(await readTree(directory)).toEqual(before);
});

test('手動備份不改寫設定檔，還原後可以再還原回來', async () => {
  const properties = 'level-name=world\nserver-port=25741\nmotd=你好\n';
  const { backups, directory } = await open({
    'server.properties': properties,
    'world/region/r.0.0.mca': 'old',
  });
  const path = await backups.create('a', 'manual');
  expect((await readTree(directory))['server.properties']).toBe(properties);
  await writeTree(directory, { 'world/region/r.0.0.mca': 'new' });
  const parts = { program: false, settings: false, playerLists: false, mods: false };
  await backups.restore('a', path, { ...parts, world: 'world' });
  expect((await readTree(directory))['world/region/r.0.0.mca']).toBe('old');
  const [safety] = await backups.list('a');
  expect(safety).toMatchObject({ reason: 'before-restore', worlds: ['world'] });
  await backups.restore('a', safety!.id, { ...parts, world: 'world' });
  expect((await readTree(directory))['world/region/r.0.0.mca']).toBe('new');
});
