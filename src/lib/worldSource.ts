import { cp, readFile, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { AppError } from '@shared/errors';
import { exists, freeSpace, listFiles } from './files';
import { parseLevel, type LevelInfo } from './world/level';
import { assertSafeName, withZip } from './zip';

const SPARE_BYTES = 500 * 1024 * 1024;
const FILE_LIMIT = 400_000;
const COMPANIONS = ['_nether', '_the_end'];

export interface WorldCandidate {
  root: string;
  label: string;
  level: LevelInfo;
  size: number;
  hasDatapacks: boolean;
  hasResourcePack: boolean;
}

interface SourceFile {
  path: string;
  size: number;
}

type ReadSource = (path: string) => Promise<Buffer | null>;

const isIgnored = (path: string): boolean =>
  /(^|\/)(__MACOSX\/|\.DS_Store$|session\.lock$)/.test(path);

const under = (root: string, path: string): string | null =>
  root === '' ? path : path.startsWith(`${root}/`) ? path.slice(root.length + 1) : null;

const isCompanion = (root: string, roots: string[]): boolean =>
  COMPANIONS.some(suffix => root.endsWith(suffix) && roots.includes(root.slice(0, -suffix.length)));

const findCandidates = async (
  files: SourceFile[],
  read: ReadSource,
  fallback: string,
): Promise<WorldCandidate[]> => {
  const usable = files.filter(file => !isIgnored(file.path));
  const roots = usable
    .filter(file => /(^|\/)level\.dat$/.test(file.path))
    .map(file => file.path.split('/').slice(0, -1).join('/'));
  const found: WorldCandidate[] = [];
  for (const root of roots.filter(candidate => !isCompanion(candidate, roots))) {
    const bytes = await read(root === '' ? 'level.dat' : `${root}/level.dat`);
    if (!bytes) continue;
    let level: LevelInfo;
    try {
      level = parseLevel(bytes);
    } catch {
      continue;
    }
    const inside = usable.flatMap(file => {
      const path = under(root, file.path);
      return path === null ? [] : [{ path, size: file.size }];
    });
    found.push({
      root,
      label: basename(root) || fallback,
      level,
      size: inside.reduce((sum, file) => sum + file.size, 0),
      hasDatapacks: inside.some(file => /^datapacks\/[^/]+/.test(file.path)),
      hasResourcePack: inside.some(file => /^resources\.zip$/.test(file.path)),
    });
  }
  return found.sort((a, b) => b.size - a.size);
};

export const inspectWorldSource = async (path: string): Promise<WorldCandidate[]> => {
  const info = await stat(path).catch((error: unknown) => {
    throw new AppError('world-not-found', { name: basename(path) }, { cause: error });
  });
  const fallback = basename(path, info.isDirectory() ? '' : extname(path));
  const candidates = info.isDirectory()
    ? await findCandidates(await listFiles(path), name => readFile(join(path, name)), fallback)
    : await withZip(path, zip => {
        if (zip.entries.length > FILE_LIMIT)
          throw new AppError('archive-unsafe', { file: basename(path) });
        zip.entries.forEach(entry => assertSafeName(entry.name));
        const files = zip.entries.filter(entry => !entry.directory);
        return findCandidates(
          files.map(entry => ({ path: entry.name, size: entry.size })),
          name => zip.read(name),
          fallback,
        );
      });
  if (candidates.length === 0) throw new AppError('archive-no-world');
  return candidates;
};

export interface CopyWorldOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export const copyWorldInto = async (
  source: string,
  candidate: WorldCandidate,
  directory: string,
  worldName: string,
  options: CopyWorldOptions = {},
): Promise<void> => {
  if ((await freeSpace(directory)) < candidate.size + SPARE_BYTES) throw new AppError('disk-full');
  const folders: [string, string][] = [
    [candidate.root, worldName],
    ...(candidate.root === ''
      ? []
      : COMPANIONS.map((s): [string, string] => [candidate.root + s, worldName + s])),
  ];
  const rename = (path: string): string | null => {
    if (isIgnored(path)) return null;
    for (const [from, to] of folders) {
      const inside = under(from, path);
      if (inside) return `${to}/${inside}`;
    }
    return null;
  };
  if (!(await stat(source)).isDirectory()) {
    await withZip(source, zip =>
      zip.extract(directory, rename, options.onProgress, options.signal),
    );
    return;
  }
  for (const [from, to] of folders) {
    const origin = join(source, from);
    if (await exists(origin)) await copyTree(origin, join(directory, to), options);
  }
};

export const copyTree = async (
  from: string,
  to: string,
  options: CopyWorldOptions = {},
): Promise<void> => {
  const files = (await listFiles(from)).filter(file => !isIgnored(file.path));
  const total = files.reduce((sum, file) => sum + file.size, 0);
  let done = 0;
  for (const file of files) {
    if (options.signal?.aborted) throw new AppError('cancelled');
    await cp(join(from, file.path), join(to, file.path), { preserveTimestamps: true });
    options.onProgress?.((done += file.size), total);
  }
};
