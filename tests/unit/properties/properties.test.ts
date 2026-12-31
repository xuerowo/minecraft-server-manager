import { describe, expect, it } from 'vitest';
import { dictionaries } from '@shared/i18n';
import {
  isValidProperty,
  propertiesFor,
  selectedOption,
  type PropertyDefinition,
} from '@shared/properties';

const allFor = (version: string): PropertyDefinition[] =>
  propertiesFor(version).sections.flatMap(section => section.items);

const keysFor = (version: string): string[] => allFor(version).map(item => item.key);

const find = (version: string, key: string): PropertyDefinition => {
  const found = allFor(version).find(item => item.key === key);
  if (!found) throw new Error(`${key} is not offered for ${version}`);
  return found;
};

const EVERY_VERSION = [
  'allow-flight',
  'difficulty',
  'enable-query',
  'enable-rcon',
  'force-gamemode',
  'gamemode',
  'generate-structures',
  'generator-settings',
  'hardcore',
  'level-name',
  'level-seed',
  'level-type',
  'max-players',
  'motd',
  'online-mode',
  'op-permission-level',
  'player-idle-timeout',
  'resource-pack',
  'server-ip',
  'server-port',
  'spawn-protection',
  'view-distance',
  'white-list',
];

const GENERATED: Record<string, string[]> = {
  '1.7.10': [
    ...EVERY_VERSION,
    'allow-nether',
    'announce-player-achievements',
    'enable-command-block',
    'max-build-height',
    'pvp',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
  ],
  '1.8.9': [
    ...EVERY_VERSION,
    'allow-nether',
    'announce-player-achievements',
    'enable-command-block',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'pvp',
    'resource-pack-hash',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
  ],
  '1.11.2': [
    ...EVERY_VERSION,
    'allow-nether',
    'announce-player-achievements',
    'enable-command-block',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'resource-pack-sha1',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
  ],
  '1.12.2': [
    ...EVERY_VERSION,
    'allow-nether',
    'enable-command-block',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'resource-pack-sha1',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
  ],
  '1.13.2': [
    ...EVERY_VERSION,
    'allow-nether',
    'broadcast-console-to-ops',
    'enable-command-block',
    'enforce-whitelist',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'resource-pack-sha1',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
  ],
  '1.14': [
    ...EVERY_VERSION,
    'allow-nether',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'enable-command-block',
    'enforce-whitelist',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'query.port',
    'rcon.password',
    'rcon.port',
    'resource-pack-sha1',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
    'use-native-transport',
  ],
  '1.14.4': [
    ...EVERY_VERSION,
    'allow-nether',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'enable-command-block',
    'enforce-whitelist',
    'function-permission-level',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'query.port',
    'rcon.password',
    'rcon.port',
    'resource-pack-sha1',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
    'use-native-transport',
  ],
  '1.16.5': [
    ...EVERY_VERSION,
    'allow-nether',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'enable-command-block',
    'enable-jmx-monitoring',
    'enable-status',
    'enforce-whitelist',
    'entity-broadcast-range-percentage',
    'function-permission-level',
    'max-build-height',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'query.port',
    'rate-limit',
    'rcon.password',
    'rcon.port',
    'resource-pack-sha1',
    'snooper-enabled',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
    'sync-chunk-writes',
    'text-filtering-config',
    'use-native-transport',
  ],
  '1.18.2': [
    ...EVERY_VERSION,
    'allow-nether',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'enable-command-block',
    'enable-jmx-monitoring',
    'enable-status',
    'enforce-whitelist',
    'entity-broadcast-range-percentage',
    'function-permission-level',
    'hide-online-players',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'query.port',
    'rate-limit',
    'rcon.password',
    'rcon.port',
    'require-resource-pack',
    'resource-pack-prompt',
    'resource-pack-sha1',
    'simulation-distance',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
    'sync-chunk-writes',
    'text-filtering-config',
    'use-native-transport',
  ],
  '1.19.4': [
    ...EVERY_VERSION,
    'allow-nether',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'enable-command-block',
    'enable-jmx-monitoring',
    'enable-status',
    'enforce-secure-profile',
    'enforce-whitelist',
    'entity-broadcast-range-percentage',
    'function-permission-level',
    'hide-online-players',
    'initial-disabled-packs',
    'initial-enabled-packs',
    'max-chained-neighbor-updates',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'prevent-proxy-connections',
    'pvp',
    'query.port',
    'rate-limit',
    'rcon.password',
    'rcon.port',
    'require-resource-pack',
    'resource-pack-prompt',
    'resource-pack-sha1',
    'simulation-distance',
    'spawn-animals',
    'spawn-monsters',
    'spawn-npcs',
    'sync-chunk-writes',
    'text-filtering-config',
    'use-native-transport',
  ],
  '1.21.8': [
    ...EVERY_VERSION,
    'accepts-transfers',
    'allow-nether',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'bug-report-link',
    'enable-command-block',
    'enable-jmx-monitoring',
    'enable-status',
    'enforce-secure-profile',
    'enforce-whitelist',
    'entity-broadcast-range-percentage',
    'function-permission-level',
    'hide-online-players',
    'initial-disabled-packs',
    'initial-enabled-packs',
    'log-ips',
    'max-chained-neighbor-updates',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'pause-when-empty-seconds',
    'prevent-proxy-connections',
    'pvp',
    'query.port',
    'rate-limit',
    'rcon.password',
    'rcon.port',
    'region-file-compression',
    'require-resource-pack',
    'resource-pack-id',
    'resource-pack-prompt',
    'resource-pack-sha1',
    'simulation-distance',
    'spawn-monsters',
    'sync-chunk-writes',
    'text-filtering-config',
    'text-filtering-version',
    'use-native-transport',
  ],
  '1.21.11': [
    ...EVERY_VERSION,
    'accepts-transfers',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'bug-report-link',
    'enable-code-of-conduct',
    'enable-jmx-monitoring',
    'enable-status',
    'enforce-secure-profile',
    'enforce-whitelist',
    'entity-broadcast-range-percentage',
    'function-permission-level',
    'hide-online-players',
    'initial-disabled-packs',
    'initial-enabled-packs',
    'log-ips',
    'management-server-allowed-origins',
    'management-server-enabled',
    'management-server-host',
    'management-server-port',
    'management-server-secret',
    'management-server-tls-enabled',
    'management-server-tls-keystore',
    'management-server-tls-keystore-password',
    'max-chained-neighbor-updates',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'pause-when-empty-seconds',
    'prevent-proxy-connections',
    'query.port',
    'rate-limit',
    'rcon.password',
    'rcon.port',
    'region-file-compression',
    'require-resource-pack',
    'resource-pack-id',
    'resource-pack-prompt',
    'resource-pack-sha1',
    'simulation-distance',
    'status-heartbeat-interval',
    'sync-chunk-writes',
    'text-filtering-config',
    'text-filtering-version',
    'use-native-transport',
  ],
  '26.4.1': [
    ...EVERY_VERSION,
    'accepts-transfers',
    'allowed-connection-ids',
    'broadcast-console-to-ops',
    'broadcast-rcon-to-ops',
    'bug-report-link',
    'chat-spam-threshold-seconds',
    'command-spam-threshold-seconds',
    'enable-code-of-conduct',
    'enable-jmx-monitoring',
    'enable-legacy-status',
    'enable-status',
    'enforce-secure-profile',
    'enforce-whitelist',
    'entity-broadcast-range-percentage',
    'function-permission-level',
    'hide-online-players',
    'initial-disabled-packs',
    'initial-enabled-packs',
    'key-rotation-period-seconds',
    'log-ips',
    'management-server-allowed-origins',
    'management-server-enabled',
    'management-server-host',
    'management-server-port',
    'management-server-secret',
    'management-server-tls-enabled',
    'management-server-tls-keystore',
    'management-server-tls-keystore-password',
    'max-chained-neighbor-updates',
    'max-tick-time',
    'max-world-size',
    'network-compression-threshold',
    'pause-when-empty-seconds',
    'prevent-proxy-connections',
    'query.port',
    'rate-limit',
    'rcon.password',
    'rcon.port',
    'region-file-compression',
    'require-resource-pack',
    'resource-pack-id',
    'resource-pack-prompt',
    'resource-pack-sha1',
    'simulation-distance',
    'status-contact-details',
    'status-heartbeat-interval',
    'sync-chunk-writes',
    'text-filtering-config',
    'text-filtering-version',
    'use-native-transport',
  ],
};

const WRITTEN_ONCE_ENABLED = ['query.port', 'rcon.port', 'rcon.password'];

describe('propertiesFor', () => {
  it.each(Object.entries(GENERATED))('offers exactly what a %s server writes', (version, keys) => {
    expect(keysFor(version).sort()).toEqual(
      [...new Set([...keys, ...WRITTEN_ONCE_ENABLED])].sort(),
    );
  });

  it('keeps the everyday list short', () => {
    for (const version of ['1.8.9', '1.16.5', '1.20.1', '26.4.1']) {
      const everyday = allFor(version).filter(item => !item.advanced);
      expect(everyday.length).toBeGreaterThanOrEqual(12);
      expect(everyday.length).toBeLessThanOrEqual(15);
    }
  });

  it('lists keys it does not know or that no longer apply', () => {
    expect(propertiesFor('1.21.11', ['motd', 'pvp', 'custom-key']).unlisted).toEqual([
      'pvp',
      'custom-key',
    ]);
  });

  it('uses the option values each version understands', () => {
    expect(find('1.12.2', 'difficulty').default).toBe('1');
    expect(find('1.14', 'difficulty').default).toBe('easy');
    expect(find('1.12.2', 'gamemode').options.map(option => option.value)).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
    expect(find('1.18.2', 'level-type').default).toBe('default');
    expect(find('1.19', 'level-type').default).toBe('minecraft:normal');
  });

  it('follows the changed whitelist default', () => {
    expect(find('1.21.11', 'white-list').default).toBe('false');
    expect(find('26.4.1', 'white-list').default).toBe('true');
  });

  it('marks what only counts when a world is created', () => {
    const creationOnly = allFor('26.4.1').filter(item => item.creationOnly);
    expect(creationOnly.map(item => item.key).sort()).toEqual([
      'generate-structures',
      'generator-settings',
      'hardcore',
      'initial-disabled-packs',
      'initial-enabled-packs',
      'level-seed',
      'level-type',
    ]);
  });

  it('gives every default a valid value', () => {
    for (const version of Object.keys(GENERATED))
      for (const item of allFor(version))
        expect(isValidProperty(item, item.default), item.key).toBe(true);
  });
});

describe('selectedOption', () => {
  it('matches older spellings and upper case', () => {
    expect(selectedOption(find('1.21.8', 'difficulty'), '2')?.id).toBe('normal');
    expect(selectedOption(find('1.8.9', 'level-type'), 'LARGEBIOMES')?.id).toBe(
      'world-large-biomes',
    );
    expect(selectedOption(find('1.21.8', 'level-type'), 'minecraft:flat')?.id).toBe('world-flat');
    expect(selectedOption(find('1.21.8', 'level-type'), 'mymod:islands')).toBeUndefined();
  });
});

describe('isValidProperty', () => {
  it.each([
    ['server-port', '25565', true],
    ['server-port', '70000', false],
    ['server-port', '', false],
    ['view-distance', '2', false],
    ['view-distance', '32', true],
    ['max-tick-time', '-1', true],
    ['max-players', '1.5', false],
    ['allow-flight', 'yes', false],
    ['motd', 'line\nbreak', false],
    ['difficulty', 'brutal', false],
  ])('%s=%j is %s', (key, value, expected) => {
    expect(isValidProperty(find('1.21.8', key), value)).toBe(expected);
  });
});

describe('texts', () => {
  it.each(['zh-TW', 'zh-CN', 'en-US'] as const)(
    'cover every item, group and option in %s',
    language => {
      const { properties } = dictionaries[language];
      for (const version of Object.keys(GENERATED))
        for (const { group, items } of propertiesFor(version).sections) {
          expect(properties.groups[group]).toBeTruthy();
          for (const item of items) {
            expect(properties.items[item.id].label, item.id).toBeTruthy();
            expect(properties.items[item.id].help, item.id).toBeTruthy();
            for (const option of item.options) expect(properties.options[option.id]).toBeTruthy();
          }
        }
    },
  );

  it.each(['zh-TW', 'zh-CN'] as const)('avoid exclamation marks and dashes in %s', language => {
    expect(
      JSON.stringify([dictionaries[language].properties, dictionaries[language].diagnosis]),
    ).not.toMatch(/[!！—]/);
  });
});
