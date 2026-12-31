import { expect, test } from 'vitest';
import { PropertiesFile } from '@lib/propertiesFile';

const source =
  '#Minecraft server properties\n#Mon\nlevel-seed=-7483920174829301745\n\nmotd=\\u6211\\u7684\\: A=B\nlevel-name=島國 [1.16.5]\ngenerator-settings={}\n';

test('沒有修改時逐字相同', () => {
  expect(PropertiesFile.parse(source).toString()).toBe(source);
  expect(PropertiesFile.parse(source.replaceAll('\n', '\r\n')).toString()).toBe(
    source.replaceAll('\n', '\r\n'),
  );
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
