import { expect, it } from 'vitest';
import { decompressLz4Stream } from '@lib/world/lz4';

const frame = (method: number, packed: Buffer, originalLength: number): Buffer => {
  const header = Buffer.alloc(21);
  header.write('LZ4Block', 'latin1');
  header[8] = method | 6;
  header.writeInt32LE(packed.length, 9);
  header.writeInt32LE(originalLength, 13);
  return Buffer.concat([header, packed]);
};

const repeated = Buffer.concat([
  Buffer.from([0x3f]),
  Buffer.from('abc'),
  Buffer.from([3, 0, 255, 5]),
  Buffer.from([0x20]),
  Buffer.from('xy'),
]);

it('joins raw and compressed blocks', () => {
  const stream = Buffer.concat([
    frame(0x10, Buffer.from('raw!'), 4),
    frame(0x20, repeated, 3 + 279 + 2),
    frame(0x10, Buffer.alloc(0), 0),
  ]);
  expect(decompressLz4Stream(stream).toString()).toBe(`raw!${'abc'.repeat(94)}xy`);
});

it('rejects damaged blocks', () => {
  expect(() => decompressLz4Stream(frame(0x20, repeated, 100))).toThrow();
  expect(() => decompressLz4Stream(Buffer.alloc(64))).toThrow();
});
