import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import type { IpBan, PlayerRecord } from '@shared/types';
import { readTextIfExists, writeFileAtomic } from './files';
import { fetchJson } from './http';
import { atLeast } from './version';

const opSchema = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  level: z.number().default(4),
});
const listedSchema = z.looseObject({ uuid: z.string(), name: z.string() });
const banSchema = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  created: z.string().optional(),
  expires: z.string().optional(),
  source: z.string().optional(),
  reason: z.string().nullish(),
});
const ipBanSchema = z.looseObject({
  ip: z.string(),
  created: z.string().optional(),
  expires: z.string().optional(),
  source: z.string().optional(),
  reason: z.string().nullish(),
});

type Op = z.infer<typeof opSchema>;
type Listed = z.infer<typeof listedSchema>;
type Ban = z.infer<typeof banSchema>;
type IpBanEntry = z.infer<typeof ipBanSchema>;

interface ListFile<T> {
  file: string;
  parse: (text: string) => T[];
  format: (entries: T[]) => string;
}

interface ListFiles {
  ops: ListFile<Op>;
  whitelist: ListFile<Listed>;
  bans: ListFile<Ban>;
  ipBans: ListFile<IpBanEntry>;
}

const jsonList = <T>(file: string, schema: z.ZodType<T>): ListFile<T> => ({
  file,
  parse: text => z.array(schema).parse(JSON.parse(text)),
  format: entries => JSON.stringify(entries, null, 2),
});

const lineList = <T>(
  file: string,
  read: (line: string) => T,
  write: (entry: T) => string,
): ListFile<T> => ({
  file,
  parse: text =>
    text
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line !== '' && !line.startsWith('#'))
      .map(read),
  format: entries => entries.map(entry => `${write(entry)}\n`).join(''),
});

type BanDetails = Pick<Ban, 'created' | 'source' | 'expires' | 'reason'>;

const splitBan = (line: string): [subject: string, details: BanDetails] => {
  const [subject = '', created, source, expires, ...reason] = line.split('|');
  return [
    subject.trim(),
    { created: created?.trim(), source, expires: expires?.trim(), reason: reason.join('|') },
  ];
};

const joinBan = (subject: string, { created, source, expires, reason }: BanDetails): string =>
  [
    subject,
    created ?? formatDate(Date.now()),
    source ?? 'Server',
    expires === undefined || expires === 'forever' ? 'Forever' : expires,
    reason ?? '',
  ].join('|');

const readName = (name: string): Listed => ({ uuid: '', name });
const writeName = ({ name }: Listed): string => name;

const TEXT_LISTS: ListFiles = {
  ops: lineList('ops.txt', name => ({ uuid: '', name, level: 4 }), writeName),
  whitelist: lineList('white-list.txt', readName, writeName),
  bans: lineList(
    'banned-players.txt',
    line => {
      const [name, details] = splitBan(line);
      return { uuid: '', name, ...details };
    },
    ban => joinBan(ban.name, ban),
  ),
  ipBans: lineList(
    'banned-ips.txt',
    line => {
      const [ip, details] = splitBan(line);
      return { ip, ...details };
    },
    ban => joinBan(ban.ip, ban),
  ),
};

const NAME_ONLY_LISTS: ListFiles = {
  ...TEXT_LISTS,
  bans: lineList('banned-players.txt', readName, writeName),
  ipBans: lineList(
    'banned-ips.txt',
    ip => ({ ip }),
    ({ ip }) => ip,
  ),
};

const JSON_LISTS: ListFiles = {
  ops: jsonList('ops.json', opSchema),
  whitelist: jsonList('whitelist.json', listedSchema),
  bans: jsonList('banned-players.json', banSchema),
  ipBans: jsonList('banned-ips.json', ipBanSchema),
};

const CACHE = jsonList(
  'usercache.json',
  z.looseObject({ uuid: z.string(), name: z.string(), expiresOn: z.string().optional() }),
);

export const identifiesByName = (version: string): boolean =>
  version !== '' && !atLeast(version, '1.7.6');

const filesFor = (version: string): ListFiles => {
  if (!identifiesByName(version)) return JSON_LISTS;
  return atLeast(version, '1.3') ? TEXT_LISTS : NAME_ONLY_LISTS;
};

const readList = async <T>(serverDir: string, { file, parse }: ListFile<T>): Promise<T[]> => {
  const text = await readTextIfExists(join(serverDir, file));
  if (text === null || text.trim() === '') return [];
  try {
    return parse(text);
  } catch (error) {
    throw new AppError('list-corrupt', { file }, { cause: error });
  }
};

const writeList = <T>(serverDir: string, list: ListFile<T>, entries: T[]): Promise<void> =>
  writeFileAtomic(join(serverDir, list.file), list.format(entries));

const parseDate = (text: string | undefined): number | undefined => {
  const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d{2})(\d{2})$/.exec(text ?? '');
  const at = match ? Date.parse(`${match[1]}T${match[2]}${match[3]}:${match[4]}`) : Number.NaN;
  return Number.isNaN(at) ? undefined : at;
};

const formatDate = (at: number): string =>
  `${new Date(at).toISOString().slice(0, 19).replace('T', ' ')} +0000`;

const inForce = ({ expires }: BanDetails): boolean => (parseDate(expires) ?? Infinity) > Date.now();

export interface PlayerIdentity {
  uuid: string;
  name: string;
}

export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export const samePlayer = (a: PlayerIdentity, b: PlayerIdentity): boolean =>
  a.uuid && b.uuid ? a.uuid.toLowerCase() === b.uuid.toLowerCase() : sameName(a.name, b.name);

export interface PlayerLists {
  players: Omit<PlayerRecord, 'online' | 'lastSeen'>[];
  ipBans: IpBan[];
}

export const readPlayerLists = async (serverDir: string, version = ''): Promise<PlayerLists> => {
  const files = filesFor(version);
  const [ops, whitelist, allBans, allIpBans, cache] = await Promise.all([
    readList(serverDir, files.ops),
    readList(serverDir, files.whitelist),
    readList(serverDir, files.bans),
    readList(serverDir, files.ipBans),
    readList(serverDir, CACHE).catch(() => []),
  ]);
  const bans = allBans.filter(inForce);
  const known = new Map<string, PlayerIdentity>();
  for (const { uuid, name } of [...cache, ...whitelist, ...ops, ...allBans]) {
    const key = (uuid || name).toLowerCase();
    if (key && !known.has(key)) known.set(key, { uuid, name });
  }
  const players = [...known.values()].map(player => {
    const isPlayer = (entry: PlayerIdentity): boolean => samePlayer(entry, player);
    const op = ops.find(isPlayer);
    const ban = bans.find(isPlayer);
    const expires = parseDate(ban?.expires);
    const created = parseDate(ban?.created);
    return {
      ...player,
      whitelisted: whitelist.some(isPlayer),
      ...(op ? { op: { level: op.level } } : {}),
      ...(ban
        ? {
            ban: {
              reason: ban.reason ?? '',
              ...(expires ? { expires } : {}),
              ...(created ? { created } : {}),
            },
          }
        : {}),
    };
  });
  return {
    players: players.sort((a, b) => a.name.localeCompare(b.name)),
    ipBans: allIpBans.filter(inForce).map(entry => {
      const expires = parseDate(entry.expires);
      return { ip: entry.ip, reason: entry.reason ?? '', ...(expires ? { expires } : {}) };
    }),
  };
};

export const isRememberedByServer = async (
  serverDir: string,
  player: PlayerIdentity,
): Promise<boolean> =>
  (await readList(serverDir, CACHE).catch(() => [])).some(
    entry => samePlayer(entry, player) && inForce({ expires: entry.expiresOn }),
  );

export interface ListTarget {
  directory: string;
  version: string;
}

const replacePlayer = async <T extends PlayerIdentity>(
  { directory }: ListTarget,
  list: ListFile<T>,
  player: PlayerIdentity,
  create: ((existing: T | undefined) => T) | null,
): Promise<void> => {
  const entries = await readList(directory, list);
  const next = create
    ? [
        ...entries.filter(entry => !samePlayer(entry, player)),
        create(entries.find(entry => samePlayer(entry, player))),
      ]
    : entries.filter(entry => !samePlayer(entry, player) && !sameName(entry.name, player.name));
  await writeList(directory, list, next);
};

const permanentBan = (reason: string): BanDetails => ({
  created: formatDate(Date.now()),
  source: 'Server',
  expires: 'forever',
  reason,
});

export const setOpInFile = (
  target: ListTarget,
  player: PlayerIdentity,
  level: number | null,
): Promise<void> =>
  replacePlayer(
    target,
    filesFor(target.version).ops,
    player,
    level === null
      ? null
      : existing => ({ bypassesPlayerLimit: false, ...existing, ...player, level }),
  );

export const setWhitelistInFile = (
  target: ListTarget,
  player: PlayerIdentity,
  listed: boolean,
): Promise<void> =>
  replacePlayer(
    target,
    filesFor(target.version).whitelist,
    player,
    listed ? () => ({ ...player }) : null,
  );

export const setBanInFile = (
  target: ListTarget,
  player: PlayerIdentity,
  reason: string | null,
): Promise<void> =>
  replacePlayer(
    target,
    filesFor(target.version).bans,
    player,
    reason === null ? null : () => ({ ...player, ...permanentBan(reason) }),
  );

export const setIpBanInFile = async (
  { directory, version }: ListTarget,
  ip: string,
  reason: string | null,
): Promise<void> => {
  const list = filesFor(version).ipBans;
  const rest = (await readList(directory, list)).filter(entry => entry.ip !== ip);
  await writeList(
    directory,
    list,
    reason === null ? rest : [...rest, { ip, ...permanentBan(reason) }],
  );
};

export const offlineUuid = (name: string): string => {
  const hash = createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash.writeUInt8((hash.readUInt8(6) & 0x0f) | 0x30, 6);
  hash.writeUInt8((hash.readUInt8(8) & 0x3f) | 0x80, 8);
  return withDashes(hash.toString('hex'));
};

const withDashes = (hex: string): string =>
  hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

const profileSchema = z.object({ id: z.string().regex(/^[0-9a-f]{32}$/i), name: z.string() });

const PROFILE_SOURCES = [
  'https://api.minecraftservices.com/minecraft/profile/lookup/name/',
  'https://api.mojang.com/users/profiles/minecraft/',
];

export const isPlayerName = (name: string): boolean => /^[A-Za-z0-9_]{1,16}$/.test(name);

export const lookupPlayer = async (name: string): Promise<PlayerIdentity> => {
  let failure: unknown;
  for (const source of PROFILE_SOURCES) {
    try {
      const profile = await fetchJson(source + encodeURIComponent(name), value =>
        profileSchema.parse(value),
      );
      return { uuid: withDashes(profile.id), name: profile.name };
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === 'http-status' &&
        [204, 404].includes(Number(error.params.status))
      ) {
        throw new AppError('player-not-found', { name });
      }
      failure = error;
    }
  }
  throw new AppError('player-lookup-failed', { name }, { cause: failure });
};
