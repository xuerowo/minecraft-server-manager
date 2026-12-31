import { cp, readFile, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { AppError } from '@shared/errors';
import { exists, freeSpace, listFiles } from './files';
import { parseLevel, type LevelInfo } from './world/level';
import { assertSafeName, withZip, type ZipReader } from './zip';

const SPARE_BYTES = 500 * 1024 * 1024;
const MAX_ENTRIES = 400_000;
const MAX_WORLDS = 100;
const MAX_ARCHIVE_BYTES = 200 * 1024 ** 3;
const MAX_LEVEL_BYTES = 16 * 1024 * 1024;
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

const parentsOf = (path: string): string[] => {
  const parts = path.split('/').slice(0, -1);
  return ['', ...parts.map((_part, index) => parts.slice(0, index + 1).join('/'))];
};

const companionsOf = (root: string): string[] =>
  root === '' ? [] : COMPANIONS.map(suffix => root + suffix);

const inside = (root: string, path: string): string =>
  root === '' ? path : path.slice(root.length + 1);

const withArchive = <T>(path: string, use: (zip: ZipReader) => Promise<T>): Promise<T> =>
  withZip(
    path,
    zip => {
      zip.entries.forEach(entry => assertSafeName(entry.name));
      if (zip.entries.reduce((sum, entry) => sum + entry.size, 0) > MAX_ARCHIVE_BYTES)
        throw new AppError('archive-too-large');
      return use(zip);
    },
    MAX_ENTRIES,
  );

const findCandidates = async (
  files: SourceFile[],
  read: ReadSource,
  fallback: string,
): Promise<WorldCandidate[]> => {
  const usable = files.filter(file => !isIgnored(file.path));
  const levels = new Map(
    usable
      .filter(file => /(^|\/)level\.dat$/.test(file.path))
      .map(file => [file.path.split('/').slice(0, -1).join('/'), file]),
  );
  const companions = new Set([...levels.keys()].flatMap(companionsOf));
  const roots = [...levels.keys()].filter(root => !companions.has(root));
  if (roots.length > MAX_WORLDS) throw new AppError('archive-too-large');

  const contents = new Map(
    roots.map(root => [root, { size: 0, hasDatapacks: false, hasResourcePack: false }]),
  );
  const owners = new Map(
    roots.flatMap(root => [root, ...companionsOf(root)].map(folder => [folder, root] as const)),
  );
  for (const file of usable) {
    for (const folder of parentsOf(file.path)) {
      const root = owners.get(folder);
      const content = root === undefined ? undefined : contents.get(root);
      if (!content) continue;
      content.size += file.size;
      if (!contents.has(folder)) continue;
      const path = inside(folder, file.path);
      content.hasDatapacks ||= /^datapacks\/[^/]+/.test(path);
      content.hasResourcePack ||= path === 'resources.zip';
    }
  }

  const found: WorldCandidate[] = [];
  for (const [root, content] of contents) {
    const file = levels.get(root);
    if (!file || file.size > MAX_LEVEL_BYTES) continue;
    const bytes = await read(file.path);
    if (!bytes) continue;
    try {
      found.push({
        root,
        label: basename(root) || fallback,
        level: parseLevel(bytes),
        ...content,
      });
    } catch {
      continue;
    }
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
    : await withArchive(path, zip =>
        findCandidates(
          zip.entries
            .filter(entry => !entry.directory)
            .map(entry => ({ path: entry.name, size: entry.size })),
          name => zip.read(name, MAX_LEVEL_BYTES),
          fallback,
        ),
      );
  if (candidates.length === 0) throw new AppError('archive-no-world');
  return candidates;
};

export interface CopyWorldOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

interface CopyJob {
  from: string;
  to: string;
  size: number;
}

const totalSize = (files: { size: number }[]): number =>
  files.reduce((sum, file) => sum + file.size, 0);

const assertRoom = async (directory: string, bytes: number): Promise<void> => {
  if ((await freeSpace(directory)) < bytes + SPARE_BYTES) throw new AppError('disk-full');
};

export const copyWorldInto = async (
  source: string,
  { root }: WorldCandidate,
  directory: string,
  worldName: string,
  options: CopyWorldOptions = {},
): Promise<void> => {
  const folders = [
    [root, worldName] as const,
    ...companionsOf(root).map(folder => [folder, worldName + folder.slice(root.length)] as const),
  ];
  if ((await stat(source)).isDirectory()) {
    const jobs = await Promise.all(
      folders.map(async ([from, to]) =>
        (await exists(join(source, from))) ? planCopy(join(source, from), join(directory, to)) : [],
      ),
    );
    await assertRoom(directory, totalSize(jobs.flat()));
    return runCopy(jobs.flat(), options);
  }
  const place = (path: string): string | null => {
    if (isIgnored(path)) return null;
    const match = folders.find(([from]) => from === '' || path.startsWith(`${from}/`));
    const rest = match && inside(match[0], path);
    return rest ? `${match[1]}/${rest}` : null;
  };
  await withArchive(source, async zip => {
    await assertRoom(directory, totalSize(zip.entries.filter(entry => place(entry.name))));
    await zip.extract(directory, place, options.onProgress, options.signal);
  });
};

const planCopy = async (
  from: string,
  to: string,
  accept?: (path: string) => boolean,
): Promise<CopyJob[]> =>
  (await listFiles(from, accept))
    .filter(file => !isIgnored(file.path))
    .map(({ path, size }) => ({ from: join(from, path), to: join(to, path), size }));

const runCopy = async (jobs: CopyJob[], options: CopyWorldOptions): Promise<void> => {
  const total = totalSize(jobs);
  let done = 0;
  for (const { from, to, size } of jobs) {
    if (options.signal?.aborted) throw new AppError('cancelled');
    await cp(from, to, { preserveTimestamps: true, dereference: true });
    options.onProgress?.((done += size), total);
  }
};

export const copyTree = async (
  from: string,
  to: string,
  { accept, ...options }: CopyWorldOptions & { accept?: (path: string) => boolean } = {},
): Promise<void> => {
  const jobs = await planCopy(from, to, accept);
  await assertRoom(from, totalSize(jobs));
  await runCopy(jobs, options);
};
