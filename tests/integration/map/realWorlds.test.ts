import { existsSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asBytes, asCompound, asList, asNumber, asString, parseNbt } from '@lib/nbt';
import { findDimensions, isWorldDirectory, readLevel } from '@lib/world/level';
import { readPlayerPositions } from '@lib/world/players';
import { chunkEntry, listRegions, RegionFile, unpackChunk } from '@lib/world/region';
import { MapEngine } from '../../../src/map/engine';
import { blocks, chunkLevel, extractSurface, MISSING } from '../../../src/map/surface';
import { temporaryDirectory } from '../../unit/map/support';

const SERVERS = resolve(import.meta.dirname, '../../../servers');

const findWorlds = async (): Promise<string[]> => {
  if (!existsSync(SERVERS)) return [];
  const folders = readdirSync(SERVERS).flatMap(server =>
    readdirSync(join(SERVERS, server), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => join(SERVERS, server, entry.name)),
  );
  const usable = await Promise.all(folders.map(isWorldDirectory));
  return folders.filter((_, index) => usable[index]);
};

const worlds = await findWorlds();
const CHUNKS_PER_WORLD = 200;
const HEIGHTMAP_LONGS = 37;

const recordedHeights = (level: ReturnType<typeof chunkLevel>): number[] | undefined => {
  const map = asBytes(asCompound(level.Heightmaps)?.WORLD_SURFACE);
  if (map?.length !== HEIGHTMAP_LONGS * 8) return undefined;
  const bottom = (asNumber(level.yPos) ?? 0) * 16;
  return Array.from({ length: 256 }, (_, column) => {
    const long = map.readBigUInt64BE(Math.floor(column / 7) * 8);
    return Number((long >> BigInt((column % 7) * 9)) & 511n) + bottom - 1;
  });
};

const hasInvisibleBlock = (level: ReturnType<typeof chunkLevel>, height: number): boolean => {
  const sections = asList(level.sections) ?? asList(level.Sections) ?? [];
  const section = sections.map(asCompound).find(entry => entry?.Y === height >> 4);
  const palette = asList(asCompound(section?.block_states)?.palette ?? section?.Palette) ?? [];
  return palette.some(entry =>
    /:(barrier|light|structure_void)$/.test(asString(asCompound(entry)?.Name) ?? ''),
  );
};

describe.skipIf(worlds.length === 0)('worlds on this computer', () => {
  let output: string;
  beforeAll(async () => {
    output = await temporaryDirectory();
  });
  afterAll(() => rm(output, { recursive: true, force: true }));

  it.each(worlds)('agrees with the heights recorded by the game in %s', async world => {
    const [overworld] = await findDimensions(world);
    const directory = join(overworld!.directory, 'region');
    let compared = 0;
    for (const region of await listRegions(directory)) {
      if (compared >= CHUNKS_PER_WORLD) break;
      const file = RegionFile.open(directory, region)!;
      const header = file.snapshot()?.header;
      for (let index = 0; header && index < 1024 && compared < CHUNKS_PER_WORLD; index += 7) {
        const x = region.x * 32 + (index % 32);
        const z = region.z * 32 + Math.floor(index / 32);
        const { location } = chunkEntry(header, x, z);
        if (location === 0) continue;
        const root = parseNbt(await unpackChunk(file.read(x, z, location)));
        const level = chunkLevel(root);
        const heights = recordedHeights(level);
        if (!heights || !asString(level.Status ?? level.status)?.endsWith('full')) continue;
        const surface = extractSurface(root, 'open-sky');
        if (!surface) continue;
        compared++;
        heights.forEach((height, column) => {
          const seen = surface.height[column]!;
          if (height < (asNumber(level.yPos) ?? 0) * 16) expect(seen).toBe(MISSING);
          else expect(seen).toBeLessThanOrEqual(height);
          if (seen !== MISSING && seen < height && !surface.overlay[column])
            expect(hasInvisibleBlock(level, height), `${x},${z} column ${column}`).toBe(true);
        });
      }
      file.close();
    }
    expect(compared).toBeGreaterThan(0);
  });

  it('are drawn without unknown vanilla blocks', async () => {
    const engine = new MapEngine(join(output, 'cache'));
    for (const [index, worldDir] of worlds.entries()) {
      const file = join(output, `${index}.png`);
      const level = await readLevel(worldDir);
      expect(level.dataVersion).toBeGreaterThan(0);
      const cover = engine.run({ kind: 'cover', worldDir, file, width: 640, height: 280 });
      const accent = await cover.then(
        result => result.accent,
        (error: { code: string }) => error.code,
      );
      expect(accent).toMatch(/^#[0-9a-f]{6}$|^map-no-terrain$/);
    }
    const guessed = blocks.looks.filter(look => look.guessed).map(look => look.name);
    expect(guessed.filter(name => name.startsWith('minecraft:'))).toEqual([]);
  });

  it('list where players left the game', async () => {
    const positions = (await Promise.all(worlds.map(readPlayerPositions))).flat();
    for (const player of positions) {
      expect(player.uuid).toMatch(/^[0-9a-f-]{36}$/);
      expect([player.x, player.y, player.z].every(Number.isFinite)).toBe(true);
    }
  });
});
