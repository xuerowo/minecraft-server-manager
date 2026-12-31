import { CHUNKS_PER_REGION, type RegionPosition } from '@lib/world/region';
import type { Framing } from './shade';
import { COLUMNS, MISSING, type Surface } from './surface';
import type { ChunkArea, Terrain } from './terrain';

interface Size {
  width: number;
  height: number;
}

interface Focus {
  x: number;
  z: number;
}

interface Candidate extends Framing {
  coverage: number;
  interest: number;
  score: number;
}

interface SearchRules {
  scales: number[];
  minimumCoverage: number;
  keepFocus: boolean;
}

const CLOSE_SCALES = [1, 2, 3, 4, 5, 6, 8];
const SPARSE_SCALES = [10, 12, 16];
const SPARSE_BLOCKS_ACROSS = 128;
const FULL_COVERAGE = 0.999;
const INTERESTING = 0.35;
const CLEARLY_BETTER = 0.2;
const SEARCH_PADDING = 24;
const SEARCH_RADIUS = 160;
const SEARCH_CHUNKS = 20_000;
const COLUMN_STEP = 3;
const CHUNK_STEP = 2;

const surfaceInterest = (surface: Surface): number => {
  const materials = new Set<number>();
  let samples = 0;
  let wet = 0;
  let sum = 0;
  let squares = 0;
  for (let column = 0; column < COLUMNS; column += COLUMN_STEP) {
    const height = surface.height[column]!;
    if (height === MISSING) continue;
    samples++;
    if (surface.depth[column]! > 0) wet++;
    else materials.add(surface.block[column]!);
    if (surface.overlay[column]! > 0) materials.add(-surface.overlay[column]!);
    sum += height;
    squares += height ** 2;
  }
  if (samples === 0) return 0;
  const deviation = Math.sqrt(Math.max(0, squares / samples - (sum / samples) ** 2));
  const variety = Math.min(1, materials.size / 8) * 0.65 + Math.min(1, deviation / 5) * 0.35;
  const shoreline = wet > 0 && wet < samples ? 0.15 : 0;
  return Math.min(1, variety + shoreline);
};

interface ChunkSample {
  coverage: number;
  interest: number;
}

const EMPTY: ChunkSample = { coverage: 0, interest: 0 };

const needsDecoding = (terrain: Terrain, x: number, z: number): boolean => {
  const sectors = terrain.sectors(x, z);
  return sectors === 1 || (sectors > 1 && x % CHUNK_STEP === 0 && z % CHUNK_STEP === 0);
};

const sampleSurface = (surface: Surface | null): ChunkSample =>
  surface ? { coverage: surface.filled / COLUMNS, interest: surfaceInterest(surface) } : EMPTY;

class InterestGrid {
  private readonly width: number;
  private readonly height: number;
  private readonly coverage: Float64Array;
  private readonly interest: Float64Array;
  private readonly samples = new Map<string, ChunkSample>();

  private constructor(
    private readonly terrain: Terrain,
    readonly area: ChunkArea,
  ) {
    this.width = area.maxX - area.minX + 1;
    this.height = area.maxZ - area.minZ + 1;
    const stride = this.width + 1;
    this.coverage = new Float64Array(stride * (this.height + 1));
    this.interest = new Float64Array(stride * (this.height + 1));
    for (let z = 0; z < this.height; z++) {
      let rowCoverage = 0;
      let rowInterest = 0;
      for (let x = 0; x < this.width; x++) {
        const { coverage, interest } = this.estimate(area.minX + x, area.minZ + z);
        rowCoverage += coverage;
        rowInterest += interest;
        const above = z * stride + x + 1;
        this.coverage[above + stride] = this.coverage[above]! + rowCoverage;
        this.interest[above + stride] = this.interest[above]! + rowInterest;
      }
    }
  }

  static async load(terrain: Terrain, area: ChunkArea): Promise<InterestGrid> {
    await terrain.load(area, (x, z) => needsDecoding(terrain, x, z));
    return new InterestGrid(terrain, area);
  }

  private estimate(x: number, z: number): ChunkSample {
    if (this.terrain.sectors(x, z) === 0) return EMPTY;
    if (needsDecoding(this.terrain, x, z)) return this.sample(x, z);
    const { interest } = this.sample(x - Math.abs(x % CHUNK_STEP), z - Math.abs(z % CHUNK_STEP));
    return { coverage: 1, interest };
  }

  private sample(x: number, z: number): ChunkSample {
    const key = `${x},${z}`;
    const known = this.samples.get(key);
    if (known) return known;
    const sample = sampleSurface(this.terrain.at(x, z));
    this.samples.set(key, sample);
    return sample;
  }

  measure(focus: Focus, across: number, down: number): { coverage: number; interest: number } {
    const minX = Math.floor((focus.x - across / 2) / 16);
    const minZ = Math.floor((focus.z - down / 2) / 16);
    const maxX = Math.floor((focus.x + across / 2 - 1) / 16);
    const maxZ = Math.floor((focus.z + down / 2 - 1) / 16);
    const chunks = (maxX - minX + 1) * (maxZ - minZ + 1);
    const left = Math.max(0, minX - this.area.minX);
    const top = Math.max(0, minZ - this.area.minZ);
    const right = Math.min(this.width, maxX - this.area.minX + 1);
    const bottom = Math.min(this.height, maxZ - this.area.minZ + 1);
    if (right <= left || bottom <= top) return { coverage: 0, interest: 0 };
    const stride = this.width + 1;
    const total = (sums: Float64Array): number =>
      sums[bottom * stride + right]! -
      sums[top * stride + right]! -
      sums[bottom * stride + left]! +
      sums[top * stride + left]!;
    return { coverage: total(this.coverage) / chunks, interest: total(this.interest) / chunks };
  }
}

const searchAtScale = (
  grid: InterestGrid,
  focus: Focus,
  size: Size,
  scale: number,
  { minimumCoverage, keepFocus }: SearchRules,
): Candidate | undefined => {
  const across = size.width / scale;
  const down = size.height / scale;
  const step = down < 150 ? 4 : 16;
  const { minX, minZ, maxX, maxZ } = grid.area;
  const lastX = (maxX + 1) * 16 - across / 2 + step;
  const lastZ = (maxZ + 1) * 16 - down / 2 + step;

  let best: Candidate | undefined;
  for (let z = minZ * 16 + down / 2; z <= lastZ; z += step)
    for (let x = minX * 16 + across / 2; x <= lastX; x += step) {
      const awayX = Math.abs(x - focus.x);
      const awayZ = Math.abs(z - focus.z);
      if (keepFocus && (awayX > across * 0.43 || awayZ > down * 0.43)) continue;
      const { coverage, interest } = grid.measure({ x, z }, across, down);
      if (coverage < minimumCoverage) continue;
      const distance = keepFocus ? (0.7 * Math.hypot(awayX, awayZ)) / 640 : 0;
      const score = interest + (coverage - 1) * 2 - distance - 0.05 * Math.log2(scale);
      if (!best || score > best.score)
        best = { x: Math.round(x), z: Math.round(z), scale, coverage, interest, score };
    }
  return best;
};

const search = (
  grid: InterestGrid,
  focus: Focus,
  size: Size,
  rules: SearchRules,
): Candidate | undefined => {
  let best: Candidate | undefined;
  for (const scale of rules.scales) {
    const found = searchAtScale(grid, focus, size, scale, rules);
    if (found && (!best || found.score > best.score)) best = found;
    if (best && scale >= 2) break;
  }
  return best;
};

const generatedArea = (
  terrain: Terrain,
  regions: RegionPosition[],
  focus: Focus,
): ChunkArea | undefined => {
  const chunks: { x: number; z: number; distance: number }[] = [];
  for (const region of regions) {
    for (let index = 0; index < CHUNKS_PER_REGION ** 2; index++) {
      const x = region.x * CHUNKS_PER_REGION + (index % CHUNKS_PER_REGION);
      const z = region.z * CHUNKS_PER_REGION + Math.floor(index / CHUNKS_PER_REGION);
      if (terrain.sectors(x, z) > 1)
        chunks.push({ x, z, distance: Math.hypot(x - (focus.x >> 4), z - (focus.z >> 4)) });
    }
  }
  chunks.sort((a, b) => a.distance - b.distance);
  const [nearest] = chunks;
  if (!nearest) return undefined;
  const area = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const { x, z } of chunks.slice(0, SEARCH_CHUNKS)) {
    area.minX = Math.min(area.minX, x - SEARCH_PADDING);
    area.minZ = Math.min(area.minZ, z - SEARCH_PADDING);
    area.maxX = Math.max(area.maxX, x + SEARCH_PADDING);
    area.maxZ = Math.max(area.maxZ, z + SEARCH_PADDING);
  }
  return {
    minX: Math.max(area.minX, nearest.x - SEARCH_RADIUS),
    minZ: Math.max(area.minZ, nearest.z - SEARCH_RADIUS),
    maxX: Math.min(area.maxX, nearest.x + SEARCH_RADIUS),
    maxZ: Math.min(area.maxZ, nearest.z + SEARCH_RADIUS),
  };
};

const around = (focus: Focus, reachX: number, reachZ: number): ChunkArea => ({
  minX: (focus.x >> 4) - reachX,
  minZ: (focus.z >> 4) - reachZ,
  maxX: (focus.x >> 4) + reachX,
  maxZ: (focus.z >> 4) + reachZ,
});

export const chooseFraming = async (
  terrain: Terrain,
  regions: RegionPosition[],
  spawn: Focus,
  size: Size,
): Promise<Framing | undefined> => {
  const reachX = Math.ceil(size.width / 32) + 1;
  const reachZ = Math.ceil(size.height / 32) + 1;
  const wider = await InterestGrid.load(terrain, around(spawn, reachX * 2, reachZ * 2));
  if (wider.measure(spawn, size.width, size.height).coverage >= FULL_COVERAGE)
    return { ...spawn, scale: 1 };

  const nearby = search(wider, spawn, size, {
    scales: CLOSE_SCALES,
    minimumCoverage: FULL_COVERAGE,
    keepFocus: true,
  });
  if (nearby && nearby.interest >= INTERESTING) return nearby;

  const area = generatedArea(terrain, regions, spawn);
  if (!area) return nearby;
  const world = await InterestGrid.load(terrain, area);
  const elsewhere =
    search(world, spawn, size, {
      scales: CLOSE_SCALES,
      minimumCoverage: 0.97,
      keepFocus: false,
    }) ??
    search(world, spawn, size, {
      scales: SPARSE_SCALES,
      minimumCoverage: 0.9,
      keepFocus: false,
    });
  const clearlyBetter =
    elsewhere && (!nearby || elsewhere.interest > nearby.interest + CLEARLY_BETTER);
  return clearlyBetter ? elsewhere : nearby;
};

export const isTooSparse = ({ scale }: Framing, { width }: Size): boolean =>
  scale >= SPARSE_SCALES[0]! && width / scale <= SPARSE_BLOCKS_ACROSS;
