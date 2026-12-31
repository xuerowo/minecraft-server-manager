import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCompressedNbt, parseNbt } from '@lib/nbt';
import { encodeNbt, tag } from '../map/support';

describe('parseNbt', () => {
  const sample = encodeNbt({
    byte: tag.byte(-3),
    short: tag.short(-300),
    int: tag.int(-70_000),
    long: tag.long(1_798_641_095_169),
    float: tag.float(0.5),
    double: tag.double(-1515.75),
    text: tag.string('據點'),
    list: tag.list([tag.int(1), tag.int(2)]),
    empty: tag.list([]),
    nested: tag.compound({ inner: tag.string('value') }),
    bytes: tag.bytes(Buffer.from([1, 2, 3])),
  });

  it('reads every kind of value', () => {
    expect(parseNbt(sample)).toEqual({
      byte: -3,
      short: -300,
      int: -70_000,
      long: 1_798_641_095_169,
      float: 0.5,
      double: -1515.75,
      text: '據點',
      list: [1, 2],
      empty: [],
      nested: { inner: 'value' },
      bytes: Buffer.from([1, 2, 3]),
    });
  });

  it('skips unwanted keys without losing its place', () => {
    const skipped = new Set(['list', 'nested', 'bytes', 'text', 'double']);
    expect(Object.keys(parseNbt(sample, skipped))).toEqual([
      'byte',
      'short',
      'int',
      'long',
      'float',
      'empty',
    ]);
  });

  it('rejects data cut off at any point', () => {
    for (let length = 0; length < sample.length; length++)
      expect(() => parseNbt(sample.subarray(0, length)), `cut at ${length}`).toThrow();
  });

  it('reads emoji stored as surrogate pairs', () => {
    const surrogates = Buffer.from([0xed, 0xa0, 0xbd, 0xed, 0xb8, 0x80]);
    expect(parseNbt(encodeNbt({ name: tag.string(surrogates) })).name).toBe('😀');
  });

  it('accepts gzip and plain data', () => {
    const bytes = encodeNbt({ value: tag.int(7) });
    expect(parseCompressedNbt(gzipSync(bytes))).toEqual({ value: 7 });
    expect(parseCompressedNbt(bytes)).toEqual({ value: 7 });
  });
});
