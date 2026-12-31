import { expect, it } from 'vitest';
import { decodePng, encodePng, readPngNote, type Picture } from '../../../src/map/png';

const picture: Picture = {
  width: 37,
  height: 21,
  rgb: Uint8ClampedArray.from({ length: 37 * 21 * 3 }, (_, index) => (index * index) % 251),
};

it('round-trips pixels', async () => {
  const png = await encodePng(picture, { note: 'abc', transparent: [16, 21, 15] });
  expect(await decodePng(png)).toEqual(picture);
});

it('reads the note from the start of the file only', async () => {
  const png = await encodePng(picture, { note: '{"a":1}' });
  expect(readPngNote(png.subarray(0, 100))).toBe('{"a":1}');
  expect(readPngNote(await encodePng(picture))).toBeNull();
  expect(readPngNote(Buffer.alloc(0))).toBeNull();
});

it('rejects cut-off files', async () => {
  const png = await encodePng(picture);
  await expect(decodePng(png.subarray(0, png.length / 2))).rejects.toThrow();
});
