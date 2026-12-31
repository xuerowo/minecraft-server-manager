import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TileAddress } from '../../../src/map/protocol';
import { MapEngine } from '../../../src/map/engine';
import { decodePng } from '../../../src/map/png';
import { paintArea } from '../../../src/map/shade';
import { SurfaceCache, Terrain } from '../../../src/map/terrain';
import {
  hillChunk,
  modernChunk,
  modernSection,
  temporaryDirectory,
  writeRegion,
  type ChunkRecord,
} from './support';

let root: string;
let world: string;
let engine: MapEngine;
let regionA: Map<string, ChunkRecord>;
let regionB: Map<string, ChunkRecord>;

const EDGE = [27, 28, 29, 30, 31];

const save = async (): Promise<void> => {
  await writeRegion(join(world, 'region'), -1, 0, regionA);
  await writeRegion(join(world, 'region'), 0, 0, regionB);
};

const chunks = (columns: number[]): Map<string, ChunkRecord> =>
  new Map(
    columns.flatMap(x =>
      Array.from({ length: 5 }, (_, z) => [`${x},${z}`, { data: hillChunk(x, z) }] as const),
    ),
  );

const flat = (block: string) => (x: number, z: number) => ({
  data: modernChunk(x, z, [modernSection(4, (_x, y) => (y < 70 ? block : 'air'))]),
  timestamp: 2,
});

const tile = (zoom: number, x: number, z: number, settled = false) =>
  engine.run({ kind: 'tile', worldDir: world, dimension: 'overworld', zoom, x, z, settled });
const render = async ({ zoom, x, z }: TileAddress | { zoom: number; x: number; z: number }) =>
  (await tile(zoom, x, z)).file!;
const pixels = async (file: string) => decodePng(await readFile(file));
const modified = async (file: string) => (await stat(file, { bigint: true })).mtimeNs;

beforeEach(async () => {
  root = await temporaryDirectory();
  world = join(root, 'world');
  engine = new MapEngine(join(root, 'cache'));
  regionA = chunks(EDGE.map(x => x - 32));
  regionB = chunks([0, 1, 2, 3, 4]);
  await save();
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('region tiles', () => {
  it('join without a seam', async () => {
    const terrain = new Terrain(join(world, 'region'), 'open-sky', new SurfaceCache(1000));
    const whole = await paintArea(terrain, { x: -512, z: 0, width: 1024, height: 512 });
    terrain.close();
    const [left, right] = await Promise.all(
      [-1, 0].map(async x => pixels(await render({ zoom: 0, x, z: 0 }))),
    );
    for (let row = 0; row < 512; row++) {
      const start = row * 1024 * 3;
      const middle = start + 512 * 3;
      expect(whole.rgb.subarray(start, middle)).toEqual(
        left!.rgb.subarray(row * 1536, row * 1536 + 1536),
      );
      expect(whole.rgb.subarray(middle, start + 1024 * 3)).toEqual(
        right!.rgb.subarray(row * 1536, row * 1536 + 1536),
      );
    }
  });

  it('are reused until the terrain that shows in them changes', async () => {
    const [a, b] = [await render({ zoom: 0, x: -1, z: 0 }), await render({ zoom: 0, x: 0, z: 0 })];
    const [timeA, timeB] = [await modified(a), await modified(b)];
    await render({ zoom: 0, x: -1, z: 0 });
    expect(await modified(a)).toBe(timeA);

    regionB.set('4,4', flat('gold_block')(4, 4));
    await writeRegion(join(world, 'region'), 0, 0, regionB);
    await Promise.all([render({ zoom: 0, x: -1, z: 0 }), render({ zoom: 0, x: 0, z: 0 })]);
    expect(await modified(a)).toBe(timeA);
    expect(await modified(b)).not.toBe(timeB);

    regionB.set('0,0', flat('gold_block')(0, 0));
    await writeRegion(join(world, 'region'), 0, 0, regionB);
    await render({ zoom: 0, x: -1, z: 0 });
    expect(await modified(a)).not.toBe(timeA);
  });

  it('keep the old picture where a chunk cannot be read', async () => {
    const before = await pixels(await render({ zoom: 0, x: 0, z: 0 }));
    regionB.set('1,1', { data: Buffer.from('half written'), compression: 3, timestamp: 9 });
    regionB.set('3,3', flat('gold_block')(3, 3));
    await writeRegion(join(world, 'region'), 0, 0, regionB);

    engine = new MapEngine(join(root, 'cache'));
    const after = await pixels(await render({ zoom: 0, x: 0, z: 0 }));
    const chunk = (picture: typeof before, x: number, z: number) =>
      Array.from({ length: 16 }, (_, row) => {
        const start = ((z * 16 + row) * 512 + x * 16) * 3;
        return Array.from(picture.rgb.subarray(start, start + 48));
      });
    expect(chunk(after, 1, 1)).toEqual(chunk(before, 1, 1));
    expect(chunk(after, 3, 3)).not.toEqual(chunk(before, 3, 3));
  });

  it('do not exist where nothing was generated', async () => {
    expect(await tile(0, 7, 7)).toEqual({ file: null, stale: [] });
    expect(await tile(-3, 7, 7)).toEqual({ file: null, stale: [] });
  });

  it('disappear together with the region they show', async () => {
    const file = await render({ zoom: 0, x: 0, z: 0 });
    await rm(join(world, 'region', 'r.0.0.mca'));
    expect((await tile(0, 0, 0)).file).toBeNull();
    await expect(stat(file)).rejects.toThrow();
  });
});

describe('zoomed-out tiles', () => {
  it('ask for missing regions first, then shrink them', async () => {
    const pending = await tile(-1, 0, 0);
    expect(pending).toEqual({
      file: null,
      stale: [{ dimension: 'overworld', zoom: 0, x: 0, z: 0 }],
    });
    const source = await pixels(await render(pending.stale[0]!));
    const { file } = await tile(-1, 0, 0);
    const small = await pixels(file!);
    for (const [x, z] of [
      [3, 5],
      [39, 39],
      [20, 31],
    ] as const) {
      for (let channel = 0; channel < 3; channel++) {
        const at = (column: number, row: number) =>
          source.rgb[((z * 2 + row) * 512 + x * 2 + column) * 3 + channel]!;
        const average = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
        expect(
          Math.abs(small.rgb[(z * 512 + x) * 3 + channel]! - average),
          `${x},${z}`,
        ).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('notice a change deep below them', async () => {
    const settle = async () => {
      for (const region of (await tile(-4, 0, 0)).stale) await render(region);
      return (await tile(-4, 0, 0)).file!;
    };
    const file = await settle();
    const time = await modified(file);
    expect(await settle()).toBe(file);
    expect(await modified(file)).toBe(time);

    regionB.set('4,4', flat('gold_block')(4, 4));
    await writeRegion(join(world, 'region'), 0, 0, regionB);
    await settle();
    expect(await modified(file)).not.toBe(time);
  });
});
