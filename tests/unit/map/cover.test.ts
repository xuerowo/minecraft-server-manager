import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MapEngine } from '../../../src/map/engine';
import { decodePng } from '../../../src/map/png';
import type { Framing } from '../../../src/map/shade';
import { hillChunk, tag, temporaryDirectory, writeLevel, writeRegion } from './support';

let root: string;
let world: string;
let engine: MapEngine;

beforeEach(async () => {
  root = await temporaryDirectory();
  world = join(root, 'world');
  engine = new MapEngine(join(root, 'cache'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const createWorld = async (chunksAcross: number, chunksDown: number): Promise<void> => {
  await writeLevel(world, { SpawnX: tag.int(40), SpawnZ: tag.int(40) });
  const chunks = new Map(
    Array.from({ length: chunksAcross * chunksDown }, (_, index) => {
      const x = index % chunksAcross;
      const z = Math.floor(index / chunksAcross);
      return [`${x},${z}`, { data: hillChunk(x, z) }] as const;
    }),
  );
  await writeRegion(join(world, 'region'), 0, 0, chunks);
};

const cover = (width: number, height: number, framing?: Framing) =>
  engine.run({
    kind: 'cover',
    worldDir: world,
    file: join(root, 'cover.png'),
    width,
    height,
    ...(framing ? { framing } : {}),
  });

describe('cover', () => {
  it('fills the picture with terrain near the spawn point', async () => {
    await createWorld(12, 8);
    const result = await cover(160, 96);
    expect(result.scale).toBeLessThan(10);
    const picture = await decodePng(await readFile(result.file));
    expect([picture.width, picture.height]).toEqual([160, 96]);
    expect(result.accent).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('uses the requested framing', async () => {
    await createWorld(12, 8);
    const framing = { x: 100, z: 50, scale: 4 };
    expect(await cover(320, 160, framing)).toMatchObject(framing);
  });

  it('can show more than one block per pixel', async () => {
    await createWorld(12, 8);
    const wide = await cover(64, 32, { x: 96, z: 64, scale: 0.4 });
    const picture = await decodePng(await readFile(wide.file));
    const middle = (16 * 64 + 32) * 3;
    expect(Array.from(picture.rgb.subarray(middle, middle + 3))).not.toEqual([16, 21, 15]);
    expect(Array.from(picture.rgb.subarray(0, 3))).not.toEqual([16, 21, 15]);
    expect(wide.scale).toBe(0.4);
  });

  it('is redrawn only when the world or the options change', async () => {
    await createWorld(12, 8);
    const first = await cover(160, 96);
    const bytes = await readFile(first.file);
    expect(await cover(160, 96)).toEqual(first);
    expect(await readFile(first.file)).toEqual(bytes);
    await cover(200, 96);
    expect(await readFile(first.file)).not.toEqual(bytes);
  });

  it('refuses worlds with too little terrain', async () => {
    await createWorld(3, 3);
    await expect(cover(1280, 560)).rejects.toMatchObject({ code: 'map-no-terrain' });
  });

  it('refuses worlds without terrain and framings that miss it', async () => {
    await mkdir(world);
    await expect(cover(160, 96)).rejects.toMatchObject({ code: 'map-no-terrain' });
    await createWorld(12, 8);
    await expect(cover(160, 96, { x: 9000, z: 0, scale: 1 })).rejects.toMatchObject({
      code: 'map-no-terrain',
    });
  });
});

describe('view', () => {
  it('describes what can be explored', async () => {
    await createWorld(12, 8);
    const view = await engine.run({ kind: 'view', worldDir: world });
    expect(view).toMatchObject({
      spawn: { x: 40, z: 40 },
      dimensions: ['overworld'],
      bounds: { overworld: { minX: 0, minZ: 0, maxX: 192, maxZ: 128 } },
    });
    await createWorld(12, 9);
    const next = await engine.run({ kind: 'view', worldDir: world });
    expect(next.revision).not.toBe(view.revision);
  });

  it('is empty for a world that was never played', async () => {
    expect(await engine.run({ kind: 'view', worldDir: world })).toMatchObject({
      spawn: { x: 0, z: 0 },
      dimensions: [],
      bounds: {},
    });
  });
});
