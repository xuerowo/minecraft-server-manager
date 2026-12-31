import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import { FACE_RETRY_MS, isAccountId } from '@shared/ipc';
import { writeFileAtomic } from './files';
import { fetchBytes, type RequestOptions } from './http';

const PROFILE_URL = 'https://sessionserver.mojang.com/session/minecraft/profile/';
const TEXTURE = /^https?:\/\/(textures\.minecraft\.net\/texture\/[0-9a-f]+)$/i;
const MAX_BYTES = 1024 * 1024;
const KEEP_MS = 24 * 60 * 60_000;
const ABSENT_MS = 60 * 60_000;
const DEADLINE_MS = 20_000;
const MAX_ACTIVE = 4;

const FACE = 8;
const SKIN_WIDTH = 64;
const LEGACY_HEIGHT = 32;
const HAT_LEFT = 40;
const CHANNELS = 4;

export interface Bitmap {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export interface PictureCodec {
  decode: (png: Buffer) => Bitmap;
  encode: (bitmap: Bitmap) => Buffer;
}

const profileSchema = z.object({
  properties: z.array(z.object({ name: z.string(), value: z.string() })),
});

const texturesSchema = z.object({
  textures: z.object({ SKIN: z.object({ url: z.string() }).optional() }),
});

const isSolidLegacy = ({ width, height, pixels }: Bitmap): boolean => {
  if (height !== LEGACY_HEIGHT) return false;
  for (let y = 0; y < height; y++)
    for (let x = width / 2; x < width; x++)
      if (pixels[(y * width + x) * CHANNELS + 3]! < 128) return false;
  return true;
};

export const composeFace = (skin: Bitmap): Bitmap => {
  const { width, height, pixels } = skin;
  if (width !== SKIN_WIDTH || ![LEGACY_HEIGHT, SKIN_WIDTH].includes(height))
    throw new Error('unsupported skin size');
  const hatless = isSolidLegacy(skin);
  const face = new Uint8Array(FACE * FACE * CHANNELS);
  for (let y = 0; y < FACE; y++)
    for (let x = 0; x < FACE; x++) {
      const base = ((FACE + y) * width + FACE + x) * CHANNELS;
      const hat = ((FACE + y) * width + HAT_LEFT + x) * CHANNELS;
      const covered = hatless ? 0 : pixels[hat + 3]!;
      const target = (y * FACE + x) * CHANNELS;
      for (let channel = 0; channel < 3; channel++)
        face[target + channel] = Math.min(
          255,
          (hatless ? 0 : pixels[hat + channel]!) +
            Math.round((pixels[base + channel]! * (255 - covered)) / 255),
        );
      face[target + 3] = 255;
    }
  return { width: FACE, height: FACE, pixels: face };
};

const findSkin = async (id: string, options: RequestOptions): Promise<string | null> => {
  const answer = await fetchBytes(PROFILE_URL + id.replaceAll('-', ''), MAX_BYTES, options);
  if (answer.length === 0) return null;
  const { properties } = profileSchema.parse(JSON.parse(answer.toString('utf8')));
  const encoded = properties.find(property => property.name === 'textures')?.value;
  if (encoded === undefined) return null;
  const { textures } = texturesSchema.parse(
    JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')),
  );
  if (!textures.SKIN) return null;
  const [, address] = TEXTURE.exec(textures.SKIN.url) ?? [];
  if (address === undefined) throw new Error('unexpected skin address');
  return `https://${address}`;
};

const isOutage = (error: unknown): boolean => {
  if (!(error instanceof AppError)) return false;
  const status = Number(error.params.status);
  return error.code === 'offline' || status === 429 || status >= 500;
};

export class FaceStore {
  private readonly pending = new Map<string, Promise<string | null>>();
  private readonly absentUntil = new Map<string, number>();
  private pausedUntil = 0;
  private readonly waiting: (() => void)[] = [];
  private active = 0;

  constructor(
    private readonly directory: string,
    private readonly codec: PictureCodec,
  ) {}

  async file(uuid: string): Promise<string | null> {
    if (!isAccountId(uuid)) return null;
    const id = uuid.toLowerCase();
    const path = join(this.directory, `${id}.png`);
    const saved = await stat(path).catch(() => null);
    if (!saved) return this.refresh(id, path);
    if (Date.now() - saved.mtimeMs > KEEP_MS) void this.refresh(id, path);
    return path;
  }

  private refresh(id: string, path: string): Promise<string | null> {
    const known = this.pending.get(id);
    if (known) return known;
    const work = this.takeTurn(() => this.download(id, path)).finally(() =>
      this.pending.delete(id),
    );
    this.pending.set(id, work);
    return work;
  }

  private async takeTurn<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_ACTIVE) await new Promise<void>(resolve => this.waiting.push(resolve));
    else this.active++;
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }

  private async download(id: string, path: string): Promise<string | null> {
    const now = Date.now();
    if (now < this.pausedUntil || now < (this.absentUntil.get(id) ?? 0)) return null;
    const options = { signal: AbortSignal.timeout(DEADLINE_MS), redirect: 'error' } as const;
    try {
      const skin = await findSkin(id, options);
      if (skin === null) {
        this.absentUntil.set(id, now + ABSENT_MS);
        await rm(path, { force: true });
        return null;
      }
      const face = composeFace(this.codec.decode(await fetchBytes(skin, MAX_BYTES, options)));
      await writeFileAtomic(path, this.codec.encode(face));
      return path;
    } catch (error) {
      const again = Date.now() + FACE_RETRY_MS;
      if (isOutage(error)) this.pausedUntil = again;
      else this.absentUntil.set(id, options.signal.aborted ? again : now + ABSENT_MS);
      return null;
    }
  }
}
