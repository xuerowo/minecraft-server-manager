import { describe, expect, test } from 'vitest';
import { matchesAny, normalizeGameVersion } from '../../../src/lib/mods/predicates';
import { parseYaml } from '../../../src/lib/mods/yaml';

describe('Fabric 版本條件', () => {
  test.each([
    ['1.21.8', '>=1.21.8', true],
    ['1.21.8', '>=1.21.9', false],
    ['1.21.8', '~1.21.5', true],
    ['1.22', '~1.21.5', false],
    ['1.21.8', '1.21', false],
    ['1.21', '1.21.0', true],
    ['1.21.8', '1.21.x', true],
    ['1.20.6', '1.21.x', false],
    ['26.4.1', '>=26.4- <26.5-', true],
    ['26.5-rc.1', '>=26.4- <26.5-', false],
    ['26.4-rc.2', '>=26.4', false],
    ['26.4-rc.2', '>=26.4-rc.1', true],
    ['26.4-rc.10', '>26.4-rc.9', true],
    ['26.4.1', '^26.1', true],
    ['26.4.1', '^25.1', false],
    ['0.170.1+26.4.1', '>=0.170.1+26.2', true],
    ['26.4.1', '>= 26.4', true],
    ['26.4.1', '*', true],
    ['25w31a', '>=1.21', true],
  ])('%s 對 %s 是 %s', (version, range, expected) => {
    expect(matchesAny(version, [range])).toBe(expected);
  });

  test('陣列代表任一符合即可', () => {
    expect(matchesAny('1.21.1', ['1.20.1', '1.21.1'])).toBe(true);
    expect(matchesAny('1.21.2', ['1.20.1', '1.21.1'])).toBe(false);
  });

  test('測試版的 Minecraft 版本改成 Fabric 的寫法', () => {
    expect(normalizeGameVersion('26.4-rc-2')).toBe('26.4-rc.2');
    expect(normalizeGameVersion('1.21.9-pre4')).toBe('1.21.9-beta.4');
    expect(normalizeGameVersion('1.21.8')).toBe('1.21.8');
  });
});

describe('plugin.yml 解析', () => {
  test('一般欄位、引號、註解、行內與區塊清單', () => {
    expect(
      parseYaml(
        [
          '# comment',
          "name: 'It''s'",
          'version: "1.2: beta" # tail',
          'api-version: 1.20',
          'website: https://example.com/#home',
          'depend: [Vault, "World Edit"]',
          'softdepend:',
          '- A',
          '- B',
          'provides:',
          '  - C',
          'main: a.b.Main',
        ].join('\r\n'),
      ),
    ).toEqual({
      name: "It's",
      version: '1.2: beta',
      'api-version': '1.20',
      website: 'https://example.com/#home',
      depend: ['Vault', 'World Edit'],
      softdepend: ['A', 'B'],
      provides: ['C'],
      main: 'a.b.Main',
    });
  });

  test('多行說明、跨行清單與巢狀區塊不影響後面的欄位', () => {
    expect(
      parseYaml(
        [
          'description: |',
          '  line one: yes',
          '  depend: [Fake]',
          'depend: [',
          '  Vault,',
          '  Essentials',
          ']',
          'commands:',
          '  home:',
          '    description: go',
          '    aliases: [h]',
          'dependencies:',
          '  server:',
          '    LuckPerms:',
          '      load: BEFORE',
          '      required: false',
          '    Vault: {load: BEFORE, required: true}',
          'name: X',
        ].join('\n'),
      ),
    ).toMatchObject({
      depend: ['Vault', 'Essentials'],
      commands: { home: { description: 'go', aliases: ['h'] } },
      dependencies: {
        server: {
          LuckPerms: { load: 'BEFORE', required: 'false' },
          Vault: { load: 'BEFORE', required: 'true' },
        },
      },
      name: 'X',
    });
  });

  test('整份用 JSON 寫成的 paper-plugin.yml', () => {
    const descriptor = {
      name: 'x-y',
      'api-version': '1.21.4',
      authors: ['A, B'],
      website: 'https://a.b/c',
    };
    expect(parseYaml(JSON.stringify(descriptor, null, 2))).toEqual(descriptor);
    expect(parseYaml(JSON.stringify(descriptor))).toEqual(descriptor);
  });
});
