import { asBytes, asCompound, asList, asNumber, asString, type NbtCompound } from '@lib/nbt';
import { BiomeRegistry } from './biomes';
import { BlockRegistry } from './blocks';
import { legacyBiomeName, legacyBlockName } from './legacy';

export const MISSING = -32768;
export const COLUMNS = 256;
export const BIOME_CELLS = 16;

export type SurfaceMode = 'open-sky' | 'cavern';

export interface Surface {
  block: Uint16Array;
  overlay: Uint16Array;
  height: Int16Array;
  biome: Uint16Array;
  depth: Uint8Array;
  filled: number;
}

export const SKIPPED_KEYS: ReadonlySet<string> = new Set([
  'block_entities',
  'TileEntities',
  'entities',
  'Entities',
  'structures',
  'Structures',
  'BlockLight',
  'SkyLight',
  'PostProcessing',
  'block_ticks',
  'fluid_ticks',
  'TileTicks',
  'LiquidTicks',
  'ToBeTicked',
  'LiquidsToBeTicked',
  'CarvingMasks',
  'carving_mask',
  'Heightmaps',
  'HeightMap',
  'Lights',
  'blending_data',
  'below_zero_retrogen',
  'UpgradeData',
  'Properties',
]);

const SECTION_BLOCKS = 4096;
const SECTION_HEIGHT = 16;
const ALL_COLUMNS: readonly number[] = Array.from({ length: COLUMNS }, (_, column) => column);
const MAX_WATER_DEPTH = 40;
export const CAVERN_CEILING = 100;

export const blocks = new BlockRegistry();
export const biomes = new BiomeRegistry();

type BlockAt = (index: number) => number;

interface Section {
  y: number;
  data: NbtCompound;
}

const paletteName = (entry: unknown): string => {
  if (typeof entry === 'string') return entry;
  const { Name, id, '': wrapped } = entry as NbtCompound;
  return asString(Name) ?? asString(id) ?? asString(wrapped) ?? 'minecraft:air';
};

const spanningReader = (data: Buffer, bits: number, ids: Uint16Array): BlockAt => {
  const mask = (1 << bits) - 1;
  const word = (index: number): number => data.readUInt32BE((index ^ 1) << 2);
  return index => {
    const bit = index * bits;
    const at = bit >> 5;
    const offset = bit & 31;
    const low = word(at) >>> offset;
    const value = offset + bits > 32 ? low | (word(at + 1) << (32 - offset)) : low;
    return ids[value & mask]!;
  };
};

interface PackedLayout {
  byte: Uint16Array;
  shift: Uint8Array;
}

const layouts = new Map<number, PackedLayout>();

const packedLayout = (bits: number): PackedLayout => {
  const known = layouts.get(bits);
  if (known) return known;
  const perLong = Math.floor(64 / bits);
  const layout = { byte: new Uint16Array(SECTION_BLOCKS), shift: new Uint8Array(SECTION_BLOCKS) };
  for (let index = 0; index < SECTION_BLOCKS; index++) {
    const offset = (index % perLong) * bits;
    layout.byte[index] = Math.floor(index / perLong) * 8 + 7 - (offset >> 3);
    layout.shift[index] = offset & 7;
  }
  layouts.set(bits, layout);
  return layout;
};

const alignedReader = (data: Buffer, bits: number, ids: Uint16Array): BlockAt => {
  const mask = (1 << bits) - 1;
  const { byte, shift } = packedLayout(bits);
  if (bits <= 9)
    return index => {
      const at = byte[index]!;
      return ids[((data[at]! | (data[at - 1]! << 8)) >> shift[index]!) & mask]!;
    };
  return index => {
    const at = byte[index]!;
    const packed = data[at]! | (data[at - 1]! << 8) | (data[at - 2]! << 16);
    return ids[(packed >> shift[index]!) & mask]!;
  };
};

const paletteReader = (palette: unknown[], data: Buffer | undefined): BlockAt | null => {
  const ids = Uint16Array.from(palette, entry => blocks.id(paletteName(entry)));
  if (ids.every(id => blocks.kinds[id] === 'air')) return null;
  if (!data || data.length === 0) return () => ids[0]!;
  const bits = Math.max(4, 32 - Math.clz32(palette.length - 1));
  const longs = data.length / 8;
  const spansLongs =
    longs === bits * 64 && longs !== Math.ceil(SECTION_BLOCKS / Math.floor(64 / bits));
  return spansLongs ? spanningReader(data, bits, ids) : alignedReader(data, bits, ids);
};

const legacyIds = new Map<number, number>();

const legacyBlockId = (id: number, data: number): number => {
  const key = (id << 4) | data;
  const known = legacyIds.get(key);
  if (known !== undefined) return known;
  const block = blocks.id(`minecraft:${legacyBlockName(id, data)}`);
  legacyIds.set(key, block);
  return block;
};

const nibble = (values: Buffer | undefined, index: number): number =>
  values ? (values[index >> 1]! >> ((index & 1) << 2)) & 15 : 0;

const legacyReader = (section: NbtCompound, low: Buffer): BlockAt => {
  const high = asBytes(section.Add);
  const data = asBytes(section.Data);
  return index => legacyBlockId(low[index]! | (nibble(high, index) << 8), nibble(data, index));
};

const blockReader = (section: NbtCompound): BlockAt | null => {
  const states = asCompound(section.block_states);
  const palette = asList(states ? states.palette : section.Palette);
  if (palette) return paletteReader(palette, asBytes(states ? states.data : section.BlockStates));
  const low = asBytes(section.Blocks);
  return low ? legacyReader(section, low) : null;
};

const sampleColumn = (cell: number): number => ((cell >> 2) * 4 + 2) * 16 + (cell & 3) * 4 + 2;

const legacyBiomeId = (data: Buffer, cell: number, height: number): number => {
  if (data.length === COLUMNS) return data[sampleColumn(cell)]!;
  if (data.length === COLUMNS * 4) return data.readInt32BE(sampleColumn(cell) * 4);
  const layers = data.length / 4 / BIOME_CELLS;
  const layer = Math.max(0, Math.min(layers - 1, height >> 2));
  return data.readInt32BE((layer * BIOME_CELLS + cell) * 4);
};

const sectionBiome = (section: Section | undefined, cell: number, height: number): string => {
  const container = asCompound(section?.data.biomes);
  const palette = asList(container?.palette) ?? [];
  if (palette.length === 0) return 'plains';
  const data = asBytes(container?.data);
  if (palette.length === 1 || !data || data.length === 0) return paletteName(palette[0]);
  const bits = 32 - Math.clz32(palette.length - 1);
  const perLong = Math.floor(64 / bits);
  const index = ((height >> 2) & 3) * BIOME_CELLS + cell;
  const long = data.readBigUInt64BE(Math.floor(index / perLong) * 8);
  const value = Number(BigInt.asUintN(bits, long >> BigInt((index % perLong) * bits)));
  return paletteName(palette[value]);
};

const createSurface = (): Surface => {
  const memory = new ArrayBuffer(COLUMNS * 7 + BIOME_CELLS * 2);
  return {
    block: new Uint16Array(memory, 0, COLUMNS),
    overlay: new Uint16Array(memory, COLUMNS * 2, COLUMNS),
    height: new Int16Array(memory, COLUMNS * 4, COLUMNS).fill(MISSING),
    biome: new Uint16Array(memory, COLUMNS * 6, BIOME_CELLS),
    depth: new Uint8Array(memory, COLUMNS * 6 + BIOME_CELLS * 2, COLUMNS),
    filled: 0,
  };
};

class ColumnScan {
  readonly surface = createSurface();
  private readonly waterTop = new Int16Array(COLUMNS).fill(MISSING);
  private readonly fallbackBlock = new Uint16Array(COLUMNS);
  private readonly fallbackHeight = new Int16Array(COLUMNS).fill(MISSING);
  private readonly enclosed: Uint8Array;
  private expectedTop: number;
  private open = ALL_COLUMNS;

  constructor(mode: SurfaceMode) {
    this.enclosed = new Uint8Array(COLUMNS).fill(mode === 'cavern' ? 1 : 0);
    this.expectedTop = mode === 'cavern' ? CAVERN_CEILING : Infinity;
  }

  get finished(): boolean {
    return this.open.length === 0;
  }

  addSection(blockAt: BlockAt | null, bottom: number): void {
    const top = Math.min(SECTION_HEIGHT - 1, this.expectedTop - bottom);
    if (top < 0) return;
    const skippedAir = Number.isFinite(this.expectedTop) && bottom + top < this.expectedTop;
    if (!blockAt || skippedAir) this.enclosed.fill(0);
    this.expectedTop = bottom - 1;
    if (!blockAt) return;
    this.open = this.open.filter(column => !this.scan(column, blockAt, bottom, top));
  }

  finish(): Surface | null {
    for (const column of this.open) {
      const height = this.fallbackHeight[column]!;
      if (height !== MISSING) this.settle(column, this.fallbackBlock[column]!, height);
    }
    return this.surface.filled > 0 ? this.surface : null;
  }

  private scan(column: number, blockAt: BlockAt, bottom: number, top: number): boolean {
    for (let y = top; y >= 0; y--) {
      const id = blockAt((y << 8) | column);
      const height = bottom + y;
      const kind = blocks.kinds[id]!;
      if (kind === 'air') {
        this.enclosed[column] = 0;
        continue;
      }
      if (this.enclosed[column]) {
        this.remember(column, id, height, false);
        continue;
      }
      if (kind === 'overlay') {
        if (!this.surface.overlay[column] && this.waterTop[column] === MISSING)
          this.surface.overlay[column] = id;
        this.remember(column, id, height, true);
        continue;
      }
      if (kind === 'water') {
        if (this.waterTop[column] === MISSING) this.waterTop[column] = height;
        this.remember(column, id, height, true);
        if (this.waterTop[column]! - height < MAX_WATER_DEPTH) continue;
      }
      this.settle(column, id, height);
      return true;
    }
    return false;
  }

  private remember(column: number, id: number, height: number, replace: boolean): void {
    if (!replace && this.fallbackHeight[column] !== MISSING) return;
    this.fallbackBlock[column] = id;
    this.fallbackHeight[column] = height;
  }

  private settle(column: number, id: number, height: number): void {
    const { surface } = this;
    const water = this.waterTop[column]!;
    surface.block[column] = id;
    surface.height[column] = water === MISSING ? height : water;
    surface.depth[column] = water === MISSING ? 0 : Math.min(255, water - height);
    surface.filled++;
  }
}

const assignBiomes = (level: NbtCompound, sections: Section[], surface: Surface): void => {
  const legacy = asBytes(level.Biomes);
  for (let cell = 0; cell < BIOME_CELLS; cell++) {
    const height = surface.height[sampleColumn(cell)]!;
    const name =
      legacy && legacy.length > 0
        ? legacyBiomeName(legacyBiomeId(legacy, cell, height))
        : sectionBiome(
            sections.find(section => section.y === height >> 4),
            cell,
            height,
          );
    surface.biome[cell] = biomes.id(name);
  }
};

export const chunkLevel = (root: NbtCompound): NbtCompound => asCompound(root.Level) ?? root;

export const extractSurface = (root: NbtCompound, mode: SurfaceMode): Surface | null => {
  const level = chunkLevel(root);
  const sections = (asList(level.sections) ?? asList(level.Sections) ?? [])
    .flatMap((value): Section[] => {
      const data = asCompound(value);
      const y = asNumber(data?.Y);
      return data && y !== undefined ? [{ y, data }] : [];
    })
    .sort((a, b) => b.y - a.y);

  const scan = new ColumnScan(mode);
  for (const section of sections) {
    if (scan.finished) break;
    scan.addSection(blockReader(section.data), section.y * SECTION_HEIGHT);
  }
  const surface = scan.finish();
  if (surface) assignBiomes(level, sections, surface);
  return surface;
};
