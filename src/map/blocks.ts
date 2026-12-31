import {
  DYES,
  LEAVES,
  ORES,
  OVERLAY_COLORS,
  SOLID_COLORS,
  TERRACOTTA,
  WOODS,
  type ColorSpec,
  type DyeName,
} from './palette';

export type Rgb = [red: number, green: number, blue: number];
export type BlockKind = 'air' | 'solid' | 'water' | 'overlay';
export type Tint = 'none' | 'grass' | 'foliage';

export interface BlockLook {
  name: string;
  kind: BlockKind;
  rgb: Rgb;
  tint: Tint;
  alpha: number;
  guessed: boolean;
}

interface Paint {
  rgb: Rgb;
  tint: Tint;
}

export const parseHex = (hex: string): Rgb => {
  const value = Number.parseInt(hex, 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
};

const mix = (from: Rgb, to: Rgb, amount: number): Rgb => [
  from[0] + (to[0] - from[0]) * amount,
  from[1] + (to[1] - from[1]) * amount,
  from[2] + (to[2] - from[2]) * amount,
];

const parsePaint = (spec: ColorSpec): Paint => {
  const [prefix, hex] = spec.split(':');
  return hex === undefined
    ? { rgb: parseHex(spec), tint: 'none' }
    : { rgb: parseHex(hex), tint: prefix as Tint };
};

const plain = (rgb: Rgb): Paint => ({ rgb, tint: 'none' });

const INVISIBLE = new Set([
  'air',
  'cave_air',
  'void_air',
  'barrier',
  'light',
  'structure_void',
  'moving_piston',
]);
const WATERY =
  /^(water|flowing_water|kelp|kelp_plant|seagrass|tall_seagrass|bubble_column)$|_coral(_wall)?(_fan)?$/;
const SHAPE =
  /_(stairs|slab|double_slab|wall|pillar|button|pressure_plate|trapdoor|door|fence_gate|fence|wall_hanging_sign|hanging_sign|wall_sign|sign|shelf|hyphae|stem|wood|log|planks|block)$/;
const THIN =
  /_(button|pressure_plate|wall_hanging_sign|hanging_sign|wall_sign|sign|fence|fence_gate|door)$|_bars$|_chain$|_lantern$|_rod$/;
const COATING = /^(waxed|infested)_/;
const FINISH = /^(waxed|infested|polished|chiseled|cut|smooth|cracked|stripped|chipped|damaged)_/;
const MASONRY = /_(bricks?|tiles?)$/;
const DYED = new RegExp(`^(${Object.keys(DYES).join('|')})_(.+)$`);
const DYED_SHAPES =
  /^(wool|carpet|concrete|concrete_powder|glazed_terracotta|bed|shulker_box|candle|candle_cake|banner|wall_banner|harness|(wool|concrete)_(stairs|slab))$/;
const WOODEN = new RegExp(`^(stripped_)?(${Object.keys(WOODS).join('|')})_(.+)$`);
const ORE = new RegExp(`^(?:(deepslate|nether)_)?(${Object.keys(ORES).join('|')})_ore$`);
const COPPER =
  /^(exposed_|weathered_|oxidized_)?(cut_copper|chiseled_copper|copper_\w+|copper)(_\w+)?$/;

const PATTERN_OVERLAYS: [pattern: RegExp, color: ColorSpec, alpha: number][] = [
  [/^potted_/, '6d7a3c', 0.6],
  [/torch$/, 'f5c452', 0.7],
  [/(_head|_skull)$/, '9a9288', 0.7],
  [/_sapling$/, '5e8436', 0.5],
  [/amethyst_bud$/, 'a57fd3', 0.6],
  [/^candle_cake$/, 'e0c79a', 0.6],
  [/^iron_(door|trapdoor)$|_weighted_pressure_plate$/, 'c8c8c8', 0.8],
];

const KEYWORDS: [pattern: RegExp, color: ColorSpec][] = [
  [/leaves/, 'foliage:a6a6a6'],
  [/(log|wood|planks|sign)/, '8d6d42'],
  [/(grass|moss|fern|vine|plant|sapling|bush)/, 'grass:a8a8a8'],
  [/deepslate/, '53535a'],
  [/sand/, 'dfd2a2'],
  [/(dirt|mud|soil|root)/, '7f5d42'],
  [/snow/, 'f3f8fa'],
  [/ice/, '9dbfee'],
  [/copper/, 'c06d50'],
  [/(nether|crimson)/, '6b2f2f'],
  [/(lava|magma)/, 'e2661c'],
  [/(stone|brick|ore|tile|rock|slate)/, '7f7f82'],
  [/gold/, 'f3cf40'],
  [/iron/, 'dcdcdc'],
];

const UNKNOWN_BASE: Rgb = [128, 124, 118];
const UNKNOWN_SHADES: Rgb[] = [
  [150, 120, 96],
  [110, 130, 118],
  [120, 118, 140],
];

const dyedPaint = (name: string): Paint | undefined => {
  const match = DYED.exec(name);
  if (!match) return undefined;
  const dye = match[1] as DyeName;
  const shape = match[2]!;
  if (shape === 'terracotta') return plain(parseHex(TERRACOTTA[dye]));
  if (!DYED_SHAPES.test(shape)) return undefined;
  const color = parseHex(DYES[dye]);
  return plain(shape === 'concrete_powder' ? mix(color, [255, 255, 255], 0.12) : color);
};

const leavesPaint = (name: string): Paint | undefined => {
  if (!name.endsWith('_leaves')) return undefined;
  return parsePaint(LEAVES[name.slice(0, -'_leaves'.length)] ?? 'foliage:a6a6a6');
};

const woodPaint = (name: string): Paint | undefined => {
  const match = WOODEN.exec(name);
  if (!match || !SHAPE.test(`_${match[3]}`)) return undefined;
  const wood = WOODS[match[2]!]!;
  const planks = parseHex(wood.planks);
  if (match[1]) return plain(mix(planks, [0, 0, 0], 0.03));
  switch (match[3]) {
    case 'log':
    case 'stem':
      return plain(mix(parseHex(wood.bark), planks, 0.35));
    case 'wood':
    case 'hyphae':
      return plain(parseHex(wood.bark));
    default:
      return plain(planks);
  }
};

const orePaint = (name: string): Paint | undefined => {
  const match = ORE.exec(name);
  if (!match) return undefined;
  const host = { nether: 'netherrack', deepslate: 'deepslate' }[match[1] ?? ''] ?? 'stone';
  return plain(mix(parseHex(SOLID_COLORS[host]!), parseHex(ORES[match[2]!]!), 0.25));
};

const copperPaint = (name: string): Paint | undefined => {
  const match = COPPER.exec(name);
  return match ? parsePaint(SOLID_COLORS[`${match[1] ?? ''}copper`]!) : undefined;
};

const exactPaint = (name: string): Paint | undefined => {
  const listed = SOLID_COLORS[name];
  if (listed !== undefined) return parsePaint(listed);
  if (/^dead_.*coral_block$/.test(name)) return plain(parseHex('857d79'));
  return (
    dyedPaint(name) ?? leavesPaint(name) ?? woodPaint(name) ?? orePaint(name) ?? copperPaint(name)
  );
};

const simplify = (name: string): string => {
  for (const pattern of [FINISH, SHAPE, MASONRY]) {
    const shorter = name.replace(pattern, '');
    if (shorter !== name) return shorter;
  }
  return name;
};

const derivedPaint = (name: string): Paint | undefined => {
  let current = name.replace(COATING, '');
  for (;;) {
    for (const suffix of ['', 's', '_block', '_planks']) {
      const paint = exactPaint(current + suffix);
      if (paint) return paint;
    }
    const shorter = simplify(current);
    if (shorter === current) return undefined;
    current = shorter;
  }
};

const guessPaint = (name: string): Paint => {
  const keyword = KEYWORDS.find(([pattern]) => pattern.test(name));
  if (keyword) return parsePaint(keyword[1]);
  const hash = [...name].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
  return plain(mix(UNKNOWN_BASE, UNKNOWN_SHADES[hash % UNKNOWN_SHADES.length]!, 0.6));
};

const overlayPaint = (name: string): { paint: Paint; alpha: number } | undefined => {
  const listed = OVERLAY_COLORS[name];
  if (listed) return { paint: parsePaint(listed[0]), alpha: listed[1] };
  const glass = /^(.+)_stained_glass(_pane)?$/.exec(name);
  if (glass && glass[1]! in DYES)
    return { paint: parsePaint(DYES[glass[1] as DyeName]), alpha: 0.62 };
  const pattern = PATTERN_OVERLAYS.find(([test]) => test.test(name));
  return pattern && { paint: parsePaint(pattern[1]), alpha: pattern[2] };
};

export const describeBlock = (fullName: string): BlockLook => {
  const name = fullName.replace(/^minecraft:/, '');
  const look = (kind: BlockKind, paint: Paint, alpha = 1, guessed = false): BlockLook => ({
    name: fullName,
    kind,
    ...paint,
    alpha,
    guessed,
  });
  if (INVISIBLE.has(name)) return look('air', plain([0, 0, 0]));
  if (WATERY.test(name)) return look('water', plain([0, 0, 0]));
  const overlay = overlayPaint(name);
  if (overlay) return look('overlay', overlay.paint, overlay.alpha);
  const paint = derivedPaint(name);
  if (!paint) return look('solid', guessPaint(name), 1, true);
  return THIN.test(name) ? look('overlay', paint, 0.75) : look('solid', paint);
};

export class BlockRegistry {
  readonly looks: BlockLook[] = [describeBlock('minecraft:air')];
  readonly kinds: BlockKind[] = ['air'];
  private readonly ids = new Map<string, number>([['minecraft:air', 0]]);

  id(name: string): number {
    const known = this.ids.get(name);
    if (known !== undefined) return known;
    const look = describeBlock(name);
    const id = this.looks.push(look) - 1;
    this.kinds.push(look.kind);
    this.ids.set(name, id);
    return id;
  }
}
