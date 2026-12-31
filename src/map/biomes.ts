import { parseHex, type Rgb } from './blocks';

export interface BiomeTint {
  grass: Rgb;
  foliage: Rgb;
  water: Rgb;
}

const tint = (grass: string, foliage: string, water = '3f6fc4'): BiomeTint => ({
  grass: parseHex(grass),
  foliage: parseHex(foliage),
  water: parseHex(water),
});

const TINTS: [pattern: RegExp, tint: BiomeTint][] = [
  [/badlands/, tint('a39a56', '9f9250', '4a7fbd')],
  [/desert/, tint('c0b566', 'aba44a', '3a90b0')],
  [/savanna/, tint('bdb45c', 'aba44a', '3a86b8')],
  [/mangrove/, tint('6f8a42', '86a83a', '3c7a68')],
  [/swamp/, tint('6b7440', '69743a', '5c7358')],
  [/jungle/, tint('5fbb42', '3fa82a', '1f97b0')],
  [/dark_forest/, tint('5f8c3c', '4c8f2e', '3a69b8')],
  [/pale_garden/, tint('808a78', '878d76', '76889d')],
  [/cherry/, tint('b0d272', 'b0d272', '5db7ef')],
  [/birch/, tint('8bbd62', '6fa84e')],
  [/flower_forest/, tint('7cc25a', '5fad38', '3f7fd0')],
  [/meadow/, tint('84bd6a', '64a653', '2f7fc0')],
  [/(snowy|frozen|ice_spikes|grove|jagged|peaks)/, tint('82b592', '62a478', '3a55c0')],
  [/(old_growth|giant).*taiga/, tint('86b56c', '6aa352', '3f68bd')],
  [/taiga/, tint('86b783', '68a464', '3f68bd')],
  [/(windswept|mountain)/, tint('8ab588', '6da36b')],
  [/mushroom/, tint('5dc443', '3bbb1e', '7d7da0')],
  [/warm_ocean/, tint('8dba5c', '71a83a', '2fb4d4')],
  [/cold_ocean/, tint('8dba5c', '71a83a', '3a5cc6')],
  [/forest/, tint('79bd58', '58ab33')],
  [/(lush_caves|plains|beach|river|ocean)/, tint('90bb5a', '76a93a')],
];
const LUKEWARM_OCEAN = tint('8dba5c', '71a83a', '3594d0');
const DEFAULT_TINT = tint('8cba5c', '70a83c');

export const biomeTint = (name: string): BiomeTint =>
  name.includes('lukewarm')
    ? LUKEWARM_OCEAN
    : (TINTS.find(([pattern]) => pattern.test(name))?.[1] ?? DEFAULT_TINT);

export class BiomeRegistry {
  readonly tints: BiomeTint[] = [];
  private readonly ids = new Map<string, number>();

  id(name: string): number {
    const known = this.ids.get(name);
    if (known !== undefined) return known;
    const id = this.tints.push(biomeTint(name)) - 1;
    this.ids.set(name, id);
    return id;
  }
}
