import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { IpBan, PlayerRecord } from '@shared/types';
import { isMissing } from '../files';
import {
  identifiesByName,
  isPlayerName,
  offlineUuid,
  readPlayerLists,
  sameName,
  type PlayerIdentity,
} from '../playerLists';
import type { ManagedServer } from './ManagedServer';

const DATA_FOLDERS = [join('players', 'data'), 'playerdata'];
const NAMED_DATA_FOLDER = 'players';
const NAMED_DATA_FILE = /^(\w{1,16})\.dat$/;
const LOGGED_UUID = /^UUID of player (\S+) is ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

const belongsTo = (player: PlayerIdentity, onlineMode: boolean): boolean =>
  onlineMode
    ? player.uuid !== '' && player.uuid[14] !== '3'
    : player.uuid.toLowerCase() === offlineUuid(player.name);

export const findPlayer = <T extends PlayerIdentity>(
  players: T[],
  name: string,
  onlineMode: boolean,
): { player: T; certain: boolean } | undefined => {
  const named = players.filter(player => sameName(player.name, name));
  const certain = named.find(
    player => belongsTo(player, onlineMode) && (onlineMode || player.name === name),
  );
  const player = certain ?? named[0];
  return player && { player, certain: certain !== undefined };
};

const readNamedData = async (worldDirectory: string): Promise<string[]> => {
  const names = await readdir(join(worldDirectory, NAMED_DATA_FOLDER)).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  return names.flatMap(name => NAMED_DATA_FILE.exec(name)?.[1] ?? []);
};

const readLastSeen = async (
  worldDirectory: string,
  { uuid, name }: PlayerIdentity,
): Promise<number | undefined> => {
  const candidates = [
    ...(uuid ? DATA_FOLDERS.map(folder => join(folder, `${uuid}.dat`)) : []),
    ...(isPlayerName(name) ? [join(NAMED_DATA_FOLDER, `${name}.dat`)] : []),
  ];
  for (const path of candidates) {
    const info = await stat(join(worldDirectory, path)).catch(() => null);
    if (info?.isFile()) return info.mtimeMs;
  }
  return undefined;
};

export const readOnline = async (server: ManagedServer): Promise<PlayerIdentity[]> => {
  if (server.players.size === 0) return [];
  const logged = new Map<string, string>();
  for (const { text } of await server.history()) {
    const [, name, uuid] = LOGGED_UUID.exec(text) ?? [];
    if (name && uuid) logged.set(name, uuid);
  }
  const { onlineMode, version } = server.facts;
  return [...server.players.values()].map(({ name, uuid }) => ({
    name,
    uuid:
      uuid ??
      logged.get(name) ??
      (onlineMode || identifiesByName(version) ? '' : offlineUuid(name)),
  }));
};

export const readPlayerRecords = async (
  server: ManagedServer,
): Promise<{ players: PlayerRecord[]; ipBans: IpBan[] }> => {
  const { directory, worldDirectory, facts } = server;
  const [lists, named, online] = await Promise.all([
    readPlayerLists(directory, facts.version),
    readNamedData(worldDirectory),
    readOnline(server),
  ]);
  const players: Omit<PlayerRecord, 'lastSeen'>[] = lists.players.map(player => ({
    ...player,
    online: false,
  }));
  const add = (identity: PlayerIdentity): Omit<PlayerRecord, 'lastSeen'> => {
    const record = { ...identity, whitelisted: false, online: false };
    players.push(record);
    return record;
  };
  for (const identity of online) {
    const record = identity.uuid
      ? (players.find(({ uuid }) => uuid.toLowerCase() === identity.uuid.toLowerCase()) ??
        players.find(({ uuid, name }) => uuid === '' && sameName(name, identity.name)))
      : findPlayer(players, identity.name, facts.onlineMode)?.player;
    (record ?? add(identity)).online = true;
  }
  for (const name of named)
    if (!players.some(player => sameName(player.name, name))) add({ uuid: '', name });
  return {
    players: await Promise.all(
      players.map(async player => {
        const lastSeen = await readLastSeen(worldDirectory, player);
        return { ...player, ...(lastSeen ? { lastSeen } : {}) };
      }),
    ),
    ipBans: lists.ipBans,
  };
};
