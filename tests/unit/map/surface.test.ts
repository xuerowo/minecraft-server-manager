import { describe, expect, it } from 'vitest';
import { parseNbt } from '@lib/nbt';
import { blocks, extractSurface, MISSING, type SurfaceMode } from '../../../src/map/surface';
import {
  encodeNbt,
  modernChunk,
  modernSection,
  packAligned,
  packSpanning,
  tag,
  type BlockAt,
} from './support';

const NAMES = [
  'air',
  ...['stone', 'dirt', 'sand', 'gravel', 'clay', 'ice', 'tuff', 'mud', 'bricks', 'basalt'],
  ...['granite', 'diorite', 'andesite', 'calcite', 'podzol', 'mycelium', 'obsidian', 'melon'],
];

const topNames = (chunk: Buffer, mode: SurfaceMode = 'open-sky'): string[] => {
  const surface = extractSurface(parseNbt(chunk), mode)!;
  return Array.from(surface.block, id => blocks.looks[id]!.name.replace('minecraft:', ''));
};

describe('packed block data', () => {
  const values = Array.from({ length: 4096 }, (_, index) => 1 + ((index * 7 + (index >> 5)) % 18));
  const expected = values.slice(15 * 256).map(value => NAMES[value]);
  const paletteOf = (size: number) =>
    tag.list(
      Array.from({ length: size }, (_, index) =>
        tag.compound({ Name: tag.string(`minecraft:${NAMES[index] ?? `filler_${index}`}`) }),
      ),
    );

  it.each([19, 40, 100, 200, 300, 600, 1500, 3000])(
    'reads the current layout with %i palette entries',
    size => {
      const bits = 32 - Math.clz32(size - 1);
      const section = tag.compound({
        Y: tag.byte(4),
        block_states: tag.compound({
          palette: paletteOf(size),
          data: tag.longs(packAligned(values, bits)),
        }),
      });
      expect(topNames(modernChunk(0, 0, [section]))).toEqual(expected);
    },
  );

  it.each([19, 40, 600])('reads the 1.13 to 1.15 layout with %i palette entries', size => {
    const bits = 32 - Math.clz32(size - 1);
    const section = tag.compound({
      Y: tag.byte(4),
      Palette: paletteOf(size),
      BlockStates: tag.longs(packSpanning(values, bits)),
    });
    const chunk = encodeNbt({ Level: tag.compound({ Sections: tag.list([section]) }) });
    expect(topNames(chunk)).toEqual(expected);
  });
});

describe('extractSurface', () => {
  const surfaceOf = (blockAt: BlockAt, sections: number[], mode: SurfaceMode = 'open-sky') =>
    extractSurface(
      parseNbt(
        modernChunk(
          0,
          0,
          sections.map(y => modernSection(y, blockAt)),
        ),
      ),
      mode,
    );
  const name = (id: number) => blocks.looks[id]!.name;

  it('looks through water and plants to the ground', () => {
    const surface = surfaceOf(
      (x, y) => {
        if (y <= 60) return 'sand';
        if (x < 8) return y <= 64 ? 'water' : 'air';
        return y === 61 ? 'poppy' : 'air';
      },
      [3, 4],
    )!;
    expect(name(surface.block[0]!)).toBe('minecraft:sand');
    expect([surface.height[0], surface.depth[0]]).toEqual([64, 4]);
    expect([surface.height[8], surface.depth[8]]).toEqual([60, 0]);
    expect(name(surface.overlay[8]!)).toBe('minecraft:poppy');
    expect(surface.filled).toBe(256);
  });

  it('marks columns open to the void', () => {
    const surface = surfaceOf((x, y) => (x === 0 && y === 50 ? 'end_stone' : 'air'), [3])!;
    expect(surface.filled).toBe(16);
    expect(surface.height[1]).toBe(MISSING);
    expect(surfaceOf(() => 'air', [3])).toBeNull();
  });

  it('looks under the nether roof', () => {
    const cave: BlockAt = (x, y) => {
      if (y > 90) return y === 127 ? 'bedrock' : 'netherrack';
      if (y > 40 && x > 0) return 'air';
      return y > 30 ? 'crimson_nylium' : 'lava';
    };
    const surface = surfaceOf(cave, [0, 1, 2, 3, 4, 5, 6, 7], 'cavern')!;
    expect(name(surface.block[1]!)).toBe('minecraft:crimson_nylium');
    expect(surface.height[1]).toBe(40);
    expect(surface.height[0]).toBe(100);
  });

  it('treats sections missing from nether chunks as air', () => {
    const surface = surfaceOf(() => 'netherrack', [2], 'cavern')!;
    expect(surface.height[0]).toBe(47);
  });
});
