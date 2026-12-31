import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findDimensions, isWorldDirectory, parseLevel, readLevel } from '@lib/world/level';
import { encodeNbt, tag, temporaryDirectory, writeLevel } from '../map/support';

let root: string;
beforeEach(async () => {
  root = await temporaryDirectory();
});
afterEach(() => rm(root, { recursive: true, force: true }));

const addRegion = async (...parts: string[]): Promise<void> => {
  const directory = join(root, ...parts, 'region');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'r.0.0.mca'), '');
};

describe('parseLevel', () => {
  const parse = (data: Parameters<typeof tag.compound>[0]) =>
    parseLevel(gzipSync(encodeNbt({ Data: tag.compound(data) })));

  it('reads the fields used up to 1.21.8', () => {
    expect(
      parse({
        DataVersion: tag.int(2730),
        Version: tag.compound({ Name: tag.string('1.17.1') }),
        LevelName: tag.string('§e迷宮之城'),
        SpawnX: tag.int(481),
        SpawnY: tag.int(63),
        SpawnZ: tag.int(-473),
        LastPlayed: tag.long(1_757_326_878_811),
        GameType: tag.int(2),
        Difficulty: tag.byte(3),
        hardcore: tag.byte(1),
        allowCommands: tag.byte(0),
      }),
    ).toEqual({
      dataVersion: 2730,
      versionName: '1.17.1',
      levelName: '§e迷宮之城',
      spawn: { x: 481, z: -473 },
      lastPlayed: 1_757_326_878_811,
      gameType: 2,
      difficulty: 3,
      hardcore: true,
      allowCommands: false,
    });
  });

  it('reads the fields used since 26.x', () => {
    const level = parse({
      spawn: tag.compound({ pos: tag.ints([192, 64, -16]) }),
      difficulty_settings: tag.compound({
        difficulty: tag.string('easy'),
        hardcore: tag.byte(1),
        locked: tag.byte(0),
      }),
    });
    expect(level).toEqual({ spawn: { x: 192, z: -16 }, difficulty: 1, hardcore: true });
  });

  it('leaves out what the world does not record', () => {
    expect(parse({})).toStrictEqual({ spawn: { x: 0, z: 0 } });
  });
});

describe('readLevel', () => {
  it('falls back to level.dat_old when level.dat is damaged', async () => {
    await writeLevel(root, { LevelName: tag.string('old') }, 'level.dat_old');
    await writeFile(join(root, 'level.dat'), Buffer.alloc(100));
    expect((await readLevel(root)).levelName).toBe('old');
  });

  it('reports a world whose level files are both unusable', async () => {
    await writeFile(join(root, 'level.dat'), 'garbage');
    await expect(readLevel(root)).rejects.toMatchObject({ code: 'level-unreadable' });
  });
});

describe('isWorldDirectory', () => {
  it('needs a level file', async () => {
    expect(await isWorldDirectory(root)).toBe(false);
    await mkdir(join(root, 'level.dat'));
    expect(await isWorldDirectory(root)).toBe(false);
    await writeFile(join(root, 'level.dat_old'), '');
    expect(await isWorldDirectory(root)).toBe(true);
    expect(await isWorldDirectory(join(root, 'missing'))).toBe(false);
  });
});

describe('findDimensions', () => {
  const world = (): string => join(root, 'world');

  it('finds the classic layout', async () => {
    await addRegion('world');
    await addRegion('world', 'DIM-1');
    await addRegion('world', 'DIM1');
    expect(await findDimensions(world())).toEqual([
      { dimension: 'overworld', directory: world() },
      { dimension: 'nether', directory: join(world(), 'DIM-1') },
      { dimension: 'end', directory: join(world(), 'DIM1') },
    ]);
  });

  it('finds the 26.x layout and ignores dimensions without terrain', async () => {
    const minecraft = join(world(), 'dimensions', 'minecraft');
    await addRegion('world', 'dimensions', 'minecraft', 'overworld');
    await mkdir(join(minecraft, 'the_nether', 'data'), { recursive: true });
    expect(await findDimensions(world())).toEqual([
      { dimension: 'overworld', directory: join(minecraft, 'overworld') },
    ]);
  });

  it('finds the sibling folders of older Paper and Spigot servers', async () => {
    await addRegion('world');
    await mkdir(join(world(), 'DIM-1', 'region'), { recursive: true });
    await addRegion('world_nether', 'DIM-1');
    await addRegion('world_the_end', 'DIM1');
    expect(await findDimensions(world())).toEqual([
      { dimension: 'overworld', directory: world() },
      { dimension: 'nether', directory: join(root, 'world_nether', 'DIM-1') },
      { dimension: 'end', directory: join(root, 'world_the_end', 'DIM1') },
    ]);
  });
});
