import type { ModServerKind } from './context';
import type { ModMetadata } from './jar';
import { matchesAny, normalizeGameVersion } from './predicates';

export interface ActiveMod {
  file: string;
  metadata: ModMetadata;
}

export interface ModIssues {
  wrongVersion: boolean;
  missing: string[];
  incompatible: string[];
  duplicates: string[];
}

const BUILT_IN: Record<ModServerKind, ReadonlySet<string>> = {
  fabric: new Set(['java', 'fabricloader', 'fabric-loader', 'mixinextras']),
  paper: new Set(['spark']),
};

const describe = (id: string, ranges: readonly string[]): string =>
  ranges.includes('*') ? id : `${id} ${ranges.join(' || ')}`;

export const providersOf = (mods: readonly ActiveMod[], id: string): ActiveMod[] =>
  mods.filter(mod => mod.metadata.provides.has(id));

export const findIssues = (
  mods: readonly ActiveMod[],
  kind: ModServerKind,
  gameVersion: string,
): Map<string, ModIssues> => {
  const game = normalizeGameVersion(gameVersion);
  const loaded = mods.filter(mod => !mod.metadata.clientOnly);
  const matching = (id: string, ranges: readonly string[]): boolean[] =>
    providersOf(loaded, id).map(provider =>
      matchesAny(provider.metadata.provides.get(id) ?? '', ranges),
    );
  const satisfied = (id: string, ranges: readonly string[]): boolean =>
    matching(id, ranges).includes(true);
  const unavoidable = (id: string, ranges: readonly string[]): boolean => {
    const matches = matching(id, ranges);
    return matches.length > 0 && !matches.includes(false);
  };

  return new Map(
    loaded.map(({ file, metadata }) => {
      const { minecraft: gameRange = ['*'], ...depends } = metadata.depends;
      const { minecraft: brokenGame, ...breaks } = metadata.breaks;
      return [
        file,
        {
          wrongVersion:
            !matchesAny(game, gameRange) ||
            (brokenGame !== undefined && matchesAny(game, brokenGame)),
          missing: Object.entries(depends)
            .filter(([id, ranges]) => !BUILT_IN[kind].has(id) && !satisfied(id, ranges))
            .map(([id, ranges]) =>
              providersOf(loaded, id).length > 0 ? describe(id, ranges) : id,
            ),
          incompatible: Object.entries(breaks)
            .filter(([id, ranges]) => unavoidable(id, ranges))
            .flatMap(([id]) => providersOf(loaded, id).map(mod => mod.metadata.name)),
          duplicates: loaded
            .filter(other => other.file !== file && other.metadata.id === metadata.id)
            .map(other => other.file),
        },
      ];
    }),
  );
};
