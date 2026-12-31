import { downloadFile } from '@lib/http';
import { AppError } from '@shared/errors';
import { mapLimit } from './concurrency';
import type { ModsContext } from './context';
import { activeMods, DISABLED_SUFFIX, scanMods, type ScannedMod } from './installed';
import { findIssues, type ActiveMod, type ModIssues } from './issues';
import { readMetadata } from './jar';
import { planUpdates, type InstallPlan, type PlannedFile } from './plan';
import { exclusively, withStaging, type Staging } from './transaction';

export interface ApplyOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const stagedName = (index: number): string => `${index}.jar`;

const downloadAll = async (
  staging: Staging,
  files: readonly PlannedFile[],
  { signal, onProgress }: ApplyOptions,
): Promise<void> => {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const received = files.map(() => 0);
  const stop = new AbortController();
  const combined = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  await mapLimit(files, 4, async (file, index) => {
    try {
      await downloadFile(file.url, staging.pathOf(stagedName(index)), {
        signal: combined,
        size: file.size,
        hash: { algorithm: 'sha512', value: file.sha512 },
        onProgress: bytes => {
          received[index] = bytes;
          onProgress?.(
            received.reduce((sum, value) => sum + value, 0),
            total,
          );
        },
      });
    } catch (error) {
      stop.abort();
      throw error;
    }
  });
};

const throwNewIssue = (
  { metadata }: ActiveMod,
  found: ModIssues,
  before: ModIssues | undefined,
  { version }: ModsContext,
): void => {
  const { name } = metadata;
  const isNew = (list: 'missing' | 'incompatible' | 'duplicates'): string[] =>
    found[list].filter(entry => !before?.[list].includes(entry));
  const [duplicate] = isNew('duplicates');
  if (duplicate) throw new AppError('mod-duplicate', { name, file: duplicate });
  if (found.wrongVersion && !before?.wrongVersion)
    throw new AppError('mod-wrong-version', { name, version });
  const [other] = isNew('incompatible');
  if (other) throw new AppError('mod-incompatible', { name, other });
  const missing = isNew('missing');
  if (missing.length > 0)
    throw new AppError('mod-dependency-missing', { name, missing: missing.join(', ') });
};

const assertCompatible = async (
  context: ModsContext,
  staging: Staging,
  files: readonly PlannedFile[],
  installed: readonly ScannedMod[],
): Promise<void> => {
  const incoming = await mapLimit(files, 4, async (file, index): Promise<ActiveMod> => {
    const metadata = await readMetadata(staging.pathOf(stagedName(index)), context.kind);
    if (!metadata) throw new AppError('mod-unreadable', { name: file.title });
    return { file: file.file, metadata };
  });
  const replaced = new Set(files.map(file => file.replaces));
  const current = activeMods(installed);
  const next = [
    ...current.filter(mod => !replaced.has(mod.file)),
    ...incoming.filter(mod => !mod.file.endsWith(DISABLED_SUFFIX)),
  ];
  const before = findIssues(current, context.kind, context.version);
  const after = findIssues(next, context.kind, context.version);
  for (const mod of next) {
    const found = after.get(mod.file);
    if (found) throwNewIssue(mod, found, before.get(mod.file), context);
  }
};

const install = async (
  context: ModsContext,
  plan: InstallPlan,
  options: ApplyOptions,
): Promise<string[]> => {
  if (plan.conflicts.length > 0)
    throw new AppError('mod-plan-blocked', { names: plan.conflicts.join(', ') });
  if (plan.install.length === 0) return [];
  return withStaging(context, async staging => {
    const installed = await scanMods(context);
    await downloadAll(staging, plan.install, options);
    await assertCompatible(context, staging, plan.install, installed);
    if (options.signal?.aborted) throw new AppError('cancelled');
    await staging.commit({
      added: plan.install.map(({ file, sha512 }, index) => ({
        staged: stagedName(index),
        file,
        sha512,
      })),
      replaced: plan.install.flatMap(({ replaces }) => replaces ?? []),
    });
    return plan.install.map(({ file }) => file);
  });
};

export const applyPlan = (
  context: ModsContext,
  plan: InstallPlan,
  options: ApplyOptions = {},
): Promise<string[]> => exclusively(context, () => install(context, plan, options));

export const applyUpdates = (
  context: ModsContext,
  files: readonly string[],
  options: ApplyOptions = {},
): Promise<string[]> =>
  exclusively(context, async () =>
    install(context, await planUpdates(context, files, options), options),
  );
