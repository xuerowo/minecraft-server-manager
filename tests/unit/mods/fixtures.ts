import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import type { Readable } from 'node:stream';
import { onTestFinished } from 'vitest';
import { ZipFile } from 'yazl';
import type { ModsContext, ModServerKind, PlannedFile } from '@lib/mods';

export const jar = async (files: Record<string, string | Buffer | object>): Promise<Buffer> => {
  const zip = new ZipFile();
  for (const [name, content] of Object.entries(files)) {
    const data =
      typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content);
    zip.addBuffer(Buffer.from(data), name);
  }
  zip.end();
  return buffer(zip.outputStream as Readable);
};

export const fabricJar = (id: string, extra: object = {}): Promise<Buffer> =>
  jar({ 'fabric.mod.json': { schemaVersion: 1, id, version: '1.0.0', name: id, ...extra } });

export const createContext = async (
  kind: ModServerKind,
  version: string,
  files: Record<string, Buffer | string> = {},
): Promise<ModsContext> => {
  const serverDir = await mkdtemp(join(tmpdir(), 'worldstead-mods-'));
  onTestFinished(() => rm(serverDir, { recursive: true, force: true, maxRetries: 10 }));
  const folder = join(serverDir, kind === 'fabric' ? 'mods' : 'plugins');
  await mkdir(folder);
  for (const [name, content] of Object.entries(files)) await writeFile(join(folder, name), content);
  return { serverDir, kind, version };
};

export const snapshot = async (root: string): Promise<Record<string, string>> => {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name));
  return Object.fromEntries(
    await Promise.all(
      files.sort().map(async file => [
        file.slice(root.length + 1).replaceAll('\\', '/'),
        createHash('sha1')
          .update(await readFile(file))
          .digest('hex'),
      ]),
    ),
  ) as Record<string, string>;
};

export const sha512 = (content: Buffer): string =>
  createHash('sha512').update(content).digest('hex');

export const planned = (
  url: string,
  file: string,
  content: Buffer,
  extra: Partial<PlannedFile> = {},
): PlannedFile => ({
  projectId: file,
  versionId: file,
  title: file,
  version: '1.0.0',
  file,
  size: content.length,
  dependency: false,
  clientNeeded: false,
  url,
  sha512: sha512(content),
  ...extra,
});
