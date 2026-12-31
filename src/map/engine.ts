import { basename, join } from 'node:path';
import { findDimensions, readLevel, type WorldDimension } from '@lib/world/level';
import { CHUNKS_PER_REGION, chunkEntry, listRegions, type RegionPosition } from '@lib/world/region';
import { AppError } from '@shared/errors';
import type { Dimension, MapView } from '@shared/types';
import { digest, worldCacheFolder } from './cacheFolder';
import { renderCover } from './cover';
import type { CoverResult, MapJob, MapResult, TileResult } from './protocol';
import type { Framing } from './shade';
import type { SurfaceMode } from './surface';
import { SurfaceCache, Terrain } from './terrain';
import { TilePyramid } from './tiles';
import { chooseFraming } from './view';

type JobOf<Kind extends MapJob['kind']> = Extract<MapJob, { kind: Kind }>;
type Bounds = NonNullable<MapView['bounds']['overworld']>;

interface Size {
  width: number;
  height: number;
}

interface KnownFraming {
  signature: string;
  size: Size;
  framing: Framing | undefined;
}

const SURFACE_CAPACITY = 8_000;
const DEFAULT_COVER: Size = { width: 1280, height: 560 };

const surfaceMode = (dimension: Dimension): SurfaceMode =>
  dimension === 'nether' ? 'cavern' : 'open-sky';

const generatedBounds = (terrain: Terrain, regions: RegionPosition[]): Bounds | undefined => {
  const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const region of regions) {
    const header = terrain.region(region)?.header;
    if (!header) continue;
    for (let z = region.z * CHUNKS_PER_REGION; z < (region.z + 1) * CHUNKS_PER_REGION; z++)
      for (let x = region.x * CHUNKS_PER_REGION; x < (region.x + 1) * CHUNKS_PER_REGION; x++) {
        if (chunkEntry(header, x, z).location === 0) continue;
        bounds.minX = Math.min(bounds.minX, x * 16);
        bounds.minZ = Math.min(bounds.minZ, z * 16);
        bounds.maxX = Math.max(bounds.maxX, x * 16 + 16);
        bounds.maxZ = Math.max(bounds.maxZ, z * 16 + 16);
      }
  }
  return Number.isFinite(bounds.minX) ? bounds : undefined;
};

const terrainSignature = (terrain: Terrain, regions: RegionPosition[]): string =>
  digest(
    ...regions.map(region => {
      const snapshot = terrain.region(region);
      return `${region.x},${region.z}:${snapshot?.modifiedAt}:${snapshot?.size}`;
    }),
  );

const readSpawn = async (worldDir: string): Promise<MapView['spawn']> => {
  try {
    return (await readLevel(worldDir)).spawn;
  } catch (error) {
    if (error instanceof AppError) return { x: 0, z: 0 };
    throw error;
  }
};

export class MapEngine {
  private readonly surfaces = new SurfaceCache(SURFACE_CAPACITY);
  private readonly framings = new Map<string, KnownFraming>();

  constructor(private readonly cacheDir: string) {}

  async run<Job extends MapJob>(job: Job): Promise<MapResult<Job>> {
    try {
      return (await this.dispatch(job)) as MapResult<Job>;
    } catch (error) {
      if (error instanceof AppError) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      throw new AppError(
        'map-unreadable',
        { world: basename(job.worldDir), detail },
        { cause: error },
      );
    }
  }

  private dispatch(job: MapJob): Promise<MapResult<MapJob>> {
    switch (job.kind) {
      case 'cover':
        return this.cover(job);
      case 'view':
        return this.view(job);
      case 'tile':
        return this.tile(job);
    }
  }

  private async withTerrain<Result>(
    { dimension, directory }: WorldDimension,
    use: (terrain: Terrain) => Promise<Result>,
  ): Promise<Result> {
    const terrain = new Terrain(join(directory, 'region'), surfaceMode(dimension), this.surfaces);
    try {
      return await use(terrain);
    } finally {
      terrain.close();
    }
  }

  private async cover(job: JobOf<'cover'>): Promise<CoverResult> {
    const overworld = await this.findDimension(job.worldDir, 'overworld');
    if (!overworld) throw new AppError('map-no-terrain');
    const regions = await listRegions(join(overworld.directory, 'region'));
    return this.withTerrain(overworld, terrain => {
      const signature = terrainSignature(terrain, regions);
      const pyramid = this.pyramid(terrain, job.worldDir, 'overworld');
      return renderCover(terrain, pyramid, signature, job, () =>
        this.autoFraming(job.worldDir, terrain, regions, signature, job),
      );
    });
  }

  private async view({ worldDir }: JobOf<'view'>): Promise<MapView> {
    const spawn = await readSpawn(worldDir);
    const view: MapView = {
      spawn,
      dimensions: [],
      bounds: {},
      coverCenter: { ...spawn, scale: 1 },
      revision: 0,
    };
    const signatures: string[] = [];
    for (const entry of await findDimensions(worldDir)) {
      const regions = await listRegions(join(entry.directory, 'region'));
      await this.withTerrain(entry, async terrain => {
        const bounds = generatedBounds(terrain, regions);
        if (!bounds) return;
        const signature = terrainSignature(terrain, regions);
        signatures.push(signature);
        view.dimensions.push(entry.dimension);
        view.bounds[entry.dimension] = bounds;
        if (entry.dimension !== 'overworld') return;
        const size = this.framings.get(worldDir)?.size ?? DEFAULT_COVER;
        const framing = await this.autoFraming(worldDir, terrain, regions, signature, size);
        if (framing) view.coverCenter = { x: framing.x, z: framing.z, scale: framing.scale };
      });
    }
    view.revision = Number.parseInt(digest(...signatures).slice(0, 12), 16);
    return view;
  }

  private async tile(job: JobOf<'tile'>): Promise<TileResult> {
    const entry = await this.findDimension(job.worldDir, job.dimension);
    if (!entry) return { file: null, stale: [] };
    return this.withTerrain(entry, terrain =>
      this.pyramid(terrain, job.worldDir, job.dimension).tile(job.zoom, job.x, job.z, job.settled),
    );
  }

  private async findDimension(
    worldDir: string,
    dimension: Dimension,
  ): Promise<WorldDimension | undefined> {
    return (await findDimensions(worldDir)).find(entry => entry.dimension === dimension);
  }

  private pyramid(terrain: Terrain, worldDir: string, dimension: Dimension): TilePyramid {
    return new TilePyramid(terrain, dimension, worldCacheFolder(this.cacheDir, worldDir));
  }

  private async autoFraming(
    worldDir: string,
    terrain: Terrain,
    regions: RegionPosition[],
    signature: string,
    { width, height }: Size,
  ): Promise<Framing | undefined> {
    const known = this.framings.get(worldDir);
    const sameSize = known?.size.width === width && known.size.height === height;
    if (sameSize && known.signature === signature) return known.framing;
    const size = { width, height };
    const framing = await chooseFraming(terrain, regions, await readSpawn(worldDir), size);
    this.framings.set(worldDir, { signature, size, framing });
    return framing;
  }
}
