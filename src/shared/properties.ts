export const PROPERTY_GROUPS = [
  'gameplay',
  'world',
  'players',
  'network',
  'performance',
  'resources',
  'advanced',
] as const;

export type PropertyGroup = (typeof PROPERTY_GROUPS)[number];
export type PropertyType = 'boolean' | 'integer' | 'string' | 'enum';

interface OptionSpec {
  value: string;
  formerValue?: string;
}

interface PropertySpec {
  key?: string;
  group: PropertyGroup;
  type: PropertyType;
  default: string;
  defaultSince?: { version: string; value: string };
  min?: number;
  max?: number;
  options?: Partial<Record<PropertyOptionId, OptionSpec>>;
  optionsRenamedIn?: string;
  since?: string;
  until?: string;
  advanced?: true;
  creationOnly?: true;
  secret?: true;
}

export type PropertyOptionId =
  | 'peaceful'
  | 'easy'
  | 'normal'
  | 'hard'
  | 'survival'
  | 'creative'
  | 'adventure'
  | 'spectator'
  | 'world-normal'
  | 'world-flat'
  | 'world-large-biomes'
  | 'world-amplified'
  | 'compression-deflate'
  | 'compression-lz4'
  | 'compression-none';

const INTEGER_LIMIT = 2_147_483_647;
const PORT = { type: 'integer', min: 1, max: 65_535 } as const;
const OFF = { type: 'boolean', default: 'false' } as const;
const ON = { type: 'boolean', default: 'true' } as const;
const EMPTY = { type: 'string', default: '' } as const;

const CATALOG = {
  gamemode: {
    group: 'gameplay',
    type: 'enum',
    default: 'survival',
    optionsRenamedIn: '1.14',
    options: {
      survival: { value: 'survival', formerValue: '0' },
      creative: { value: 'creative', formerValue: '1' },
      adventure: { value: 'adventure', formerValue: '2' },
      spectator: { value: 'spectator', formerValue: '3' },
    },
  },
  difficulty: {
    group: 'gameplay',
    type: 'enum',
    default: 'easy',
    optionsRenamedIn: '1.14',
    options: {
      peaceful: { value: 'peaceful', formerValue: '0' },
      easy: { value: 'easy', formerValue: '1' },
      normal: { value: 'normal', formerValue: '2' },
      hard: { value: 'hard', formerValue: '3' },
    },
  },
  pvp: { group: 'gameplay', ...ON, until: '1.21.9' },
  'allow-flight': { group: 'gameplay', ...OFF },
  'force-gamemode': { group: 'gameplay', ...OFF, advanced: true },
  'enable-command-block': { group: 'gameplay', ...OFF, until: '1.21.9', advanced: true },
  'allow-nether': { group: 'gameplay', ...ON, until: '1.21.9', advanced: true },
  'spawn-monsters': { group: 'gameplay', ...ON, until: '1.21.9', advanced: true },
  'spawn-animals': { group: 'gameplay', ...ON, until: '1.21.2', advanced: true },
  'spawn-npcs': { group: 'gameplay', ...ON, until: '1.21.2', advanced: true },
  'announce-player-achievements': { group: 'gameplay', ...ON, until: '1.12', advanced: true },

  'level-seed': { group: 'world', ...EMPTY, creationOnly: true },
  'level-type': {
    group: 'world',
    type: 'enum',
    default: 'world-normal',
    optionsRenamedIn: '1.19',
    creationOnly: true,
    options: {
      'world-normal': { value: 'minecraft:normal', formerValue: 'default' },
      'world-flat': { value: 'minecraft:flat', formerValue: 'flat' },
      'world-large-biomes': { value: 'minecraft:large_biomes', formerValue: 'largebiomes' },
      'world-amplified': { value: 'minecraft:amplified', formerValue: 'amplified' },
    },
  },
  hardcore: { group: 'world', ...OFF, creationOnly: true },
  'spawn-protection': { group: 'world', type: 'integer', default: '16', min: 0 },
  'level-name': { group: 'world', type: 'string', default: 'world', advanced: true },
  'generate-structures': { group: 'world', ...ON, creationOnly: true, advanced: true },
  'generator-settings': {
    group: 'world',
    ...EMPTY,
    defaultSince: { version: '1.16', value: '{}' },
    creationOnly: true,
    advanced: true,
  },
  'max-world-size': {
    group: 'world',
    type: 'integer',
    default: '29999984',
    min: 1,
    max: 29_999_984,
    since: '1.8',
    advanced: true,
  },
  'max-build-height': {
    group: 'world',
    type: 'integer',
    default: '256',
    min: 64,
    max: 256,
    until: '1.17',
    advanced: true,
  },
  'initial-enabled-packs': {
    group: 'world',
    type: 'string',
    default: 'vanilla',
    since: '1.19.3',
    creationOnly: true,
    advanced: true,
  },
  'initial-disabled-packs': {
    group: 'world',
    ...EMPTY,
    since: '1.19.3',
    creationOnly: true,
    advanced: true,
  },

  'max-players': {
    group: 'players',
    type: 'integer',
    default: '20',
    min: 0,
    max: INTEGER_LIMIT,
  },
  'white-list': {
    group: 'players',
    ...OFF,
    defaultSince: { version: '26.3', value: 'true' },
  },
  'online-mode': { group: 'players', ...ON },
  'enforce-whitelist': { group: 'players', ...OFF, since: '1.13', advanced: true },
  'player-idle-timeout': {
    group: 'players',
    type: 'integer',
    default: '0',
    min: 0,
    advanced: true,
  },
  'op-permission-level': {
    group: 'players',
    type: 'integer',
    default: '4',
    min: 0,
    max: 4,
    advanced: true,
  },
  'function-permission-level': {
    group: 'players',
    type: 'integer',
    default: '2',
    min: 1,
    max: 4,
    since: '1.14.4',
    advanced: true,
  },
  'enforce-secure-profile': { group: 'players', ...ON, since: '1.19', advanced: true },
  'previews-chat': {
    group: 'players',
    ...OFF,
    since: '1.19',
    until: '1.19.3',
    advanced: true,
  },
  'hide-online-players': { group: 'players', ...OFF, since: '1.18', advanced: true },
  'prevent-proxy-connections': { group: 'players', ...OFF, since: '1.11', advanced: true },
  'chat-spam-threshold-seconds': {
    group: 'players',
    type: 'integer',
    default: '10',
    min: 0,
    since: '26.2',
    advanced: true,
  },
  'command-spam-threshold-seconds': {
    group: 'players',
    type: 'integer',
    default: '10',
    min: 0,
    since: '26.2',
    advanced: true,
  },
  'broadcast-console-to-ops': { group: 'players', ...ON, since: '1.13', advanced: true },
  'broadcast-rcon-to-ops': { group: 'players', ...ON, since: '1.14', advanced: true },
  'enable-code-of-conduct': { group: 'players', ...OFF, since: '1.21.9', advanced: true },

  motd: { group: 'network', type: 'string', default: 'A Minecraft Server' },
  'server-port': { group: 'network', ...PORT, default: '25565' },
  'server-ip': { group: 'network', ...EMPTY, advanced: true },
  'enable-status': { group: 'network', ...ON, since: '1.16', advanced: true },
  'enable-legacy-status': { group: 'network', ...ON, since: '26.4', advanced: true },
  'accepts-transfers': { group: 'network', ...OFF, since: '1.20.5', advanced: true },
  'allowed-connection-ids': { group: 'network', ...EMPTY, since: '26.4', advanced: true },
  'log-ips': { group: 'network', ...ON, since: '1.20.2', advanced: true },
  'rate-limit': {
    group: 'network',
    type: 'integer',
    default: '0',
    min: 0,
    since: '1.16.2',
    advanced: true,
  },
  'network-compression-threshold': {
    group: 'network',
    type: 'integer',
    default: '256',
    min: -1,
    since: '1.8',
    advanced: true,
  },
  'key-rotation-period-seconds': {
    group: 'network',
    type: 'integer',
    default: '60',
    min: 0,
    since: '26.4',
    advanced: true,
  },

  'view-distance': { group: 'performance', type: 'integer', default: '10', min: 3, max: 32 },
  'simulation-distance': {
    group: 'performance',
    type: 'integer',
    default: '10',
    min: 3,
    max: 32,
    since: '1.18',
  },
  'pause-when-empty-seconds': {
    group: 'performance',
    type: 'integer',
    default: '60',
    min: -1,
    since: '1.21.2',
    advanced: true,
  },
  'entity-broadcast-range-percentage': {
    group: 'performance',
    type: 'integer',
    default: '100',
    min: 10,
    max: 1000,
    since: '1.16',
    advanced: true,
  },
  'max-tick-time': {
    group: 'performance',
    type: 'integer',
    default: '60000',
    min: -1,
    since: '1.8',
    advanced: true,
  },
  'sync-chunk-writes': { group: 'performance', ...ON, since: '1.16', advanced: true },
  'region-file-compression': {
    group: 'performance',
    type: 'enum',
    default: 'compression-deflate',
    since: '1.20.5',
    advanced: true,
    options: {
      'compression-deflate': { value: 'deflate' },
      'compression-lz4': { value: 'lz4' },
      'compression-none': { value: 'none' },
    },
  },
  'max-chained-neighbor-updates': {
    group: 'performance',
    type: 'integer',
    default: '1000000',
    min: -1,
    since: '1.19',
    advanced: true,
  },
  'use-native-transport': { group: 'performance', ...ON, since: '1.14', advanced: true },

  'resource-pack': { group: 'resources', ...EMPTY, advanced: true },
  'require-resource-pack': { group: 'resources', ...OFF, since: '1.17', advanced: true },
  'resource-pack-prompt': { group: 'resources', ...EMPTY, since: '1.17', advanced: true },
  'resource-pack-sha1': { group: 'resources', ...EMPTY, since: '1.9', advanced: true },
  'resource-pack-hash': {
    group: 'resources',
    ...EMPTY,
    since: '1.8',
    until: '1.9',
    advanced: true,
  },
  'resource-pack-id': { group: 'resources', ...EMPTY, since: '1.20.3', advanced: true },

  'enable-rcon': { group: 'advanced', ...OFF, advanced: true },
  'rcon-port': { key: 'rcon.port', group: 'advanced', ...PORT, default: '25575', advanced: true },
  'rcon-password': {
    key: 'rcon.password',
    group: 'advanced',
    ...EMPTY,
    advanced: true,
    secret: true,
  },
  'enable-query': { group: 'advanced', ...OFF, advanced: true },
  'query-port': { key: 'query.port', group: 'advanced', ...PORT, default: '25565', advanced: true },
  'management-server-enabled': { group: 'advanced', ...OFF, since: '1.21.9', advanced: true },
  'management-server-host': {
    group: 'advanced',
    type: 'string',
    default: 'localhost',
    since: '1.21.9',
    advanced: true,
  },
  'management-server-port': {
    group: 'advanced',
    type: 'integer',
    default: '0',
    min: 0,
    max: 65_535,
    since: '1.21.9',
    advanced: true,
  },
  'management-server-secret': {
    group: 'advanced',
    ...EMPTY,
    since: '1.21.9',
    advanced: true,
    secret: true,
  },
  'management-server-allowed-origins': {
    group: 'advanced',
    ...EMPTY,
    since: '1.21.11',
    advanced: true,
  },
  'management-server-tls-enabled': { group: 'advanced', ...ON, since: '1.21.9', advanced: true },
  'management-server-tls-keystore': {
    group: 'advanced',
    ...EMPTY,
    since: '1.21.9',
    advanced: true,
  },
  'management-server-tls-keystore-password': {
    group: 'advanced',
    ...EMPTY,
    since: '1.21.9',
    advanced: true,
    secret: true,
  },
  'status-heartbeat-interval': {
    group: 'advanced',
    type: 'integer',
    default: '0',
    min: 0,
    since: '1.21.9',
    advanced: true,
  },
  'status-contact-details': { group: 'advanced', ...EMPTY, since: '26.4', advanced: true },
  'bug-report-link': { group: 'advanced', ...EMPTY, since: '1.21', advanced: true },
  'enable-jmx-monitoring': { group: 'advanced', ...OFF, since: '1.16', advanced: true },
  'text-filtering-config': { group: 'advanced', ...EMPTY, since: '1.16.4', advanced: true },
  'text-filtering-version': {
    group: 'advanced',
    type: 'integer',
    default: '0',
    min: 0,
    max: 1,
    since: '1.21.2',
    advanced: true,
  },
  'snooper-enabled': { group: 'advanced', ...ON, until: '1.18', advanced: true },
} as const satisfies Record<string, PropertySpec>;

export type PropertyId = keyof typeof CATALOG;

export interface PropertyOption {
  id: PropertyOptionId;
  value: string;
  aliases: string[];
}

export interface PropertyDefinition {
  id: PropertyId;
  key: string;
  type: PropertyType;
  default: string;
  min?: number;
  max?: number;
  options: PropertyOption[];
  advanced: boolean;
  creationOnly: boolean;
  secret: boolean;
}

export interface PropertySection {
  group: PropertyGroup;
  items: PropertyDefinition[];
}

export interface PropertyCatalog {
  sections: PropertySection[];
  unlisted: string[];
}

const SPECS = Object.entries(CATALOG) as [PropertyId, PropertySpec][];

const versionParts = (version: string): number[] =>
  version.split(/[.-]/).map(part => Number.parseInt(part, 10) || 0);

const reaches = (version: string, milestone: string): boolean => {
  const actual = versionParts(version);
  const wanted = versionParts(milestone);
  const index = [0, 1, 2].find(part => (actual[part] ?? 0) !== (wanted[part] ?? 0));
  return index === undefined || (actual[index] ?? 0) > (wanted[index] ?? 0);
};

const appliesTo = (version: string, { since, until }: PropertySpec): boolean =>
  (since === undefined || reaches(version, since)) &&
  (until === undefined || !reaches(version, until));

const optionsFor = (version: string, spec: PropertySpec): PropertyOption[] => {
  const renamed = spec.optionsRenamedIn === undefined || reaches(version, spec.optionsRenamedIn);
  return (Object.entries(spec.options ?? {}) as [PropertyOptionId, OptionSpec][]).map(
    ([id, { value, formerValue }]) =>
      renamed || formerValue === undefined
        ? { id, value, aliases: formerValue === undefined ? [] : [formerValue] }
        : { id, value: formerValue, aliases: [value] },
  );
};

const describe = (id: PropertyId, spec: PropertySpec, version: string): PropertyDefinition => {
  const options = optionsFor(version, spec);
  const { defaultSince, min, max } = spec;
  const initial =
    defaultSince && reaches(version, defaultSince.version) ? defaultSince.value : spec.default;
  return {
    id,
    key: spec.key ?? id,
    type: spec.type,
    default: options.find(option => option.id === initial)?.value ?? initial,
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    options,
    advanced: spec.advanced ?? false,
    creationOnly: spec.creationOnly ?? false,
    secret: spec.secret ?? false,
  };
};

export const propertiesFor = (
  version: string,
  keysInFile: readonly string[] = [],
): PropertyCatalog => {
  const available = SPECS.filter(([, spec]) => appliesTo(version, spec));
  const listed = new Set(available.map(([id, spec]) => spec.key ?? id));
  return {
    sections: PROPERTY_GROUPS.map(group => ({
      group,
      items: available
        .filter(([, spec]) => spec.group === group)
        .map(([id, spec]) => describe(id, spec, version)),
    })).filter(section => section.items.length > 0),
    unlisted: keysInFile.filter(key => !listed.has(key)),
  };
};

const plainOption = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/^minecraft:/, '');

export const selectedOption = (
  definition: PropertyDefinition,
  value: string,
): PropertyOption | undefined =>
  definition.options.find(option =>
    [option.value, ...option.aliases].some(known => plainOption(known) === plainOption(value)),
  );

export const isValidProperty = (definition: PropertyDefinition, value: string): boolean => {
  switch (definition.type) {
    case 'boolean':
      return value === 'true' || value === 'false';
    case 'integer':
      return (
        /^-?\d{1,15}$/.test(value) &&
        Number(value) >= (definition.min ?? -Infinity) &&
        Number(value) <= (definition.max ?? Infinity)
      );
    case 'enum':
      return selectedOption(definition, value) !== undefined;
    case 'string':
      return !/[\r\n]/.test(value);
  }
};
