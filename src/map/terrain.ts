import { setTimeout as delay } from 'node:timers/promises';
import { asNumber, parseNbt } from '@lib/nbt';
import {
  chunkEntry,
  RegionFile,
  unpackChunk,
  type ChunkEntry,
  type RegionPosition,
  type RegionSnapshot,
} from '@lib/world/region';
import {
  chunkLevel,
  extractSurface,
  SKIPPED_KEYS,
  type Surface,
  type SurfaceMode,
} from './surface';

export interface ChunkArea {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

interface CachedSurface {
  entry: ChunkEntry;
  surface: Surface | null;
}

interface OpenRegion {
  file: RegionFile;
  snapshot: RegionSnapshot | null;
}

const PARALLEL_CHUNKS = 16;
const MAX_ATTEMPTS = 4;
const RETRY_DELAY_MS = 30;

const sameEntry = (a: ChunkEntry, b: ChunkEntry): boolean =>
  a.location === b.location && a.timestamp === b.timestamp;

export class SurfaceCache {
  private readonly entries = new Map<string, CachedSurface>();

  constructor(private readonly capacity: number) {}

  get(key: string): CachedSurface | undefined {
    const cached = this.entries.get(key);
    if (cached) {
      this.entries.delete(key);
      this.entries.set(key, cached);
    }
    return cached;
  }

  set(key: string, value: CachedSurface): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.capacity) break;
      this.entries.delete(oldest);
    }
  }
}

export class Terrain {
  readonly unreadable = new Map<string, unknown>();
  private readonly regions = new Map<string, OpenRegion | null>();
  private readonly surfaces = new Map<string, Surface | null>();

  constructor(
    private readonly directory: string,
    private readonly mode: SurfaceMode,
    private readonly cache: SurfaceCache,
  ) {}

  region(position: RegionPosition): RegionSnapshot | null {
    return this.open(position)?.snapshot ?? null;
  }

  at(chunkX: number, chunkZ: number): Surface | null {
    return this.surfaces.get(`${chunkX},${chunkZ}`) ?? null;
  }

  isUnreadable(chunkX: number, chunkZ: number): boolean {
    return this.unreadable.has(`${chunkX},${chunkZ}`);
  }

  sectors(chunkX: number, chunkZ: number): number {
    const header = this.region({ x: chunkX >> 5, z: chunkZ >> 5 })?.header;
    return header ? chunkEntry(header, chunkX, chunkZ).location & 0xff : 0;
  }

  async load(
    area: ChunkArea,
    wants: (chunkX: number, chunkZ: number) => boolean = () => true,
  ): Promise<void> {
    const wanted: RegionPosition[] = [];
    for (let z = area.minZ; z <= area.maxZ; z++)
      for (let x = area.minX; x <= area.maxX; x++)
        if (!this.surfaces.has(`${x},${z}`) && wants(x, z)) wanted.push({ x, z });
    const next = wanted.values();
    const drain = async (): Promise<void> => {
      for (const chunk of next) await this.loadChunk(chunk);
    };
    await Promise.all(Array.from({ length: PARALLEL_CHUNKS }, drain));
  }

  close(): void {
    for (const region of this.regions.values()) region?.file.close();
    this.regions.clear();
  }

  private open(position: RegionPosition): OpenRegion | null {
    const key = `${position.x},${position.z}`;
    const known = this.regions.get(key);
    if (known !== undefined) return known;
    const file = RegionFile.open(this.directory, position);
    const region = file && { file, snapshot: file.snapshot() };
    this.regions.set(key, region);
    return region;
  }

  private async loadChunk({ x, z }: RegionPosition): Promise<void> {
    const key = `${x},${z}`;
    const region = this.open({ x: x >> 5, z: z >> 5 });
    if (!region?.snapshot) {
      this.surfaces.set(key, null);
      return;
    }
    const cacheKey = `${this.directory}|${this.mode}|${key}`;
    const cached = this.cache.get(cacheKey);
    let entry = chunkEntry(region.snapshot.header, x, z);
    if (cached && sameEntry(cached.entry, entry)) {
      this.surfaces.set(key, cached.surface);
      return;
    }

    let settled = false;
    for (let attempt = 1; ; attempt++) {
      try {
        const surface = await this.decode(region.file, x, z, entry, settled);
        this.cache.set(cacheKey, { entry, surface });
        this.surfaces.set(key, surface);
        return;
      } catch (error) {
        if (settled || attempt === MAX_ATTEMPTS) {
          this.unreadable.set(key, error);
          this.surfaces.set(key, cached?.surface ?? null);
          return;
        }
        await delay(RETRY_DELAY_MS);
        const latest = chunkEntry(region.file.snapshot()?.header ?? region.snapshot.header, x, z);
        settled = sameEntry(latest, entry);
        entry = latest;
      }
    }
  }

  private async decode(
    file: RegionFile,
    x: number,
    z: number,
    entry: ChunkEntry,
    trustPosition: boolean,
  ): Promise<Surface | null> {
    if (entry.location === 0) return null;
    const root = parseNbt(await unpackChunk(file.read(x, z, entry.location)), SKIPPED_KEYS);
    const level = chunkLevel(root);
    const actualX = asNumber(level.xPos) ?? x;
    const actualZ = asNumber(level.zPos) ?? z;
    if (!trustPosition && (actualX !== x || actualZ !== z))
      throw new Error(`found chunk ${actualX},${actualZ}`);
    return extractSurface(root, this.mode);
  }
}
