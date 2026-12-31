import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import { modsFolder, type ModsContext } from './context';

const STAGING = '.worldstead-mods';
const LOCKED_CODES = ['EBUSY', 'EPERM', 'EACCES'];
const RENAME_ATTEMPTS = 6;

const journalSchema = z.object({
  added: z.array(z.object({ staged: z.string(), file: z.string() })),
  replaced: z.array(z.string()),
});

export type Changes = z.infer<typeof journalSchema>;

export interface Staging {
  pathOf: (name: string) => string;
  commit: (changes: Changes) => Promise<void>;
}

const busy = new Set<string>();
const recoveries = new Map<string, Promise<void>>();

const errorCode = (error: unknown): string =>
  (error as NodeJS.ErrnoException | undefined)?.code ?? '';

const exists = async (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    (error: unknown) => {
      if (errorCode(error) === 'ENOENT') return false;
      throw error;
    },
  );

export const renameFile = async (from: string, to: string): Promise<void> => {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (!LOCKED_CODES.includes(errorCode(error))) throw error;
      if (attempt >= RENAME_ATTEMPTS)
        throw new AppError('file-locked', { file: basename(from) }, { cause: error });
      await sleep(100 * attempt);
    }
  }
};

export const assertUnlocked = (path: string): Promise<void> => renameFile(path, path);

export const assertVacant = async (path: string): Promise<void> => {
  if (await exists(path))
    throw new AppError('mod-duplicate', { name: basename(path), file: basename(path) });
};

const stagingPaths = (context: ModsContext) => {
  const root = join(context.serverDir, STAGING);
  return {
    root,
    journal: join(root, 'journal.json'),
    incoming: (name: string) => join(root, 'new', name),
    outgoing: (name: string) => join(root, 'old', name),
    live: (name: string) => join(modsFolder(context), name),
  };
};

const rollBack = async (context: ModsContext, changes: Changes): Promise<void> => {
  const paths = stagingPaths(context);
  for (const { staged, file } of changes.added) {
    const moved = !(await exists(paths.incoming(staged))) && (await exists(paths.live(file)));
    if (moved) await renameFile(paths.live(file), paths.incoming(staged));
  }
  for (const file of changes.replaced) {
    if (await exists(paths.outgoing(file)))
      await renameFile(paths.outgoing(file), paths.live(file));
  }
  await rm(paths.journal);
};

const readJournal = async (path: string): Promise<Changes | undefined> => {
  if (!(await exists(path))) return undefined;
  return journalSchema.parse(JSON.parse(await readFile(path, 'utf8')));
};

const discardStaging = (context: ModsContext): Promise<void> =>
  rm(stagingPaths(context).root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

const restoreLeftovers = async (context: ModsContext): Promise<void> => {
  const { root, journal } = stagingPaths(context);
  if (!(await exists(root))) return;
  const changes = await readJournal(journal);
  if (changes) await rollBack(context, changes);
  await discardStaging(context);
};

export const recoverInterrupted = (context: ModsContext): Promise<void> => {
  const key = resolve(context.serverDir);
  if (busy.has(key)) return Promise.resolve();
  const running =
    recoveries.get(key) ?? restoreLeftovers(context).finally(() => recoveries.delete(key));
  recoveries.set(key, running);
  return running;
};

export const exclusively = async <T>(context: ModsContext, work: () => Promise<T>): Promise<T> => {
  const key = resolve(context.serverDir);
  await recoverInterrupted(context);
  if (busy.has(key)) throw new AppError('server-busy');
  busy.add(key);
  try {
    return await work();
  } catch (error) {
    if (errorCode(error) === 'ENOSPC') throw new AppError('disk-full', {}, { cause: error });
    throw error;
  } finally {
    busy.delete(key);
  }
};

const commit = async (context: ModsContext, changes: Changes): Promise<void> => {
  const paths = stagingPaths(context);
  const draft = `${paths.journal}.tmp`;
  await writeFile(draft, JSON.stringify(changes), { flush: true });
  await renameFile(draft, paths.journal);
  try {
    for (const file of changes.replaced) await renameFile(paths.live(file), paths.outgoing(file));
    for (const { staged, file } of changes.added) {
      await assertVacant(paths.live(file));
      await renameFile(paths.incoming(staged), paths.live(file));
    }
  } catch (error) {
    await rollBack(context, changes).catch((cause: unknown) => {
      throw new AppError('mod-restore-pending', {}, { cause });
    });
    throw error;
  }
  await rm(paths.journal);
};

export const withStaging = async <T>(
  context: ModsContext,
  work: (staging: Staging) => Promise<T>,
): Promise<T> => {
  const paths = stagingPaths(context);
  await Promise.all(
    [paths.incoming(''), paths.outgoing(''), modsFolder(context)].map(folder =>
      mkdir(folder, { recursive: true }),
    ),
  );
  try {
    return await work({
      pathOf: paths.incoming,
      commit: changes => commit(context, changes),
    });
  } finally {
    if (!(await exists(paths.journal))) await discardStaging(context);
  }
};
