import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';

export interface Tag {
  type: number;
  body: Buffer;
}

const fromSize = (type: number, size: number, write: (buffer: Buffer) => void): Tag => {
  const body = Buffer.alloc(size);
  write(body);
  return { type, body };
};

const withCount = (type: number, count: number, body: Buffer): Tag => {
  const length = Buffer.alloc(4);
  length.writeInt32BE(count);
  return { type, body: Buffer.concat([length, body]) };
};

const text = (value: string | Buffer): Buffer => {
  const bytes = Buffer.from(value as string);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([length, bytes]);
};

export const tag = {
  byte: (value: number) => fromSize(1, 1, buffer => buffer.writeInt8(value)),
  short: (value: number) => fromSize(2, 2, buffer => buffer.writeInt16BE(value)),
  int: (value: number) => fromSize(3, 4, buffer => buffer.writeInt32BE(value)),
  long: (value: number) => fromSize(4, 8, buffer => buffer.writeBigInt64BE(BigInt(value))),
  float: (value: number) => fromSize(5, 4, buffer => buffer.writeFloatBE(value)),
  double: (value: number) => fromSize(6, 8, buffer => buffer.writeDoubleBE(value)),
  bytes: (value: Buffer) => withCount(7, value.length, value),
  string: (value: string | Buffer): Tag => ({ type: 8, body: text(value) }),
  list: (values: Tag[]): Tag => {
    const { body } = withCount(9, values.length, Buffer.concat(values.map(value => value.body)));
    return { type: 9, body: Buffer.concat([Buffer.from([values[0]?.type ?? 0]), body]) };
  },
  compound: (entries: Record<string, Tag>): Tag => ({
    type: 10,
    body: Buffer.concat([
      ...Object.entries(entries).flatMap(([key, value]) => [
        Buffer.from([value.type]),
        text(key),
        value.body,
      ]),
      Buffer.from([0]),
    ]),
  }),
  ints: (values: number[]) => {
    const body = Buffer.alloc(values.length * 4);
    values.forEach((value, index) => body.writeInt32BE(value, index * 4));
    return withCount(11, values.length, body);
  },
  longs: (body: Buffer) => withCount(12, body.length / 8, body),
};

export const encodeNbt = (entries: Record<string, Tag>): Buffer =>
  Buffer.concat([Buffer.from([10, 0, 0]), tag.compound(entries).body]);

export const packAligned = (values: ArrayLike<number>, bits: number): Buffer => {
  const perLong = Math.floor(64 / bits);
  const longs = new BigUint64Array(Math.ceil(values.length / perLong));
  for (let index = 0; index < values.length; index++)
    longs[Math.floor(index / perLong)]! |=
      BigInt(values[index]!) << BigInt((index % perLong) * bits);
  const body = Buffer.alloc(longs.length * 8);
  longs.forEach((long, index) => body.writeBigUInt64BE(long, index * 8));
  return body;
};

export const packSpanning = (values: ArrayLike<number>, bits: number): Buffer => {
  const longs = new BigUint64Array(Math.ceil((values.length * bits) / 64) + 1);
  for (let index = 0; index < values.length; index++) {
    const bit = index * bits;
    const shifted = BigInt(values[index]!) << BigInt(bit % 64);
    longs[Math.floor(bit / 64)]! |= BigInt.asUintN(64, shifted);
    longs[Math.floor(bit / 64) + 1]! |= shifted >> 64n;
  }
  const body = Buffer.alloc((longs.length - 1) * 8);
  longs.subarray(0, -1).forEach((long, index) => body.writeBigUInt64BE(long, index * 8));
  return body;
};

export type BlockAt = (x: number, y: number, z: number) => string;

export const modernSection = (y: number, blockAt: BlockAt, biome = 'minecraft:plains'): Tag => {
  const palette: string[] = [];
  const values: number[] = [];
  for (let index = 0; index < 4096; index++) {
    const name = blockAt(index & 15, y * 16 + (index >> 8), (index >> 4) & 15);
    if (!palette.includes(name)) palette.push(name);
    values.push(palette.indexOf(name));
  }
  const bits = Math.max(4, 32 - Math.clz32(palette.length - 1));
  return tag.compound({
    Y: tag.byte(y),
    block_states: tag.compound({
      palette: tag.list(
        palette.map(name => tag.compound({ Name: tag.string(`minecraft:${name}`) })),
      ),
      ...(palette.length > 1 ? { data: tag.longs(packAligned(values, bits)) } : {}),
    }),
    biomes: tag.compound({ palette: tag.list([tag.string(biome)]) }),
  });
};

export const modernChunk = (x: number, z: number, sections: Tag[]): Buffer =>
  encodeNbt({
    DataVersion: tag.int(4671),
    xPos: tag.int(x),
    zPos: tag.int(z),
    sections: tag.list(sections),
  });

export interface ChunkRecord {
  data: Buffer;
  timestamp?: number;
  compression?: number;
}

export const encodeRegion = (chunks: Map<string, ChunkRecord>): Buffer => {
  const header = Buffer.alloc(8192);
  const body: Buffer[] = [];
  let sector = 2;
  for (const [key, { data, timestamp = 1, compression = 2 }] of chunks) {
    const [x, z] = key.split(',').map(Number) as [number, number];
    const packed = compression === 2 ? deflateSync(data) : data;
    const sectors = Math.ceil((packed.length + 5) / 4096);
    const block = Buffer.alloc(sectors * 4096);
    block.writeUInt32BE(packed.length + 1, 0);
    block[4] = compression;
    packed.copy(block, 5);
    body.push(block);
    const offset = ((x & 31) + (z & 31) * 32) * 4;
    header.writeUInt32BE(sector * 256 + sectors, offset);
    header.writeUInt32BE(timestamp, 4096 + offset);
    sector += sectors;
  }
  return Buffer.concat([header, ...body]);
};

export const temporaryDirectory = (): Promise<string> => mkdtemp(join(tmpdir(), 'worldstead-map-'));

export const writeLevel = async (
  directory: string,
  data: Record<string, Tag>,
  file = 'level.dat',
): Promise<void> => {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, file), gzipSync(encodeNbt({ Data: tag.compound(data) })));
};

export const hills: (chunkX: number, chunkZ: number) => BlockAt = (chunkX, chunkZ) => (x, y, z) => {
  const worldX = chunkX * 16 + x;
  const worldZ = chunkZ * 16 + z;
  const height = Math.round(66 + Math.sin(worldX / 9) * 5 + Math.cos(worldZ / 7) * 5);
  if (y > height) return y <= 63 ? 'water' : 'air';
  if (y < height) return 'stone';
  return ['grass_block', 'sand', 'oak_leaves', 'gravel'][(worldX * 7 + worldZ * 3) & 3]!;
};

export const hillChunk = (x: number, z: number): Buffer =>
  modernChunk(x, z, [modernSection(3, hills(x, z)), modernSection(4, hills(x, z))]);

export const writeRegion = async (
  directory: string,
  x: number,
  z: number,
  chunks: Map<string, ChunkRecord>,
): Promise<void> => {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `r.${x}.${z}.mca`), encodeRegion(chunks));
};
