import { randomUUID } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import { exists, readTextIfExists, removeTree, renameWithRetry, writeFileAtomic } from './files';
import { META_DIR } from './layout';
import { isGuardRunning, isJavaRunning } from './processes';
import { readSession } from './session';

const isInnerPath = (path: string): boolean => {
  const parts = path.split(/[\\/]/);
  return (
    parts[0] !== META_DIR &&
    parts.every(part => part !== '' && part !== '.' && part !== '..' && !part.includes(':'))
  );
};

const journalSchema = z.object({
  id: z.uuid(),
  committed: z.boolean(),
  targets: z.array(z.object({ path: z.string().refine(isInnerPath), existed: z.boolean() })),
});

type Journal = z.infer<typeof journalSchema>;

const journalPath = (root: string): string => join(root, META_DIR, 'swap.json');
const stagePath = (root: string, id: string): string => join(root, META_DIR, `new-${id}`);
const asidePath = (root: string, id: string): string => join(root, META_DIR, `old-${id}`);

const readJournal = async (root: string): Promise<Journal | null> => {
  const text = await readTextIfExists(journalPath(root));
  if (text === null) return null;
  try {
    return journalSchema.parse(JSON.parse(text));
  } catch (error) {
    throw new AppError('swap-record-damaged', { folder: join(root, META_DIR) }, { cause: error });
  }
};

const rollBack = async (root: string, { id, targets }: Journal): Promise<void> => {
  const aside = asidePath(root, id);
  try {
    for (const { path, existed } of targets) {
      const live = join(root, path);
      const kept = join(aside, path);
      if (existed && !(await exists(kept))) continue;
      await removeTree(live);
      if (!existed) continue;
      await mkdir(dirname(live), { recursive: true });
      await renameWithRetry(kept, live);
    }
  } catch (error) {
    throw new AppError('swap-incomplete', { folder: aside }, { cause: error });
  }
  await removeTree(journalPath(root));
};

const cleanUp = (root: string, id: string): Promise<unknown> =>
  Promise.allSettled([removeTree(stagePath(root, id)), removeTree(asidePath(root, id))]);

export class Swap {
  readonly stage: string;
  private readonly id = randomUUID();

  constructor(private readonly root: string) {
    this.stage = stagePath(root, this.id);
  }

  prepare(): Promise<unknown> {
    return mkdir(this.stage, { recursive: true });
  }

  async apply(requested: string[]): Promise<void> {
    const known = new Set<string>();
    const paths = requested.filter(path => {
      const name = path.toLowerCase();
      return !known.has(name) && known.add(name);
    });
    const unsafe = paths.find(path => !isInnerPath(path));
    if (unsafe !== undefined) throw new AppError('archive-unsafe', { file: unsafe });
    if (await exists(journalPath(this.root)))
      throw new AppError('swap-incomplete', { folder: join(this.root, META_DIR) });
    const journal: Journal = {
      id: this.id,
      committed: false,
      targets: await Promise.all(
        paths.map(async path => ({ path, existed: await exists(join(this.root, path)) })),
      ),
    };
    const aside = asidePath(this.root, this.id);
    await mkdir(aside, { recursive: true });
    await writeFileAtomic(journalPath(this.root), JSON.stringify(journal));
    try {
      for (const { path, existed } of journal.targets) {
        const live = join(this.root, path);
        const kept = join(aside, path);
        const incoming = join(this.stage, path);
        if (existed) {
          await mkdir(dirname(kept), { recursive: true });
          await renameWithRetry(live, kept);
        }
        if (await exists(incoming)) {
          await mkdir(dirname(live), { recursive: true });
          await renameWithRetry(incoming, live);
        }
      }
      await writeFileAtomic(
        journalPath(this.root),
        JSON.stringify({ ...journal, committed: true }),
      );
    } catch (error) {
      await rollBack(this.root, journal);
      await cleanUp(this.root, this.id);
      throw error instanceof AppError
        ? error
        : new AppError('restore-rolled-back', {}, { cause: error });
    }
    await cleanUp(this.root, this.id);
    await removeTree(journalPath(this.root)).catch(() => undefined);
  }

  async discardStage(): Promise<void> {
    await Promise.allSettled([removeTree(this.stage)]);
  }
}

const isInUse = async (folder: string): Promise<boolean> => {
  const session = await readSession(folder);
  return session !== null && (isGuardRunning(session) || isJavaRunning(session));
};

export const recoverInterruptedSwap = async (
  root: string,
): Promise<'none' | 'rolled-back' | 'completed'> => {
  const meta = join(root, META_DIR);
  if (!(await exists(meta))) return 'none';
  const journal = await readJournal(root);
  if (journal && !journal.committed) await rollBack(root, journal);
  const leftovers = (await readdir(meta)).filter(name =>
    /^(?:(?:new|old)-[0-9a-f-]{36}|\.swap\.json\.[0-9a-f-]{36}\.tmp)$/.test(name),
  );
  await Promise.allSettled(
    leftovers.map(async name => {
      const folder = join(meta, name);
      if (!(await isInUse(folder))) await removeTree(folder);
    }),
  );
  if (journal?.committed) await removeTree(journalPath(root));
  if (!journal) return 'none';
  return journal.committed ? 'completed' : 'rolled-back';
};
