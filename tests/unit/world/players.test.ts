import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readPlayerPositions } from '@lib/world/players';
import { encodeNbt, tag, temporaryDirectory, type Tag } from '../map/support';

const ALEX = '3f2a9c14-5b7e-4d60-9a81-c0de00000001';
const STEVE = '7d41e8b2-0c93-4f15-8b26-c0de00000002';
const NOOR = 'e642f45c-2176-4811-9985-73b0381d794b';

let world: string;
beforeEach(async () => {
  world = await temporaryDirectory();
});
afterEach(() => rm(world, { recursive: true, force: true }));

const save = async (folder: string, file: string, dimension: Tag, x: number): Promise<void> => {
  await mkdir(join(world, folder), { recursive: true });
  const Pos = tag.list([tag.double(x), tag.double(64), tag.double(-2.5)]);
  await writeFile(join(world, folder, file), gzipSync(encodeNbt({ Pos, Dimension: dimension })));
};

it('reads old numeric dimensions and named ones', async () => {
  await save('playerdata', `${ALEX}.dat`, tag.int(-1), 10);
  await save('playerdata', `${STEVE}.dat`, tag.string('minecraft:the_end'), 20);
  await save('playerdata', `${NOOR}.dat`, tag.string('custom:mine'), 30);
  expect(await readPlayerPositions(world)).toEqual([
    { uuid: ALEX, x: 10, y: 64, z: -2.5, dimension: 'nether' },
    { uuid: STEVE, x: 20, y: 64, z: -2.5, dimension: 'end' },
  ]);
});

it('prefers the 26.x folder over a leftover old one', async () => {
  await save('playerdata', `${ALEX}.dat`, tag.int(0), 1);
  await save(join('players', 'data'), `${ALEX}.dat`, tag.string('minecraft:overworld'), 2);
  expect(await readPlayerPositions(world)).toMatchObject([{ uuid: ALEX, x: 2 }]);
});

it('uses the previous save when the current one is damaged', async () => {
  await save('playerdata', `${ALEX}.dat_old`, tag.int(0), 5);
  await writeFile(join(world, 'playerdata', `${ALEX}.dat`), 'half written');
  await writeFile(join(world, 'playerdata', `${STEVE}.dat`), 'half written');
  expect(await readPlayerPositions(world)).toMatchObject([{ uuid: ALEX, x: 5 }]);
});

it('is empty for a world nobody has joined', async () => {
  expect(await readPlayerPositions(world)).toEqual([]);
});
