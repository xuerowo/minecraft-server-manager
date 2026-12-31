import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

export const digest = (...parts: (string | Buffer)[]): string => {
  const hash = createHash('sha1');
  for (const part of parts) hash.update(part).update('\0');
  return hash.digest('hex');
};

export const worldCacheFolder = (cacheDir: string, worldDir: string): string =>
  join(cacheDir, digest(resolve(worldDir).toLowerCase()).slice(0, 16));
