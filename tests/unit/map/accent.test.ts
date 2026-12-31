import { expect, it } from 'vitest';
import { contrast, pickAccent } from '../../../src/map/accent';
import { parseHex, type Rgb } from '../../../src/map/blocks';
import type { Picture } from '../../../src/map/png';

const flat = (color: Rgb, width = 40, height = 40): Picture => {
  const rgb = new Uint8ClampedArray(width * height * 3);
  for (let at = 0; at < rgb.length; at += 3) rgb.set(color, at);
  return { width, height, rgb };
};

const BACKGROUND = parseHex('10150f');
const accentOf = (picture: Picture): Rgb => parseHex(pickAccent(picture).slice(1));

it('stays readable on the dark background for any scene', () => {
  for (let red = 0; red <= 255; red += 51)
    for (let green = 0; green <= 255; green += 51)
      for (let blue = 0; blue <= 255; blue += 51) {
        const accent = accentOf(flat([red, green, blue]));
        expect(contrast(accent, BACKGROUND)).toBeGreaterThanOrEqual(4.5);
        expect(Math.max(...accent) - Math.min(...accent)).toBeGreaterThan(40);
      }
});

it('keeps the hue of the scene', () => {
  const [red, green, blue] = accentOf(flat([40, 70, 150]));
  expect(blue).toBeGreaterThan(green);
  expect(green).toBeGreaterThan(red);
  const lava = accentOf(flat([180, 80, 20]));
  expect(lava[0]).toBeGreaterThan(lava[1]);
  expect(lava[1]).toBeGreaterThan(lava[2]);
});
