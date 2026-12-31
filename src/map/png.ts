import { promisify } from 'node:util';
import { crc32, deflate, inflate } from 'node:zlib';
import type { Rgb } from './blocks';

export interface Picture {
  width: number;
  height: number;
  rgb: Uint8ClampedArray;
}

export interface PngOptions {
  note?: string;
  transparent?: Rgb;
}

const deflateAsync = promisify(deflate);
const inflateAsync = promisify(inflate);

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = 3;
const TRUECOLOR = 2;
const FILTER_SUB = 1;
const FILTER_UP = 2;
const FILTER_PAETH = 4;
const NOTE_KEYWORD = 'worldstead\0';
const COMPRESSION_LEVEL = 4;
export const NOTE_SEARCH_LENGTH = 1024;

const paeth = (left: number, up: number, corner: number): number => {
  const estimate = left + up - corner;
  const byLeft = Math.abs(estimate - left);
  const byUp = Math.abs(estimate - up);
  const byCorner = Math.abs(estimate - corner);
  if (byLeft <= byUp && byLeft <= byCorner) return left;
  return byUp <= byCorner ? up : corner;
};

const filterRows = ({ width, height, rgb }: Picture): Buffer => {
  const stride = width * CHANNELS;
  const output = Buffer.allocUnsafe((stride + 1) * height);
  const candidate = (type: number) => ({ type, cost: 0, row: Buffer.alloc(stride) });
  const sub = candidate(FILTER_SUB);
  const up = candidate(FILTER_UP);
  const best = candidate(FILTER_PAETH);
  const cost = (value: number): number => (value < 128 ? value : 256 - value);

  for (let y = 0; y < height; y++) {
    const start = y * stride;
    sub.cost = up.cost = best.cost = 0;
    for (let x = 0; x < stride; x++) {
      const at = start + x;
      const value = rgb[at]!;
      const left = x >= CHANNELS ? rgb[at - CHANNELS]! : 0;
      const above = y > 0 ? rgb[at - stride]! : 0;
      const corner = x >= CHANNELS && y > 0 ? rgb[at - stride - CHANNELS]! : 0;
      const bySub = (value - left) & 255;
      const byUp = (value - above) & 255;
      const byPaeth = (value - paeth(left, above, corner)) & 255;
      sub.row[x] = bySub;
      up.row[x] = byUp;
      best.row[x] = byPaeth;
      sub.cost += cost(bySub);
      up.cost += cost(byUp);
      best.cost += cost(byPaeth);
    }
    const chosen = [sub, up, best].reduce((a, b) => (b.cost < a.cost ? b : a));
    const target = y * (stride + 1);
    output[target] = chosen.type;
    chosen.row.copy(output, target + 1);
  }
  return output;
};

const chunk = (type: string, data: Buffer): Buffer => {
  const output = Buffer.allocUnsafe(data.length + 12);
  output.writeUInt32BE(data.length, 0);
  output.write(type, 4, 'latin1');
  data.copy(output, 8);
  output.writeUInt32BE(crc32(output.subarray(4, 8 + data.length)), 8 + data.length);
  return output;
};

export const encodePng = async (picture: Picture, options: PngOptions = {}): Promise<Buffer> => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(picture.width, 0);
  header.writeUInt32BE(picture.height, 4);
  header[8] = 8;
  header[9] = TRUECOLOR;
  const { transparent, note } = options;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    ...(note === undefined ? [] : [chunk('tEXt', Buffer.from(NOTE_KEYWORD + note, 'latin1'))]),
    ...(transparent ? [chunk('tRNS', Buffer.from(transparent.flatMap(value => [0, value])))] : []),
    chunk('IDAT', await deflateAsync(filterRows(picture), { level: COMPRESSION_LEVEL })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

function* chunksOf(bytes: Buffer): Generator<{ type: string; data: Buffer }> {
  for (let at = SIGNATURE.length; at + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    yield {
      type: bytes.toString('latin1', at + 4, at + 8),
      data: bytes.subarray(at + 8, at + 8 + length),
    };
    at += length + 12;
  }
}

const isPng = (bytes: Buffer): boolean => bytes.subarray(0, SIGNATURE.length).equals(SIGNATURE);

export const readPngNote = (bytes: Buffer): string | null => {
  if (!isPng(bytes)) return null;
  for (const { type, data } of chunksOf(bytes)) {
    if (type === 'IDAT') return null;
    const text = data.toString('latin1');
    if (type === 'tEXt' && text.startsWith(NOTE_KEYWORD)) return text.slice(NOTE_KEYWORD.length);
  }
  return null;
};

export const decodePng = async (bytes: Buffer): Promise<Picture> => {
  if (!isPng(bytes)) throw new Error('not a png');
  const parts = [...chunksOf(bytes)];
  const header = parts.find(part => part.type === 'IHDR')?.data;
  if (!header || header[8] !== 8 || header[9] !== TRUECOLOR || header[12] !== 0)
    throw new Error('unsupported png');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const stride = width * CHANNELS;
  const rows = await inflateAsync(
    Buffer.concat(parts.filter(part => part.type === 'IDAT').map(part => part.data)),
  );
  if (rows.length !== (stride + 1) * height) throw new Error('png data is truncated');

  const rgb = new Uint8ClampedArray(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = rows[y * (stride + 1)]!;
    const source = y * (stride + 1) + 1;
    const start = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= CHANNELS ? rgb[start + x - CHANNELS]! : 0;
      const above = y > 0 ? rgb[start + x - stride]! : 0;
      const corner = x >= CHANNELS && y > 0 ? rgb[start + x - stride - CHANNELS]! : 0;
      let prediction = 0;
      if (filter === FILTER_SUB) prediction = left;
      else if (filter === FILTER_UP) prediction = above;
      else if (filter === FILTER_PAETH) prediction = paeth(left, above, corner);
      rgb[start + x] = (rows[source + x]! + prediction) & 255;
    }
  }
  return { width, height, rgb };
};
