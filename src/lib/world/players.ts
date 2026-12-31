import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Dimension } from '@shared/types';
import { isMissing } from '../files';
import { asList, asNumber, parseCompressedNbt, type NbtValue } from '../nbt';

export interface PlayerPosition {
  uuid: string;
  x: number;
  y: number;
  z: number;
  dimension: Dimension;
}

const PLAYER_FOLDERS = [join('players', 'data'), 'playerdata'];
const PLAYER_FILE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.dat$/i;
const DIMENSIONS = new Map<NbtValue | undefined, Dimension>([
  [undefined, 'overworld'],
  [0, 'overworld'],
  [-1, 'nether'],
  [1, 'end'],
  ['minecraft:overworld', 'overworld'],
  ['minecraft:the_nether', 'nether'],
  ['minecraft:the_end', 'end'],
]);

const parsePosition = (uuid: string, bytes: Buffer): PlayerPosition | undefined => {
  const data = parseCompressedNbt(bytes);
  const [x, y, z] = (asList(data.Pos) ?? []).map(asNumber);
  const dimension = DIMENSIONS.get(data.Dimension);
  if (x === undefined || y === undefined || z === undefined || !dimension) return undefined;
  return { uuid, x, y, z, dimension };
};

const readPlayer = async (directory: string, uuid: string): Promise<PlayerPosition | undefined> => {
  for (const extension of ['dat', 'dat_old']) {
    const position = await readFile(join(directory, `${uuid}.${extension}`))
      .then(bytes => parsePosition(uuid, bytes))
      .catch(() => undefined);
    if (position) return position;
  }
  return undefined;
};

const listPlayers = async (directory: string): Promise<string[]> => {
  const names = await readdir(directory).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  return names.flatMap(name => PLAYER_FILE.exec(name)?.[1] ?? []);
};

export const readPlayerPositions = async (worldDir: string): Promise<PlayerPosition[]> => {
  const known = new Map<string, PlayerPosition>();
  for (const folder of PLAYER_FOLDERS) {
    const directory = join(worldDir, folder);
    const players = (await listPlayers(directory)).filter(uuid => !known.has(uuid));
    const positions = await Promise.all(players.map(uuid => readPlayer(directory, uuid)));
    for (const position of positions) if (position) known.set(position.uuid, position);
  }
  return [...known.values()];
};
