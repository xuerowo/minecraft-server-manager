import { mkdir, readFile, writeFile } from 'node:fs/promises';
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

test('備份的世界資訊損壞時，連程式一起還原也會拒絕', async () => {
  const { backups, directory } = await open({});
  const level = join(directory, 'world', 'level.dat');
  const intact = await readFile(level);
  await writeFile(level, 'broken');
  const path = await backups.create('a', 'before-upgrade');
  await writeFile(level, intact);
  const selection = { program: true, settings: false, playerLists: false, mods: false };
  await expect(backups.restore('a', path, { ...selection, world: 'world' })).rejects.toMatchObject({
    code: 'level-unreadable',
  });
  expect(await readFile(level)).toEqual(intact);
});

test('伺服器沒有回報暫停存檔時不備份，並請它恢復自動存檔', async () => {
  const { manager, backups } = await open({});
  const server = manager.get('a');
  const sent: string[] = [];
  Object.assign(server, {
    state: 'running',
    send: (command: string) => sent.push(command),
    waitForSystemLine: (pattern: RegExp) => Promise.resolve(!/disabled/.test(pattern.source)),
  });
  await expect(backups.create('a', 'manual')).rejects.toMatchObject({ code: 'save-timeout' });
  expect(sent).toEqual(['save-off', 'save-on']);
  Object.assign(server, { state: 'stopped' });
  expect(await backups.list('a')).toEqual([]);
});

test('改啟動設定時只動指定的項目，其他以檔案裡的為準', async () => {
  const { manager, directory } = await open({});
  await writeTree(directory, {
    'start.bat':
      '@echo off\r\njava -Xms1G -Xmx3G -XX:+UseZGC --add-opens java.base/java.lang=ALL-UNNAMED -jar server.jar nogui\r\n',
  });
  await manager.setLaunchSettings('a', { maxMemoryMb: 4096 });
  const script = (await readTree(directory))['start.bat'];
  expect(script).toContain('-Xmx4096M');
  expect(script).toContain('-XX:+UseZGC --add-opens java.base/java.lang=ALL-UNNAMED');
});
