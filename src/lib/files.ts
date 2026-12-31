import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  access,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  statfs,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { AppError } from '@shared/errors';

const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

export const isMissing = (error: unknown): boolean =>
  ['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '');

export const toFileError = (error: unknown, file: string): unknown => {
  const name = basename(file);
  switch (errorCode(error)) {
    case 'EBUSY':
    case 'EPERM':
      return new AppError('file-locked', { file: name }, { cause: error });
    case 'EACCES':
      return new AppError('permission-denied', { file: name }, { cause: error });
    case 'ENOSPC':
      return new AppError('disk-full', {}, { cause: error });
    default:
      return error;
  }
};

export const exists = async (path: string): Promise<boolean> =>
  access(path, constants.F_OK).then(
    () => true,
    (error: unknown) => {
      if (isMissing(error)) return false;
      throw toFileError(error, path);
    },
  );

export const isWithin = (parent: string, child: string): boolean => {
  const path = relative(resolve(parent).toLowerCase(), resolve(child).toLowerCase());
  return !isAbsolute(path) && path.split(sep)[0] !== '..';
};

export const isDirectory = async (path: string): Promise<boolean> =>
  stat(path).then(
    info => info.isDirectory(),
    () => false,
  );

const whenUnlocked = async <T>(action: () => Promise<T>): Promise<T> => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      const locked = ['EBUSY', 'EPERM', 'EACCES'].includes(errorCode(error) ?? '');
      if (!locked || attempt >= 8) throw error;
      await new Promise(resolve => setTimeout(resolve, 50 * 2 ** Math.min(attempt, 4)));
    }
  }
};

export const renameWithRetry = (from: string, to: string): Promise<void> =>
  whenUnlocked(() => rename(from, to)).catch((error: unknown) => {
    throw toFileError(error, from);
  });

export const writeFileAtomic = async (
  path: string,
  content: string | Uint8Array,
): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'w');
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw toFileError(error, path);
  }
};

export const readTextIfExists = async (
  path: string,
  encoding: 'utf8' | 'latin1' = 'utf8',
): Promise<string | null> => {
  try {
    return await whenUnlocked(() => readFile(path, encoding));
  } catch (error) {
    if (isMissing(error)) return null;
    throw toFileError(error, path);
  }
};

export const containsFile = async (directory: string): Promise<boolean> => {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw toFileError(error, directory);
  });
  if (entries.some(entry => !entry.isDirectory())) return true;
  for (const entry of entries) if (await containsFile(join(directory, entry.name))) return true;
  return false;
};

export interface FileEntry {
  path: string;
  size: number;
  modifiedAt: number;
}

export const listFiles = async (
  root: string,
  accept: (relativePath: string, isDirectory: boolean) => boolean = () => true,
): Promise<FileEntry[]> => {
  const found: FileEntry[] = [];
  const visit = async (directory: string, parents: ReadonlySet<string>): Promise<void> => {
    const real = await realpath(directory);
    if (parents.has(real)) return;
    const visited = new Set([...parents, real]);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const path = relative(root, absolute).split(sep).join('/');
      const info = await stat(absolute).catch((error: unknown) => {
        if (isMissing(error)) return null;
        throw toFileError(error, absolute);
      });
      if (!info || !accept(path, info.isDirectory())) continue;
      if (info.isDirectory()) await visit(absolute, visited);
      else if (info.isFile()) found.push({ path, size: info.size, modifiedAt: info.mtimeMs });
    }
  };
  await visit(root, new Set());
  return found;
};

export const directorySize = async (root: string): Promise<number> =>
  (await listFiles(root)).reduce((total, file) => total + file.size, 0);

export const freeSpace = async (path: string): Promise<number> => {
  let current = path;
  while (!(await exists(current)) && dirname(current) !== current) current = dirname(current);
  const info = await statfs(current);
  return info.bavail * info.bsize;
};

export const removeTree = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
