import type { Dimension, MapPlayer } from '@shared/types';
import { readPlayerLists } from '../playerLists';
import { atLeast } from '../version';
import { readPlayerPositions } from '../world/players';
import type { ManagedServer } from './ManagedServer';
import { findPlayer, readOnline } from './playerRecords';

const DIMENSIONS: Record<string, Dimension> = {
  'minecraft:overworld': 'overworld',
  'minecraft:the_nether': 'nether',
  'minecraft:the_end': 'end',
};

const escapePattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const readData = async (
  server: ManagedServer,
  name: string,
  path: string,
): Promise<string | undefined> => {
  const pattern = new RegExp(`^${escapePattern(name)} has the following entity data: (.+)$`);
  const [line] = await server.query(`data get entity ${name} ${path}`, [pattern], 1_500);
  return line ? pattern.exec(line)?.[1] : undefined;
};

const locate = async (
  server: ManagedServer,
  name: string,
): Promise<Omit<MapPlayer, 'uuid'> | null> => {
  const position = await readData(server, name, 'Pos');
  const dimension = await readData(server, name, 'Dimension');
  const [x, , z] = (position?.match(/-?\d+(?:\.\d+)?(?:E-?\d+)?/g) ?? []).map(Number);
  if (x === undefined || z === undefined) return null;
  return {
    name,
    x,
    z,
    dimension: DIMENSIONS[dimension?.replace(/"/g, '') ?? ''] ?? 'overworld',
    live: true,
  };
};

export const locatePlayers = async (server: ManagedServer): Promise<MapPlayer[]> => {
  const live: Omit<MapPlayer, 'uuid'>[] = [];
  if (server.state === 'running' && atLeast(server.facts.version || '0.0', '1.16')) {
    for (const name of server.players.keys()) {
      const found = await locate(server, name);
      if (found) live.push(found);
    }
  }
  const [online, lists, saved] = await Promise.all([
    readOnline(server),
    readPlayerLists(server.directory).catch(() => null),
    readPlayerPositions(server.worldDirectory),
  ]);
  const names = new Map(lists?.players.map(player => [player.uuid.toLowerCase(), player.name]));
  const known = new Set(live.map(player => player.name));
  const offline = saved.flatMap(({ uuid, x, z, dimension }) => {
    const name = names.get(uuid.toLowerCase());
    return name && !known.has(name) ? [{ uuid, name, x, z, dimension, live: false }] : [];
  });
  const uuidOf = (name: string): string => {
    const logged = online.find(player => player.name === name)?.uuid;
    if (logged) return logged;
    const listed = findPlayer(lists?.players ?? [], name, server.facts.onlineMode);
    return listed?.certain ? listed.player.uuid : '';
  };
  return [...live.map(player => ({ ...player, uuid: uuidOf(player.name) })), ...offline];
};
