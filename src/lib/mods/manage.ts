import { join } from 'node:path';
import { AppError } from '@shared/errors';
import { modsFolder, type ModsContext } from './context';
import { activeMods, DISABLED_SUFFIX, scanMods, type ScannedMod } from './installed';
import { findIssues } from './issues';
import { assertUnlocked, assertVacant, exclusively, renameFile } from './transaction';

const dependentsAmong = (
  { kind, version }: ModsContext,
  mods: readonly ScannedMod[],
  files: readonly string[],
): string[] => {
  const current = activeMods(mods);
  const remaining = current.filter(mod => !files.includes(mod.file));
  const before = findIssues(current, kind, version);
  const after = findIssues(remaining, kind, version);
  return remaining
    .filter(({ file }) =>
      after.get(file)?.missing.some(id => !before.get(file)?.missing.includes(id)),
    )
    .map(({ metadata }) => metadata.name);
};

const selectMods = (mods: readonly ScannedMod[], files: readonly string[]): ScannedMod[] =>
  files.map(file => {
    const mod = mods.find(entry => entry.file === file);
    if (!mod) throw new AppError('mod-not-found', { name: file });
    return mod;
  });

const assertNotNeeded = (
  context: ModsContext,
  mods: readonly ScannedMod[],
  files: readonly string[],
): void => {
  const dependents = dependentsAmong(context, mods, files);
  if (dependents.length > 0)
    throw new AppError('mod-needed-by', {
      name: files
        .map(file => mods.find(mod => mod.file === file)?.metadata?.name ?? file)
        .join(', '),
      dependents: dependents.join(', '),
    });
};

export const findDependents = async (
  context: ModsContext,
  files: readonly string[],
): Promise<string[]> => dependentsAmong(context, await scanMods(context), files);

export const setEnabled = (
  context: ModsContext,
  file: string,
  enabled: boolean,
  options: { force?: boolean } = {},
): Promise<string> =>
  exclusively(context, async () => {
    const mods = await scanMods(context);
    const [mod] = selectMods(mods, [file]);
    if (!mod || mod.enabled === enabled) return file;
    if (enabled) {
      const twin = activeMods(mods).find(other => other.metadata.id === mod.metadata?.id);
      if (twin) throw new AppError('mod-duplicate', { name: twin.metadata.name, file: twin.file });
    } else if (!options.force) assertNotNeeded(context, mods, [file]);
    const renamed = enabled ? file.slice(0, -DISABLED_SUFFIX.length) : `${file}${DISABLED_SUFFIX}`;
    const folder = modsFolder(context);
    await assertVacant(join(folder, renamed));
    await renameFile(join(folder, file), join(folder, renamed));
    return renamed;
  });

export interface RemoveOptions {
  trash: (path: string) => Promise<void>;
  force?: boolean;
}

export const removeMods = (
  context: ModsContext,
  files: readonly string[],
  { trash, force = false }: RemoveOptions,
): Promise<void> =>
  exclusively(context, async () => {
    const mods = await scanMods(context);
    selectMods(mods, files);
    if (!force) assertNotNeeded(context, mods, files);
    const paths = files.map(file => join(modsFolder(context), file));
    for (const path of paths) await assertUnlocked(path);
    for (const path of paths) await trash(path);
  });
