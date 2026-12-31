import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { blocks } from '../../../src/map/surface';
import { SurfaceCache, Terrain } from '../../../src/map/terrain';
import { temporaryDirectory } from './support';

interface Placement {
  x: number;
  z: number;
  rowLength: number;
  placed: [command: string, expected: string][];
}

const fixture = (name: string): string => join(import.meta.dirname, 'fixtures', name);

it('names every block placed by a real 1.12.2 server', async () => {
  const { x, z, rowLength, placed } = JSON.parse(
    await readFile(fixture('numeric-ids.json'), 'utf8'),
  ) as Placement;
  const directory = await temporaryDirectory();
  await mkdir(directory, { recursive: true });
  await copyFile(fixture('numeric-ids.mca'), join(directory, 'r.-1.0.mca'));

  const terrain = new Terrain(directory, 'open-sky', new SurfaceCache(10));
  await terrain.load({ minX: x >> 4, minZ: 0, maxX: (x + rowLength - 1) >> 4, maxZ: 0 });
  terrain.close();
  await rm(directory, { recursive: true });

  const seen = placed.map(([command], index) => {
    const blockX = x + (index % rowLength);
    const blockZ = z + Math.floor(index / rowLength);
    const surface = terrain.at(blockX >> 4, blockZ >> 4)!;
    const column = (blockZ & 15) * 16 + (blockX & 15);
    const id = surface.overlay[column]! || surface.block[column]!;
    return [command, blocks.looks[id]!.name.replace('minecraft:', '')];
  });
  expect(placed.length).toBe(198);
  expect(seen).toEqual(placed);
});
