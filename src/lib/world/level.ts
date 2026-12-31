import { open, readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { AppError } from '@shared/errors';
import type { Dimension } from '@shared/types';
import {
  asBytes,
  asCompound,
  asNumber,
  asString,
  parseCompressedNbt,
  type NbtCompound,
  type NbtValue,
} from '../nbt';
import { isDirectory, isMissing } from '../files';
import { DIMENSION_FOLDERS, LEVEL_FILES, OVERWORLD_FOLDERS } from '../layout';
import { listRegions } from './region';

export interface LevelInfo {
  dataVersion?: number;
  versionName?: string;
  levelName?: string;
  spawn: { x: number; z: number };
  lastPlayed?: number;
  gameType?: number;
  difficulty?: number;
  hardcore?: boolean;
  allowCommands?: boolean;
}

export interface WorldDimension {
  dimension: Dimension;
  directory: string;
}

const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];

const DIMENSIONS: {
  dimension: Dimension;
  modern: string;
  legacy: string;
  suffix: string;
}[] = [
  { dimension: 'overworld', modern: 'overworld', legacy: '', suffix: '' },
  { dimension: 'nether', modern: 'the_nether', legacy: 'DIM-1', suffix: '_nether' },
  { dimension: 'end', modern: 'the_end', legacy: 'DIM1', suffix: '_the_end' },
];

const readSpawn = (data: NbtCompound): LevelInfo['spawn'] => {
  const position = asBytes(asCompound(data.spawn)?.pos);
  if (position && position.length >= 12)
    return { x: position.readInt32BE(0), z: position.readInt32BE(8) };
  return { x: asNumber(data.SpawnX) ?? 0, z: asNumber(data.SpawnZ) ?? 0 };
};

const asFlag = (value: NbtValue | undefined): boolean | undefined =>
  typeof value === 'number' ? value !== 0 : undefined;

const readDifficulty = (value: NbtValue | undefined): number | undefined => {
  if (typeof value === 'number') return value;
  const index = DIFFICULTIES.indexOf(asString(value) ?? '');
  return index < 0 ? undefined : index;
};

const omitMissing = <T extends object>(values: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  ) as Partial<T>;

export const parseLevel = (bytes: Buffer): LevelInfo => {
  const data = asCompound(parseCompressedNbt(bytes).Data);
  if (!data) throw new Error('level data is missing');
  const settings = asCompound(data.difficulty_settings);
  return {
    spawn: readSpawn(data),
    ...omitMissing({
      dataVersion: asNumber(data.DataVersion),
      versionName: asString(asCompound(data.Version)?.Name),
      levelName: asString(data.LevelName),
      lastPlayed: asNumber(data.LastPlayed),
      gameType: asNumber(data.GameType),
      difficulty: readDifficulty(settings ? settings.difficulty : data.Difficulty),
      hardcore: asFlag(settings ? settings.hardcore : data.hardcore),
      allowCommands: asFlag(data.allowCommands),
    }),
  };
};

export const readLevel = async (worldDir: string): Promise<LevelInfo> => {
  let failure: unknown;
  for (const file of LEVEL_FILES) {
    try {
      return parseLevel(await readFile(join(worldDir, file)));
    } catch (error) {
      failure ??= error;
    }
  }
  throw new AppError('level-unreadable', { world: basename(worldDir) }, { cause: failure });
};

const isFile = (path: string): Promise<boolean> =>
  stat(path).then(
    info => info.isFile(),
    (error: unknown) => !isMissing(error),
  );

export const isWorldDirectory = async (directory: string): Promise<boolean> =>
  (await Promise.all(LEVEL_FILES.map(file => isFile(join(directory, file))))).includes(true);

const isFilled = (directory: string): Promise<boolean> =>
  readdir(directory).then(
    names => names.length > 0,
    () => false,
  );

export const isStandaloneWorld = async (directory: string): Promise<boolean> => {
  const holds = async (
    folders: string[],
    check: (path: string) => Promise<boolean>,
  ): Promise<boolean> =>
    (await Promise.all(folders.map(inner => check(join(directory, inner))))).includes(true);
  return (
    (await holds(OVERWORLD_FOLDERS, isFilled)) || !(await holds(DIMENSION_FOLDERS, isDirectory))
  );
};

export const isWorldLocked = async (directory: string): Promise<boolean> => {
  try {
    const file = await open(join(directory, 'session.lock'), 'r');
    try {
      await file.read(Buffer.alloc(1), 0, 1, 0);
    } finally {
      await file.close();
    }
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EBUSY';
  }
};

const candidateDirectories = (
  worldDir: string,
  { modern, legacy, suffix }: (typeof DIMENSIONS)[number],
): string[] => {
  return [
    join(worldDir, 'dimensions', 'minecraft', modern),
    join(worldDir, legacy),
    ...(suffix === '' ? [] : [join(dirname(worldDir), basename(worldDir) + suffix, legacy)]),
  ];
};

export const findDimensions = async (worldDir: string): Promise<WorldDimension[]> => {
  const found = await Promise.all(
    DIMENSIONS.map(async folder => {
      for (const directory of candidateDirectories(worldDir, folder)) {
        if ((await listRegions(join(directory, 'region'))).length > 0)
          return { dimension: folder.dimension, directory };
      }
      return undefined;
    }),
  );
  return found.filter(entry => entry !== undefined);
};
