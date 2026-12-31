import { describe, expect, it } from 'vitest';
import { describeBlock } from '../../../src/map/blocks';

describe('describeBlock', () => {
  it.each([
    ['air', 'air'],
    ['kelp_plant', 'water'],
    ['dead_tube_coral_fan', 'water'],
    ['tube_coral_block', 'solid'],
    ['stone_bricks', 'solid'],
    ['oak_trapdoor', 'solid'],
    ['oak_door', 'overlay'],
    ['iron_door', 'overlay'],
    ['cherry_sapling', 'overlay'],
    ['red_stained_glass_pane', 'overlay'],
    ['cobblestone_wall', 'solid'],
  ])('%s is %s', (name, kind) => {
    expect(describeBlock(`minecraft:${name}`)).toMatchObject({ kind, guessed: false });
  });

  it('gives shaped blocks the color of their material', () => {
    const color = (name: string) => describeBlock(`minecraft:${name}`).rgb;
    expect(color('spruce_stairs')).toEqual(color('spruce_planks'));
    expect(color('waxed_weathered_cut_copper_slab')).toEqual(color('weathered_copper'));
    expect(color('polished_blackstone_brick_wall')).toEqual(color('blackstone'));
  });

  it('tints leaves with the biome except fixed-color ones', () => {
    expect(describeBlock('minecraft:oak_leaves').tint).toBe('foliage');
    expect(describeBlock('minecraft:cherry_leaves').tint).toBe('none');
  });

  it('still draws blocks from mods', () => {
    expect(describeBlock('create:brass_casing')).toMatchObject({ kind: 'solid', guessed: true });
    expect(describeBlock('mod:maple_leaves').tint).toBe('foliage');
  });
});
