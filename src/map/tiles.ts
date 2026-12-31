import { open, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isMissing, writeFileAtomic } from '@lib/files';
import { CHUNKS_PER_REGION, chunkEntry } from '@lib/world/region';
import type { Dimension } from '@shared/types';
import { digest } from './cacheFolder';
import {
  decodePng,
  encodePng,
  NOTE_SEARCH_LENGTH,
  readPngNote,
  type Picture,
  type PngOptions,
} from './png';
import { MAX_ZOOM, TILE_SIZE, type TileAddress, type TileResult } from './protocol';
import { keepReadableParts, paintArea, VOID_COLOR, type BlockArea } from './shade';
import type { Terrain } from './terrain';

export const RENDER_VERSION = 1;

const QUADRANTS = [
  { x: 0, z: 0 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: 1, z: 1 },
];
const LAST_CHUNK = CHUNKS_PER_REGION - 1;

export const readNote = async (file: string): Promise<string | null> => {
  try {
    const handle = await open(file, 'r');
    try {
      const head = Buffer.alloc(NOTE_SEARCH_LENGTH);
      const { bytesRead } = await handle.read(head, 0, head.length, 0);
      return readPngNote(head.subarray(0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
};

export const readPicture = async (file: string): Promise<Picture | null> => {
  try {
    return await decodePng(await readFile(file));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
};

export const blankPicture = (width: number, height: number): Picture => {
  const rgb = new Uint8ClampedArray(width * height * 3);
  rgb.set(VOID_COLOR);
  for (let filled = 3; filled < rgb.length; filled *= 2) rgb.copyWithin(filled, 0, filled);
  return { width, height, rgb };
};

const isVoid = (rgb: Uint8ClampedArray, at: number): boolean =>
  rgb[at] === VOID_COLOR[0] && rgb[at + 1] === VOID_COLOR[1] && rgb[at + 2] === VOID_COLOR[2];

const shrinkInto = (target: Picture, source: Picture, offsetX: number, offsetZ: number): void => {
  const stride = source.width * 3;
  for (let z = 0; z < source.height / 2; z++)
    for (let x = 0; x < source.width / 2; x++) {
      const from = z * 2 * stride + x * 6;
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (const at of [from, from + 3, from + stride, from + stride + 3]) {
        if (isVoid(source.rgb, at)) continue;
        red += source.rgb[at]!;
        green += source.rgb[at + 1]!;
        blue += source.rgb[at + 2]!;
        count++;
      }
      if (count < 2) continue;
      const to = ((z + offsetZ) * target.width + x + offsetX) * 3;
      target.rgb[to] = red / count;
      target.rgb[to + 1] = green / count;
      target.rgb[to + 2] = blue / count;
    }
};

const TILE_PNG: PngOptions = { transparent: VOID_COLOR };

export class TilePyramid {
  private readonly signatures = new Map<string, string | null>();

  constructor(
    private readonly terrain: Terrain,
    private readonly dimension: Dimension,
    private readonly folder: string,
  ) {}

  async tile(zoom: number, x: number, z: number, settled: boolean): Promise<TileResult> {
    const file = this.file(zoom, x, z);
    const expected = this.signature(zoom, x, z);
    if (expected === null) {
      await rm(file, { force: true });
      return { file: null, stale: [] };
    }
    if ((await readNote(file)) === expected) return { file, stale: [] };
    if (zoom === MAX_ZOOM) return { file: await this.renderRegion(x, z, expected), stale: [] };

    const stale = await this.staleRegions(zoom, x, z);
    if (stale.length > 0 && !settled) return { file: null, stale };
    return { file: await this.compose(zoom, x, z), stale: [] };
  }

  private file(zoom: number, x: number, z: number): string {
    return join(this.folder, this.dimension, String(zoom), `${x}.${z}.png`);
  }

  private signature(zoom: number, x: number, z: number): string | null {
    const key = `${zoom},${x},${z}`;
    const known = this.signatures.get(key);
    if (known !== undefined) return known;
    const signature = zoom === MAX_ZOOM ? this.regionSignature(x, z) : this.combined(zoom, x, z);
    this.signatures.set(key, signature);
    return signature;
  }

  private combined(zoom: number, x: number, z: number): string | null {
    const parts = QUADRANTS.map(quadrant =>
      this.signature(zoom + 1, x * 2 + quadrant.x, z * 2 + quadrant.z),
    );
    return parts.every(part => part === null) ? null : digest(...parts.map(part => part ?? ''));
  }

  private regionSignature(regionX: number, regionZ: number): string | null {
    const own = this.terrain.region({ x: regionX, z: regionZ });
    if (!own || own.header.subarray(0, own.header.length / 2).every(byte => byte === 0))
      return null;
    const border: number[] = [];
    const originX = regionX * CHUNKS_PER_REGION;
    const originZ = regionZ * CHUNKS_PER_REGION;
    for (let z = -1; z <= CHUNKS_PER_REGION; z++)
      for (let x = -1; x <= CHUNKS_PER_REGION; x++) {
        if (x >= 0 && x <= LAST_CHUNK && z >= 0 && z <= LAST_CHUNK) continue;
        const chunkX = originX + x;
        const chunkZ = originZ + z;
        const region = this.terrain.region({ x: chunkX >> 5, z: chunkZ >> 5 });
        const entry = region && chunkEntry(region.header, chunkX, chunkZ);
        border.push(entry?.location ?? 0, entry?.timestamp ?? 0);
      }
    return digest(
      `${RENDER_VERSION}:${own.modifiedAt}:${own.size}:${border.join(',')}`,
      own.header,
    );
  }

  private async staleRegions(zoom: number, x: number, z: number): Promise<TileAddress[]> {
    const signature = this.signature(zoom, x, z);
    if (signature === null) return [];
    if (zoom < MAX_ZOOM) {
      const nested = await Promise.all(
        QUADRANTS.map(quadrant =>
          this.staleRegions(zoom + 1, x * 2 + quadrant.x, z * 2 + quadrant.z),
        ),
      );
      return nested.flat();
    }
    const fresh = (await readNote(this.file(zoom, x, z))) === signature;
    return fresh ? [] : [{ dimension: this.dimension, zoom, x, z }];
  }

  private async renderRegion(x: number, z: number, signature: string): Promise<string> {
    const file = this.file(MAX_ZOOM, x, z);
    const area: BlockArea = {
      x: x * TILE_SIZE,
      z: z * TILE_SIZE,
      width: TILE_SIZE,
      height: TILE_SIZE,
    };
    const picture = await paintArea(this.terrain, area);
    if (this.terrain.unreadable.size > 0)
      keepReadableParts(this.terrain, area, 1, picture, await readPicture(file));
    await this.save(file, picture, signature);
    return file;
  }

  private async compose(zoom: number, x: number, z: number): Promise<string> {
    const picture = blankPicture(TILE_SIZE, TILE_SIZE);
    const notes: string[] = [];
    for (const quadrant of QUADRANTS) {
      const childX = x * 2 + quadrant.x;
      const childZ = z * 2 + quadrant.z;
      const file = await this.child(zoom + 1, childX, childZ);
      const child = file === null ? null : await readPicture(file);
      notes.push((file !== null && (await readNote(file))) || '');
      const half = TILE_SIZE / 2;
      if (child) shrinkInto(picture, child, quadrant.x * half, quadrant.z * half);
    }
    const file = this.file(zoom, x, z);
    await this.save(file, picture, digest(...notes));
    return file;
  }

  private async child(zoom: number, x: number, z: number): Promise<string | null> {
    const expected = this.signature(zoom, x, z);
    if (expected === null) return null;
    const file = this.file(zoom, x, z);
    const fresh = zoom === MAX_ZOOM || (await readNote(file)) === expected;
    return fresh ? file : this.compose(zoom, x, z);
  }

  private async save(file: string, picture: Picture, note: string): Promise<void> {
    await writeFileAtomic(file, await encodePng(picture, { ...TILE_PNG, note }));
  }
}
