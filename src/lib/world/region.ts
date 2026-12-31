import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, inflate } from 'node:zlib';
import { isMissing } from '../files';
import { decompressLz4Stream } from './lz4';

export const CHUNKS_PER_REGION = 32;
export const REGION_BLOCKS = 512;

const SECTOR = 4096;
const HEADER_LENGTH = SECTOR * 2;
const EXTERNAL_FLAG = 0x80;
const inflateAsync = promisify(inflate);
const gunzipAsync = promisify(gunzip);

export interface RegionPosition {
  x: number;
  z: number;
}

export interface ChunkEntry {
  location: number;
  timestamp: number;
}

export interface RegionSnapshot {
  modifiedAt: number;
  size: number;
  header: Buffer;
}

export interface PackedChunk {
  compression: number;
  bytes: Buffer;
}

const chunkIndex = (chunkX: number, chunkZ: number): number =>
  (chunkX & (CHUNKS_PER_REGION - 1)) + (chunkZ & (CHUNKS_PER_REGION - 1)) * CHUNKS_PER_REGION;

export const chunkEntry = (header: Buffer, chunkX: number, chunkZ: number): ChunkEntry => {
  const offset = chunkIndex(chunkX, chunkZ) * 4;
  return {
    location: header.readUInt32BE(offset),
    timestamp: header.readUInt32BE(SECTOR + offset),
  };
};

export const listRegions = async (directory: string): Promise<RegionPosition[]> => {
  const names = await readdir(directory).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  return names.flatMap(name => {
    const match = /^r\.(-?\d+)\.(-?\d+)\.mca$/.exec(name);
    return match ? [{ x: Number(match[1]), z: Number(match[2]) }] : [];
  });
};

export class RegionFile {
  private constructor(
    private readonly directory: string,
    private readonly descriptor: number,
  ) {}

  static open(directory: string, region: RegionPosition): RegionFile | null {
    try {
      return new RegionFile(
        directory,
        openSync(join(directory, `r.${region.x}.${region.z}.mca`), 'r'),
      );
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  snapshot(): RegionSnapshot | null {
    const header = Buffer.allocUnsafe(HEADER_LENGTH);
    if (readSync(this.descriptor, header, 0, HEADER_LENGTH, 0) < HEADER_LENGTH) return null;
    const info = fstatSync(this.descriptor);
    return { modifiedAt: info.mtimeMs, size: info.size, header };
  }

  read(chunkX: number, chunkZ: number, location: number): PackedChunk {
    const sectors = Buffer.allocUnsafe((location & 0xff) * SECTOR);
    const received = readSync(
      this.descriptor,
      sectors,
      0,
      sectors.length,
      (location >>> 8) * SECTOR,
    );
    if (received < 5) throw new Error('chunk is truncated');
    const length = sectors.readUInt32BE(0);
    const compression = sectors[4]!;
    if (compression & EXTERNAL_FLAG) {
      return {
        compression: compression & ~EXTERNAL_FLAG,
        bytes: readFileSync(join(this.directory, `c.${chunkX}.${chunkZ}.mcc`)),
      };
    }
    if (length < 1 || length + 4 > received) throw new Error('chunk is truncated');
    return { compression, bytes: sectors.subarray(5, 4 + length) };
  }

  close(): void {
    closeSync(this.descriptor);
  }
}

const LIMIT = { maxOutputLength: 64 * 1024 * 1024 };

const expectedLength = (packed: Buffer): number =>
  Math.min(256 * 1024, Math.max(16 * 1024, packed.length * 12));

export const unpackChunk = async ({ compression, bytes }: PackedChunk): Promise<Buffer> => {
  switch (compression) {
    case 1:
      return gunzipAsync(bytes, LIMIT);
    case 2:
      return inflateAsync(bytes, { ...LIMIT, chunkSize: expectedLength(bytes) });
    case 3:
      return bytes;
    case 4:
      return decompressLz4Stream(bytes);
    default:
      throw new Error(`unknown chunk compression ${compression}`);
  }
};
