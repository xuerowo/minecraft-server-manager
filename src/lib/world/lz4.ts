const MAGIC = 'LZ4Block';
const HEADER_LENGTH = 21;
const METHOD_RAW = 0x10;
const MINIMUM_MATCH = 4;
const EXTENDED = 15;

const decompressBlock = (source: Buffer, length: number): Buffer => {
  const output = Buffer.allocUnsafe(length);
  let read = 0;
  let written = 0;
  const extend = (base: number): number => {
    let total = base;
    let extra = base === EXTENDED ? 255 : 0;
    while (extra === 255) {
      extra = source.readUInt8(read++);
      total += extra;
    }
    return total;
  };

  while (read < source.length) {
    const token = source[read++]!;
    const literals = extend(token >> 4);
    if (read + literals > source.length || written + literals > length)
      throw new Error('lz4 literal overflow');
    source.copy(output, written, read, read + literals);
    read += literals;
    written += literals;
    if (read >= source.length) break;

    const offset = source.readUInt16LE(read);
    read += 2;
    const match = extend(token & EXTENDED) + MINIMUM_MATCH;
    if (offset === 0 || offset > written || written + match > length)
      throw new Error('lz4 match overflow');
    for (let end = written + match; written < end; written++)
      output[written] = output[written - offset]!;
  }
  if (written !== length) throw new Error('lz4 length mismatch');
  return output;
};

export const decompressLz4Stream = (bytes: Buffer): Buffer => {
  const blocks: Buffer[] = [];
  for (let at = 0; at + HEADER_LENGTH <= bytes.length;) {
    if (bytes.toString('latin1', at, at + MAGIC.length) !== MAGIC)
      throw new Error('lz4 magic mismatch');
    const method = bytes[at + 8]! & 0xf0;
    const compressed = bytes.readInt32LE(at + 9);
    const original = bytes.readInt32LE(at + 13);
    at += HEADER_LENGTH;
    if (original === 0) break;
    const block = bytes.subarray(at, at + compressed);
    at += compressed;
    blocks.push(method === METHOD_RAW ? block : decompressBlock(block, original));
  }
  return Buffer.concat(blocks);
};
