import { writeFileAtomic } from '@lib/files';
import { AppError } from '@shared/errors';
import { pickAccent } from './accent';
import { digest } from './cacheFolder';
import { encodePng, type Picture } from './png';
import { MIN_ZOOM, TILE_SIZE, type CoverOptions, type CoverResult } from './protocol';
import { framedArea, keepReadableParts, paintFraming, VOID_COLOR, type Framing } from './shade';
import type { Terrain } from './terrain';
import { blankPicture, readNote, readPicture, RENDER_VERSION, type TilePyramid } from './tiles';
import { isTooSparse } from './view';

interface CoverNote extends Framing {
  signature: string;
  accent: string;
}

const MIN_SCALE = 2 ** MIN_ZOOM;
const MAX_SCALE = 16;

const parseNote = (note: string | null): CoverNote | null =>
  note === null ? null : (JSON.parse(note) as CoverNote);

const isBlank = ({ rgb }: Picture): boolean => {
  for (let at = 0; at < rgb.length; at++) if (rgb[at] !== VOID_COLOR[at % 3]) return false;
  return true;
};

const pasteTile = (canvas: Picture, tile: Picture, offsetX: number, offsetZ: number): void => {
  const from = Math.max(0, -offsetX);
  const to = Math.min(TILE_SIZE, canvas.width - offsetX);
  const lastRow = Math.min(TILE_SIZE, canvas.height - offsetZ);
  for (let row = Math.max(0, -offsetZ); row < lastRow; row++) {
    const source = row * TILE_SIZE;
    canvas.rgb.set(
      tile.rgb.subarray((source + from) * 3, (source + to) * 3),
      ((row + offsetZ) * canvas.width + offsetX + from) * 3,
    );
  }
};

const drawTiles = async (
  pyramid: TilePyramid,
  zoom: number,
  left: number,
  top: number,
  canvas: Picture,
): Promise<void> => {
  for (let z = Math.floor(top / TILE_SIZE); z * TILE_SIZE < top + canvas.height; z++)
    for (let x = Math.floor(left / TILE_SIZE); x * TILE_SIZE < left + canvas.width; x++) {
      const { stale } = await pyramid.tile(zoom, x, z, false);
      for (const region of stale) await pyramid.tile(region.zoom, region.x, region.z, true);
      const { file } = await pyramid.tile(zoom, x, z, true);
      const tile = file === null ? null : await readPicture(file);
      if (tile) pasteTile(canvas, tile, x * TILE_SIZE - left, z * TILE_SIZE - top);
    }
};

const shrink = (source: Picture, width: number, height: number, ratio: number): Picture => {
  const rgb = new Uint8ClampedArray(width * height * 3);
  const overlap = (pixel: number, cell: number): number =>
    Math.min((pixel + 1) * ratio, cell + 1) - Math.max(pixel * ratio, cell);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let sourceY = Math.floor(y * ratio); sourceY < (y + 1) * ratio; sourceY++)
        for (let sourceX = Math.floor(x * ratio); sourceX < (x + 1) * ratio; sourceX++) {
          const weight = overlap(x, sourceX) * overlap(y, sourceY);
          const at = (sourceY * source.width + sourceX) * 3;
          for (let channel = 0; channel < 3; channel++)
            sum[channel]! += source.rgb[at + channel]! * weight;
        }
      const to = (y * width + x) * 3;
      for (let channel = 0; channel < 3; channel++) rgb[to + channel] = sum[channel]! / ratio ** 2;
    }
  return { width, height, rgb };
};

const paintFromTiles = async (
  pyramid: TilePyramid,
  { width, height }: CoverOptions,
  { x, z, scale }: Framing,
): Promise<Picture> => {
  const zoom = Math.ceil(Math.log2(scale));
  const pixelsPerBlock = 2 ** zoom;
  const ratio = pixelsPerBlock / scale;
  const canvas = blankPicture(Math.ceil(width * ratio), Math.ceil(height * ratio));
  const left = Math.round(x * pixelsPerBlock - (width * ratio) / 2);
  const top = Math.round(z * pixelsPerBlock - (height * ratio) / 2);
  await drawTiles(pyramid, zoom, left, top, canvas);
  return ratio === 1 ? canvas : shrink(canvas, width, height, ratio);
};

export const renderCover = async (
  terrain: Terrain,
  pyramid: TilePyramid,
  worldSignature: string,
  options: CoverOptions,
  autoFraming: () => Promise<Framing | undefined>,
): Promise<CoverResult> => {
  const { file, width, height } = options;
  const signature = digest(
    String(RENDER_VERSION),
    worldSignature,
    JSON.stringify([width, height, options.framing ?? null]),
  );
  const previous = parseNote(await readNote(file));
  if (previous?.signature === signature)
    return { file, accent: previous.accent, x: previous.x, z: previous.z, scale: previous.scale };

  const framing = options.framing ?? (await autoFraming());
  if (!framing || (!options.framing && isTooSparse(framing, options)))
    throw new AppError('map-no-terrain');
  const { x, z } = framing;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, framing.scale));

  const picture =
    scale < 1
      ? await paintFromTiles(pyramid, options, { x, z, scale })
      : await paintFraming(terrain, width, height, { x, z, scale });
  const sameFraming = previous?.x === x && previous.z === z && previous.scale === scale;
  if (terrain.unreadable.size > 0 && scale >= 1 && sameFraming)
    keepReadableParts(
      terrain,
      framedArea(width, height, { x, z, scale }),
      scale,
      picture,
      await readPicture(file),
    );
  if (isBlank(picture)) throw new AppError('map-no-terrain');

  const accent = pickAccent(picture);
  const note: CoverNote = { signature, accent, x, z, scale };
  await writeFileAtomic(file, await encodePng(picture, { note: JSON.stringify(note) }));
  return { file, accent, x, z, scale };
};
