import type { Rgb } from './blocks';
import type { Picture } from './png';
import { VOID_COLOR } from './shade';

interface Lch {
  lightness: number;
  chroma: number;
  hue: number;
}

const MINIMUM_CONTRAST = 4.5;
const HUE_BINS = 36;
const SAMPLE_STEP = 5;
const NEUTRAL_CHROMA = 0.03;
const LIGHTNESS_RANGE = [0.72, 0.86] as const;
const CHROMA_RANGE = [0.09, 0.16] as const;
const FALLBACK_HUE = 2.4;
const STEP = 0.01;

const toLinear = (channel: number): number => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (value: number): number =>
  255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

const toLch = ([red, green, blue]: Rgb): Lch => {
  const r = toLinear(red);
  const g = toLinear(green);
  const b = toLinear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    chroma: Math.hypot(a, bAxis),
    hue: Math.atan2(bAxis, a),
  };
};

const toRgb = ({ lightness, chroma, hue }: Lch): Rgb => {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};

const luminance = ([red, green, blue]: Rgb): number =>
  0.2126 * toLinear(red) + 0.7152 * toLinear(green) + 0.0722 * toLinear(blue);

export const contrast = (a: Rgb, b: Rgb): number => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const inGamut = (color: Rgb): boolean => color.every(value => value >= -0.5 && value <= 255.5);

const clamp = (value: number, [low, high]: readonly [number, number]): number =>
  Math.min(high, Math.max(low, value));

const readable = (color: Lch): Rgb => {
  let { lightness, chroma } = color;
  for (;;) {
    const candidate = toRgb({ lightness, chroma, hue: color.hue });
    if (!inGamut(candidate)) {
      chroma -= STEP;
      continue;
    }
    const rounded = candidate.map(value => Math.round(clamp(value, [0, 255]))) as Rgb;
    if (contrast(rounded, VOID_COLOR) >= MINIMUM_CONTRAST) return rounded;
    lightness += STEP;
  }
};

const dominantColor = ({ rgb }: Picture): Lch => {
  const bins = Array.from({ length: HUE_BINS }, () => ({ weight: 0, a: 0, b: 0, lightness: 0 }));
  for (let at = 0; at + 2 < rgb.length; at += SAMPLE_STEP * 3) {
    const { lightness, chroma, hue } = toLch([rgb[at]!, rgb[at + 1]!, rgb[at + 2]!]);
    if (chroma < NEUTRAL_CHROMA) continue;
    const bin = bins[Math.floor(((hue + Math.PI) / (2 * Math.PI)) * HUE_BINS) % HUE_BINS]!;
    bin.weight += chroma;
    bin.a += chroma * chroma * Math.cos(hue);
    bin.b += chroma * chroma * Math.sin(hue);
    bin.lightness += chroma * lightness;
  }
  const spread = bins.map((bin, index) => {
    const before = bins[(index + HUE_BINS - 1) % HUE_BINS]!;
    const after = bins[(index + 1) % HUE_BINS]!;
    return {
      weight: before.weight + bin.weight + after.weight,
      a: before.a + bin.a + after.a,
      b: before.b + bin.b + after.b,
      lightness: before.lightness + bin.lightness + after.lightness,
    };
  });
  const best = spread.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight === 0) return { lightness: 0, chroma: 0, hue: FALLBACK_HUE };
  return {
    lightness: best.lightness / best.weight,
    chroma: Math.hypot(best.a, best.b) / best.weight,
    hue: Math.atan2(best.b, best.a),
  };
};

export const pickAccent = (picture: Picture): string => {
  const { lightness, chroma, hue } = dominantColor(picture);
  const color = readable({
    lightness: clamp(lightness, LIGHTNESS_RANGE),
    chroma: clamp(chroma * 1.2, CHROMA_RANGE),
    hue,
  });
  return `#${color.map(value => value.toString(16).padStart(2, '0')).join('')}`;
};
