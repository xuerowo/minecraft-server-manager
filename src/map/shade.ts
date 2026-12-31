import { biomeTint } from './biomes';
import { parseHex, type BlockLook, type Rgb } from './blocks';
import type { Picture } from './png';
import { biomes, blocks, BIOME_CELLS, COLUMNS, MISSING } from './surface';
import type { ChunkArea, Terrain } from './terrain';

export const VOID_COLOR: Rgb = parseHex('10150f');

export interface BlockArea {
  x: number;
  z: number;
  width: number;
  height: number;
}

const MARGIN = 16;
const STRIP_ROWS = 512;
const SHADOW_REACH = 16;
const TINT_BLUR = 2;
const UNGENERATED_DROP = 6;
const TINT_CHANNELS = 9;
const FOLIAGE_CHANNEL = 3;
const WATER_CHANNEL = 6;
const TINT_REFERENCE = 195;

const clamp = (value: number, low: number, high: number): number =>
  value < low ? low : value > high ? high : value;

export const noise = (x: number, z: number): number => {
  const mixed = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  const scrambled = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
  return ((scrambled ^ (scrambled >>> 16)) >>> 0) / 4294967296;
};

const boxSum = (
  source: ArrayLike<number>,
  width: number,
  height: number,
  radius: number,
): Float64Array => {
  const rows = new Float64Array(width * height);
  const output = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    const start = y * width;
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += source[start + clamp(i, 0, width - 1)]!;
    for (let x = 0; x < width; x++) {
      rows[start + x] = sum;
      sum +=
        source[start + Math.min(width - 1, x + radius + 1)]! -
        source[start + Math.max(0, x - radius)]!;
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += rows[clamp(i, 0, height - 1) * width + x]!;
    for (let y = 0; y < height; y++) {
      output[y * width + x] = sum;
      sum +=
        rows[Math.min(height - 1, y + radius + 1) * width + x]! -
        rows[Math.max(0, y - radius) * width + x]!;
    }
  }
  return output;
};

export const chunksAround = (area: BlockArea): ChunkArea => ({
  minX: (area.x - MARGIN) >> 4,
  minZ: (area.z - MARGIN) >> 4,
  maxX: (area.x + area.width + MARGIN - 1) >> 4,
  maxZ: (area.z + area.height + MARGIN - 1) >> 4,
});

export class ReliefMap {
  readonly width: number;
  readonly height: number;
  readonly top: Int16Array;
  readonly depth: Uint8Array;
  private readonly block: Uint16Array;
  private readonly overlay: Uint16Array;
  private readonly tintX: number;
  private readonly tintZ: number;
  private readonly tintWidth: number;
  private readonly tintHeight: number;
  private readonly tints: Float64Array[];
  private readonly near: Float32Array;
  private readonly wide: Float32Array;

  constructor(
    terrain: Terrain,
    private readonly area: BlockArea,
  ) {
    this.width = area.width + MARGIN * 2;
    this.height = area.height + MARGIN * 2;
    const cells = this.width * this.height;
    this.top = new Int16Array(cells).fill(MISSING);
    this.depth = new Uint8Array(cells);
    this.block = new Uint16Array(cells);
    this.overlay = new Uint16Array(cells);

    const left = area.x - MARGIN;
    const upper = area.z - MARGIN;
    this.tintX = left >> 2;
    this.tintZ = upper >> 2;
    this.tintWidth = ((left + this.width - 1) >> 2) - this.tintX + 1;
    this.tintHeight = ((upper + this.height - 1) >> 2) - this.tintZ + 1;
    const rawTints = this.createTints();

    const chunks = chunksAround(area);
    for (let z = chunks.minZ; z <= chunks.maxZ; z++)
      for (let x = chunks.minX; x <= chunks.maxX; x++) this.place(terrain, x, z, rawTints);

    this.tints = rawTints.map(channel =>
      boxSum(channel, this.tintWidth, this.tintHeight, TINT_BLUR).map(
        sum => sum / (TINT_BLUR * 2 + 1) ** 2,
      ),
    );
    const [near, wide] = this.averageHeights([2, 6]);
    this.near = near!;
    this.wide = wide!;
  }

  index(x: number, z: number): number {
    return (z + MARGIN) * this.width + x + MARGIN;
  }

  paint(): Uint8ClampedArray {
    const { width, height } = this.area;
    const rgb = new Uint8ClampedArray(width * height * 3);
    const color: Rgb = [0, 0, 0];
    for (let z = 0; z < height; z++)
      for (let x = 0; x < width; x++) {
        const at = (z * width + x) * 3;
        const cell = this.index(x, z);
        if (this.top[cell] === MISSING) {
          rgb.set(VOID_COLOR, at);
          continue;
        }
        const light = this.shade(cell, x + this.area.x, z + this.area.z, color);
        const warmth = (light - 1) * (light > 1 ? 14 : 20);
        rgb[at] = color[0] * light + warmth;
        rgb[at + 1] = color[1] * light + warmth * 0.4;
        rgb[at + 2] = color[2] * light - warmth * 0.5;
      }
    return rgb;
  }

  private createTints(): Float64Array[] {
    const { grass, foliage, water } = biomeTint('plains');
    return [...grass, ...foliage, ...water].map(value =>
      new Float64Array(this.tintWidth * this.tintHeight).fill(value),
    );
  }

  private place(terrain: Terrain, chunkX: number, chunkZ: number, tints: Float64Array[]): void {
    const surface = terrain.at(chunkX, chunkZ);
    if (!surface) return;
    const originX = chunkX * 16 - this.area.x + MARGIN;
    const originZ = chunkZ * 16 - this.area.z + MARGIN;
    for (let column = 0; column < COLUMNS; column++) {
      const x = originX + (column & 15);
      const z = originZ + (column >> 4);
      if (x < 0 || z < 0 || x >= this.width || z >= this.height) continue;
      const cell = z * this.width + x;
      this.top[cell] = surface.height[column]!;
      this.block[cell] = surface.block[column]!;
      this.overlay[cell] = surface.overlay[column]!;
      this.depth[cell] = surface.depth[column]!;
    }
    for (let index = 0; index < BIOME_CELLS; index++) {
      const x = chunkX * 4 + (index & 3) - this.tintX;
      const z = chunkZ * 4 + (index >> 2) - this.tintZ;
      if (x < 0 || z < 0 || x >= this.tintWidth || z >= this.tintHeight) continue;
      const { grass, foliage, water } = biomes.tints[surface.biome[index]!]!;
      const cell = z * this.tintWidth + x;
      for (let channel = 0; channel < 3; channel++) {
        tints[channel]![cell] = grass[channel]!;
        tints[FOLIAGE_CHANNEL + channel]![cell] = foliage[channel]!;
        tints[WATER_CHANNEL + channel]![cell] = water[channel]!;
      }
    }
  }

  private averageHeights(radii: number[]): Float32Array[] {
    const cells = this.top.length;
    const present = new Uint8Array(cells);
    const heights = new Int16Array(cells);
    let complete = true;
    for (let cell = 0; cell < cells; cell++) {
      if (this.top[cell] === MISSING) {
        complete = false;
        continue;
      }
      present[cell] = 1;
      heights[cell] = this.top[cell]!;
    }
    return radii.map(radius => {
      const window = (radius * 2 + 1) ** 2;
      const sums = boxSum(heights, this.width, this.height, radius);
      const counts = complete ? undefined : boxSum(present, this.width, this.height, radius);
      const averages = new Float32Array(cells);
      for (let cell = 0; cell < cells; cell++)
        averages[cell] = sums[cell]! / (counts ? Math.max(1, counts[cell]!) : window);
      return averages;
    });
  }

  private shade(cell: number, worldX: number, worldZ: number, color: Rgb): number {
    const look = blocks.looks[this.block[cell]!]!;
    const depth = this.depth[cell]!;
    const tints = this.sampleTints(worldX, worldZ);
    const grain = noise(worldX, worldZ) - 0.5;

    let light: number;
    if (depth > 0) {
      this.paintWater(cell, look, depth, tints, color);
      light = 1 + grain * 0.02;
    } else {
      for (let channel = 0; channel < 3; channel++) color[channel] = tinted(look, channel, tints);
      light = this.relief(cell) + grain * (look.kind === 'solid' ? 0.07 : 0.03);
    }

    const overlay = this.overlay[cell]!;
    if (overlay > 0) {
      const cover = blocks.looks[overlay]!;
      for (let channel = 0; channel < 3; channel++)
        color[channel]! += (tinted(cover, channel, tints) - color[channel]!) * cover.alpha;
    }

    light *= 1 - this.shadow(cell) * (depth > 0 ? 0.26 : 0.36);
    return light > 1.12 ? 1.12 + (light - 1.12) * 0.45 : light;
  }

  private sampleTints(worldX: number, worldZ: number): Float64Array {
    const x = clamp((worldX - 1.5) / 4 - this.tintX, 0, this.tintWidth - 1.001);
    const z = clamp((worldZ - 1.5) / 4 - this.tintZ, 0, this.tintHeight - 1.001);
    const left = x | 0;
    const upper = z | 0;
    const alongX = x - left;
    const alongZ = z - upper;
    const cell = upper * this.tintWidth + left;
    const below = cell + this.tintWidth;
    for (let channel = 0; channel < TINT_CHANNELS; channel++) {
      const values = this.tints[channel]!;
      sampled[channel] =
        (values[cell]! * (1 - alongX) + values[cell + 1]! * alongX) * (1 - alongZ) +
        (values[below]! * (1 - alongX) + values[below + 1]! * alongX) * alongZ;
    }
    return sampled;
  }

  private heightAt(cell: number, fallback: number): number {
    const height = this.top[cell]!;
    return height === MISSING ? fallback : height;
  }

  private floorAt(cell: number, fallback: number): number {
    const height = this.top[cell]!;
    return height === MISSING ? fallback : height - this.depth[cell]!;
  }

  private paintWater(
    cell: number,
    look: BlockLook,
    depth: number,
    tints: Float64Array,
    color: Rgb,
  ): void {
    const floor = this.top[cell]! - depth;
    const slope =
      floor * 3 -
      this.floorAt(cell - this.width - 1, floor) -
      this.floorAt(cell - this.width, floor) -
      this.floorAt(cell - 1, floor);
    const relief = 1 + Math.tanh(slope * 0.25) * 0.16 * Math.exp(-depth / 9);
    const murk = 1 - Math.exp(-(depth + 0.6) / 5.5);
    const dimming = 1 - 0.5 * (1 - Math.exp(-Math.max(0, depth - 3) / 16));
    for (let channel = 0; channel < 3; channel++) {
      const water = tints[WATER_CHANNEL + channel]!;
      const ground = look.kind === 'water' ? water : tinted(look, channel, tints);
      const wet = ground * 0.5 + ((ground * water) / 255) * 0.45;
      color[channel] = (wet * (1 - murk) + water * dimming * murk) * relief;
    }
  }

  private relief(cell: number): number {
    const height = this.top[cell]!;
    const row = this.width;
    const edge = height - UNGENERATED_DROP;
    const slope =
      (height - this.heightAt(cell - row - 1, edge)) * 0.5 +
      (height - this.heightAt(cell - row, edge)) * 0.3 +
      (height - this.heightAt(cell - 1, edge)) * 0.3 -
      (height - this.heightAt(cell + row + 1, edge)) * 0.25;
    const landform = this.near[cell + 3 * row + 3]! - this.near[cell - 3 * row - 3]!;
    const exposure = clamp((height - this.wide[cell]!) / 14, -1, 1);
    return (
      1 +
      Math.tanh(slope * 0.5) * 0.15 +
      Math.tanh(landform * 0.16) * 0.17 +
      exposure * 0.13 +
      clamp((height - 70) / 900, -0.05, 0.08)
    );
  }

  private shadow(cell: number): number {
    const height = this.top[cell]!;
    let darkest = 0;
    for (let step = 1; step <= SHADOW_REACH; step++) {
      const caster = this.top[cell - step * this.width - step]!;
      const excess = caster - (height + step * 1.15);
      if (caster === MISSING || excess <= 0) continue;
      darkest = Math.max(darkest, Math.min(1, 0.45 + excess * 0.3) * (1 - step / 26));
    }
    return darkest;
  }
}

const sampled = new Float64Array(TINT_CHANNELS);

const tinted = (look: BlockLook, channel: number, tints: Float64Array): number => {
  const base = look.rgb[channel]!;
  if (look.tint === 'none') return base;
  const offset = look.tint === 'grass' ? 0 : FOLIAGE_CHANNEL;
  return (base * tints[offset + channel]!) / TINT_REFERENCE;
};

const magnify = (
  relief: ReliefMap,
  area: BlockArea,
  colors: Uint8ClampedArray,
  output: { width: number; height: number; scale: number },
): Uint8ClampedArray => {
  const { width, height, scale } = output;
  const rgb = new Uint8ClampedArray(width * height * 3);
  const texels = scale >= 4 ? Math.min(8, scale) : 0;
  const bevel = Math.max(1, scale / 8);

  const texture = (x: number, z: number, insideX: number, insideZ: number): number => {
    const cell = relief.index(x, z);
    const top = relief.top[cell]!;
    if (texels === 0 || top === MISSING) return 1;
    const texelX = Math.floor((insideX * texels) / scale);
    const texelZ = Math.floor((insideZ * texels) / scale);
    const grain = noise((x + area.x) * texels + texelX, (z + area.z) * texels + texelZ) - 0.5;
    const step = (neighbour: number): number => {
      const other = relief.top[neighbour]!;
      return (other === MISSING ? top - 1 : other) - top;
    };
    const lit = (difference: number): number =>
      difference > 0 ? -0.12 : difference < 0 ? 0.08 : 0;
    let light = 1 + grain * (relief.depth[cell]! > 0 ? 0.03 : 0.13);
    if (insideX < bevel) light += lit(step(cell - 1));
    if (insideZ < bevel) light += lit(step(cell - relief.width));
    if (insideX >= scale - bevel && step(cell + 1) < 0) light -= 0.07;
    if (insideZ >= scale - bevel && step(cell + relief.width) < 0) light -= 0.07;
    return light;
  };

  for (let pixelY = 0; pixelY < height; pixelY++) {
    const z = Math.min(area.height - 1, Math.floor(pixelY / scale));
    for (let pixelX = 0; pixelX < width; pixelX++) {
      const x = Math.min(area.width - 1, Math.floor(pixelX / scale));
      const from = (z * area.width + x) * 3;
      const to = (pixelY * width + pixelX) * 3;
      const light = texture(x, z, pixelX - x * scale, pixelY - z * scale);
      for (let channel = 0; channel < 3; channel++)
        rgb[to + channel] = colors[from + channel]! * light;
    }
  }
  return rgb;
};

export const paintArea = async (terrain: Terrain, area: BlockArea): Promise<Picture> => {
  const rgb = new Uint8ClampedArray(area.width * area.height * 3);
  for (let row = 0; row < area.height; row += STRIP_ROWS) {
    const height = Math.min(STRIP_ROWS, area.height - row);
    const strip = { ...area, z: area.z + row, height };
    await terrain.load(chunksAround(strip));
    rgb.set(new ReliefMap(terrain, strip).paint(), row * area.width * 3);
  }
  return { width: area.width, height: area.height, rgb };
};

export interface Framing {
  x: number;
  z: number;
  scale: number;
}

export const framedArea = (width: number, height: number, framing: Framing): BlockArea => {
  const across = Math.ceil(width / framing.scale);
  const down = Math.ceil(height / framing.scale);
  return {
    x: Math.floor(framing.x - across / 2),
    z: Math.floor(framing.z - down / 2),
    width: across,
    height: down,
  };
};

export const paintFraming = async (
  terrain: Terrain,
  width: number,
  height: number,
  framing: Framing,
): Promise<Picture> => {
  const area = framedArea(width, height, framing);
  if (framing.scale === 1) return paintArea(terrain, area);
  await terrain.load(chunksAround(area));
  const relief = new ReliefMap(terrain, area);
  const rgb = magnify(relief, area, relief.paint(), { width, height, scale: framing.scale });
  return { width, height, rgb };
};

export const keepReadableParts = (
  terrain: Terrain,
  area: BlockArea,
  scale: number,
  picture: Picture,
  previous: Picture | null,
): void => {
  if (previous?.width !== picture.width || previous.height !== picture.height) return;
  const chunks = chunksAround(area);
  for (let chunkZ = chunks.minZ; chunkZ <= chunks.maxZ; chunkZ++)
    for (let chunkX = chunks.minX; chunkX <= chunks.maxX; chunkX++) {
      if (!terrain.isUnreadable(chunkX, chunkZ) || terrain.at(chunkX, chunkZ)) continue;
      const left = clamp((chunkX * 16 - area.x) * scale, 0, picture.width);
      const right = clamp((chunkX * 16 + 16 - area.x) * scale, 0, picture.width);
      const top = clamp((chunkZ * 16 - area.z) * scale, 0, picture.height);
      const bottom = clamp((chunkZ * 16 + 16 - area.z) * scale, 0, picture.height);
      for (let y = Math.ceil(top); y < bottom; y++) {
        const row = y * picture.width;
        picture.rgb.set(
          previous.rgb.subarray((row + Math.ceil(left)) * 3, (row + Math.ceil(right)) * 3),
          (row + Math.ceil(left)) * 3,
        );
      }
    }
};
