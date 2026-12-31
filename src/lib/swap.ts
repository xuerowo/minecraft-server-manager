import { randomUUID } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import { exists, readTextIfExists, removeTree, renameWithRetry, writeFileAtomic } from './files';
import { META_DIR } from './layout';

const journalSchema = z.object({
  id: z.string(),
  committed: z.boolean(),
  targets: z.array(z.string()),
});

type Journal = z.infer<typeof journalSchema>;

const journalPath = (root: string): string => join(root, META_DIR, 'swap.json');
const stagePath = (root: string, id: string): string => join(root, META_DIR, `new-${id}`);
const asidePath = (root: string, id: string): string => join(root, META_DIR, `old-${id}`);

const rollBack = async (root: string, journal: Journal): Promise<void> => {
  const aside = asidePath(root, journal.id);
  for (const target of journal.targets) {
    const live = join(root, target);
    const kept = join(aside, target);
    if (!(await exists(kept))) {
      if (await exists(`${kept}.absent`)) await removeTree(live);
      continue;
    }
    await removeTree(live);
    await mkdir(dirname(live), { recursive: true });
    await renameWithRetry(kept, live);
  }
};

const discard = async (root: string, id: string): Promise<void> => {
  await removeTree(journalPath(root));
  await Promise.all([removeTree(stagePath(root, id)), removeTree(asidePath(root, id))]);
};

export class Swap {
  readonly stage: string;
  private readonly id = randomUUID();

  constructor(private readonly root: string) {
    this.stage = stagePath(root, this.id);
  }

  prepare(): Promise<unknown> {
    return mkdir(this.stage, { recursive: true });
  }

  async apply(
    targets: string[],
    verify: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    const journal: Journal = { id: this.id, committed: false, targets };
    const aside = asidePath(this.root, this.id);
    await mkdir(aside, { recursive: true });
    await writeFileAtomic(journalPath(this.root), JSON.stringify(journal));
    try {
      for (const target of targets) {
        const live = join(this.root, target);
        const kept = join(aside, target);
        const incoming = join(this.stage, target);
        await mkdir(dirname(kept), { recursive: true });
        if (await exists(live)) await renameWithRetry(live, kept);
        else await writeFileAtomic(`${kept}.absent`, '');
        if (await exists(incoming)) {
          await mkdir(dirname(live), { recursive: true });
          await renameWithRetry(incoming, live);
        }
      }
      await verify();
      await writeFileAtomic(
        journalPath(this.root),
        JSON.stringify({ ...journal, committed: true }),
      );
    } catch (error) {
      await rollBack(this.root, journal);
      await discard(this.root, this.id);
      throw error instanceof AppError
        ? error
        : new AppError('restore-rolled-back', {}, { cause: error });
    }
    await discard(this.root, this.id);
  }

  discard(): Promise<void> {
    return discard(this.root, this.id);
  }
}

export const recoverInterruptedSwap = async (
  root: string,
): Promise<'none' | 'rolled-back' | 'completed'> => {
  const meta = join(root, META_DIR);
  if (!(await exists(meta))) return 'none';
  const text = await readTextIfExists(journalPath(root));
  let outcome: 'none' | 'rolled-back' | 'completed' = 'none';
  if (text !== null) {
    const journal = journalSchema.parse(JSON.parse(text));
    if (!journal.committed) await rollBack(root, journal);
    await discard(root, journal.id);
    outcome = journal.committed ? 'completed' : 'rolled-back';
  }
  const leftovers = (await readdir(meta)).filter(name => /^(new|old)-[0-9a-f-]{36}$/.test(name));
  await Promise.all(leftovers.map(name => removeTree(join(meta, name))));
  return outcome;
};
