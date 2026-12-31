import { join } from 'node:path';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import type { IpBan, PlayerRecord } from '@shared/types';
import { readTextIfExists, writeFileAtomic } from './files';
import { fetchJson } from './http';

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
  reason: z.string().nullish(),
});
const ipBanSchema = z.looseObject({
  ip: z.string(),
  expires: z.string().optional(),
  reason: z.string().nullish(),
});
const cacheSchema = z.looseObject({ uuid: z.string(), name: z.string() });

type Op = z.infer<typeof opSchema>;
type Listed = z.infer<typeof listedSchema>;
type Ban = z.infer<typeof banSchema>;
type IpBanEntry = z.infer<typeof ipBanSchema>;

const FILES = {
  ops: ['ops.json', opSchema],
  whitelist: ['whitelist.json', listedSchema],
  bans: ['banned-players.json', banSchema],
  ipBans: ['banned-ips.json', ipBanSchema],
  cache: ['usercache.json', cacheSchema],
} as const;

const readList = async <T>(serverDir: string, file: string, schema: z.ZodType<T>): Promise<T[]> => {
  const text = await readTextIfExists(join(serverDir, file));
  if (text === null || text.trim() === '') return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new AppError('list-corrupt', { file }, { cause: error });
  }
  const parsed = z.array(schema).safeParse(value);
  if (!parsed.success) throw new AppError('list-corrupt', { file }, { cause: parsed.error });
  return parsed.data;
};

const writeList = (serverDir: string, file: string, entries: unknown[]): Promise<void> =>
  writeFileAtomic(join(serverDir, file), JSON.stringify(entries, null, 2));

const parseDate = (text: string | undefined): number | undefined => {
  const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d{2})(\d{2})$/.exec(text ?? '');
  const at = match ? Date.parse(`${match[1]}T${match[2]}${match[3]}:${match[4]}`) : Number.NaN;
  return Number.isNaN(at) ? undefined : at;
};

const formatDate = (at: number): string =>
  `${new Date(at).toISOString().slice(0, 19).replace('T', ' ')} +0000`;

export interface PlayerLists {
  players: Omit<PlayerRecord, 'online' | 'lastSeen'>[];
  ipBans: IpBan[];
}

export const readPlayerLists = async (serverDir: string): Promise<PlayerLists> => {
  const [ops, whitelist, bans, ipBans, cache] = await Promise.all([
    readList(serverDir, ...FILES.ops),
    readList(serverDir, ...FILES.whitelist),
    readList(serverDir, ...FILES.bans),
    readList(serverDir, ...FILES.ipBans),
    readList(serverDir, ...FILES.cache).catch(() => []),
  ]);
  const known = new Map<string, string>();
  for (const { uuid, name } of [...cache, ...whitelist, ...ops, ...bans]) {
    if (uuid && !known.has(uuid)) known.set(uuid, name);
  }
  const players = [...known].map(([uuid, name]) => {
    const op = ops.find(entry => entry.uuid === uuid);
    const ban = bans.find(entry => entry.uuid === uuid);
    const expires = parseDate(ban?.expires);
    const created = parseDate(ban?.created);
    return {
      uuid,
      name,
      whitelisted: whitelist.some(entry => entry.uuid === uuid),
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
    ipBans: ipBans.map(entry => {
      const expires = parseDate(entry.expires);
      return { ip: entry.ip, reason: entry.reason ?? '', ...(expires ? { expires } : {}) };
    }),
  };
};

export interface PlayerIdentity {
  uuid: string;
  name: string;
}

const withoutPlayer = <T extends { uuid: string }>(entries: T[], player: PlayerIdentity): T[] =>
  entries.filter(entry => entry.uuid !== player.uuid);

export const setOpInFile = async (
  serverDir: string,
  player: PlayerIdentity,
  level: number | null,
): Promise<void> => {
  const ops: Op[] = await readList(serverDir, ...FILES.ops);
  const existing = ops.find(entry => entry.uuid === player.uuid);
  const rest = withoutPlayer(ops, player);
  const next =
    level === null
      ? rest
      : [...rest, { bypassesPlayerLimit: false, ...existing, ...player, level }];
  await writeList(serverDir, FILES.ops[0], next);
};

export const setWhitelistInFile = async (
  serverDir: string,
  player: PlayerIdentity,
  listed: boolean,
): Promise<void> => {
  const entries: Listed[] = withoutPlayer(await readList(serverDir, ...FILES.whitelist), player);
  await writeList(serverDir, FILES.whitelist[0], listed ? [...entries, { ...player }] : entries);
};

export const setBanInFile = async (
  serverDir: string,
  player: PlayerIdentity,
  reason: string | null,
): Promise<void> => {
  const entries: Ban[] = withoutPlayer(await readList(serverDir, ...FILES.bans), player);
  const ban = {
    ...player,
    created: formatDate(Date.now()),
    source: 'Server',
    expires: 'forever',
    reason: reason ?? '',
  };
  await writeList(serverDir, FILES.bans[0], reason === null ? entries : [...entries, ban]);
};

export const setIpBanInFile = async (
  serverDir: string,
  ip: string,
  reason: string | null,
): Promise<void> => {
  const entries: IpBanEntry[] = (await readList(serverDir, ...FILES.ipBans)).filter(
    entry => entry.ip !== ip,
  );
  const ban = {
    ip,
    created: formatDate(Date.now()),
    source: 'Server',
    expires: 'forever',
    reason: reason ?? '',
  };
  await writeList(serverDir, FILES.ipBans[0], reason === null ? entries : [...entries, ban]);
};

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
      return {
        uuid: profile.id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'),
        name: profile.name,
      };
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
