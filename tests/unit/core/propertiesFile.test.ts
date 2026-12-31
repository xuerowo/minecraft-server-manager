import { expect, test } from 'vitest';
import { makePropertiesPortable, PropertiesFile, updateProperties } from '@lib/propertiesFile';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { temporaryDirectory } from '../../helpers/temp';

const source =
  '#Minecraft server properties\n#Mon\nlevel-seed=-7483920174829301745\n\nmotd=\\u6211\\u7684\\: A=B\nlevel-name=島國 [1.16.5]\ngenerator-settings={}\n';

test('沒有修改時逐字相同', () => {
  expect(PropertiesFile.parse(source).toString()).toBe(source);
  expect(PropertiesFile.parse(source.replaceAll('\n', '\r\n')).toString()).toBe(
    source.replaceAll('\n', '\r\n'),
  );
});

test('跨行寫的值會接起來，改掉後不留下半截', () => {
  const split = 'motd=第一段\\\n   第二段\nmax-players=5\n';
  const file = PropertiesFile.parse(split);
  expect(file.entries()).toEqual({ motd: '第一段第二段', 'max-players': '5' });
  expect(file.toString()).toBe(split);
  file.set('motd', 'hi');
  expect(file.toString()).toBe('motd=hi\nmax-players=5\n');
});

test('只改動指定的鍵，長種子與註解保留', () => {
  const file = PropertiesFile.parse(source);
  file.set('generator-settings', '{"a":1}');
  file.set('max-players', '5');
  expect(file.toString()).toBe(source.replace('={}', '={"a":1}') + 'max-players=5\n');
});

test('特殊字元寫入後讀回相同', () => {
  for (const value of [
    '我的: A=B',
    ' 開頭空白',
    'C:\\世界\\新',
    '§a綠色 😀',
    '第一行\n第二行',
    '',
  ]) {
    const file = PropertiesFile.parse(source);
    file.set('motd', value);
    expect(PropertiesFile.parse(file.toString()).get('motd')).toBe(value);
  }
  expect(PropertiesFile.parse(source).get('motd')).toBe('我的: A=B');
  expect(PropertiesFile.parse(source).get('level-name')).toBe('島國 [1.16.5]');
});

test('舊版伺服器只認得跳脫字元，直接寫的中文會先轉換，其他行不動', async () => {
  const directory = await temporaryDirectory();
  const file = join(directory, 'server.properties');
  const expected = source.replace('島國', '\\u5cf6\\u570b');
  for (const convert of [
    () => makePropertiesPortable(directory),
    () => updateProperties(directory, { 'level-seed': '-7483920174829301745' }),
  ]) {
    await writeFile(file, source);
    await convert();
    expect(await readFile(file, 'utf8')).toBe(expected);
  }
});

test('不是 UTF-8 的設定檔照伺服器的讀法解讀，不會變成問號', async () => {
  const directory = await temporaryDirectory();
  const file = join(directory, 'server.properties');
  await writeFile(file, Buffer.from('motd=caf\u00e9\nmax-players=5\n', 'latin1'));
  await updateProperties(directory, { 'max-players': '6' });
  expect(await readFile(file, 'utf8')).toBe('motd=caf\\u00e9\nmax-players=6\n');
});
