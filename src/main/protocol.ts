import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol } from 'electron';
import { z } from 'zod';
import { MAX_ZOOM, MIN_ZOOM } from '../map/protocol';

export interface AssetSources {
  cover: (id: string, thumbnail: boolean) => string;
  tile: (request: TileRequest, signal: AbortSignal) => Promise<string | null>;
  face: (uuid: string) => Promise<string | null>;
}

const tileSchema = z.tuple([
  z.string(),
  z.enum(['overworld', 'nether', 'end']),
  z.coerce.number().int().min(MIN_ZOOM).max(MAX_ZOOM),
  z.coerce.number().int(),
  z.coerce.number().int(),
]);

export interface TileRequest {
  id: string;
  dimension: 'overworld' | 'nether' | 'end';
  zoom: number;
  x: number;
  z: number;
}

const POLICY = [
  "default-src 'self'",
  "img-src 'self' worldstead: data: https://cdn.modrinth.com",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const BLANK_TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const missing = (): Response => new Response(null, { status: 404 });

const serveFile = async (path: string, headers: Record<string, string>): Promise<Response> => {
  const file = await net.fetch(pathToFileURL(path).toString()).catch(() => null);
  if (!file?.ok) return missing();
  const merged = new Headers(file.headers);
  for (const [name, value] of Object.entries(headers)) merged.set(name, value);
  return new Response(file.body, { status: 200, headers: merged });
};

export const declareScheme = (): void => {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'worldstead',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ]);
};

export const serveAssets = (rendererDirectory: string, sources: AssetSources): void => {
  const immutable = { 'Cache-Control': 'max-age=31536000, immutable' };
  const root = normalize(rendererDirectory);

  protocol.handle('worldstead', async request => {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    try {
      switch (url.host) {
        case 'app': {
          const path = normalize(join(root, ...parts));
          return path.startsWith(root + sep)
            ? await serveFile(path, { 'Content-Security-Policy': POLICY })
            : missing();
        }
        case 'cover':
          return await serveFile(
            sources.cover(parts[0] ?? '', url.searchParams.has('small')),
            immutable,
          );
        case 'face': {
          const file = await sources.face(parts[0] ?? '');
          return file ? await serveFile(file, { 'Cache-Control': 'no-cache' }) : missing();
        }
        case 'tile': {
          const parsed = tileSchema.safeParse(parts);
          if (!parsed.success) return missing();
          const [id, dimension, zoom, x, z] = parsed.data;
          const file = await sources.tile({ id, dimension, zoom, x, z }, request.signal);
          return file
            ? await serveFile(file, immutable)
            : new Response(BLANK_TILE, {
                headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' },
              });
        }
        default:
          return missing();
      }
    } catch {
      return missing();
    }
  });
};
