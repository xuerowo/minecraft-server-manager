import { AppError } from '@shared/errors';
import type { RestorePart } from '@shared/types';

export type ContentCategory = 'world' | RestorePart | 'skip';

export const META_DIR = '.worldstead';

export const PLAYER_LISTS = [
  'ops.json',
  'whitelist.json',
  'banned-players.json',
  'banned-ips.json',
  'usercache.json',
  'ops.txt',
  'white-list.txt',
  'banned-players.txt',
  'banned-ips.txt',
];

export const MOD_FOLDERS = ['mods', 'plugins'];

const DISPOSABLE = new Set([
  META_DIR,
  '.worldstead-mods',
  'backups',
  'libraries',
  'versions',
  'logs',
  'crash-reports',
  'cache',
  'bundler',
  'debug',
  'profiling',
  '.fabric',
  '.mixin.out',
]);

export const worldFolders = (worldName: string): string[] => [
  worldName,
  `${worldName}_nether`,
  `${worldName}_the_end`,
];

const isFolderOf = (worldName: string, folder: string): boolean =>
  worldFolders(worldName).some(name => name.toLowerCase() === folder.toLowerCase());

export const standaloneWorlds = (
  worlds: string[],
  hasOverworld: (folder: string) => boolean,
): string[] =>
  worlds.filter(
    name => hasOverworld(name) || !worlds.some(base => base !== name && isFolderOf(base, name)),
  );

export const isDimensionFolder = (name: string): boolean => /_(nether|the_end)$/i.test(name);

export const OVERWORLD_FOLDERS = ['region', 'dimensions/minecraft/overworld/region'];

const WORLD_CONTENT = /^([^/]+)\/(?:region|entities|poi|playerdata|dimensions|DIM-?1)\//;

export const foldersLikeWorlds = (paths: string[]): ReadonlySet<string> =>
  new Set(paths.flatMap(path => WORLD_CONTENT.exec(path)?.[1] ?? []));

export const otherWorlds = (
  worlds: string[],
  worldName: string,
  hasOverworld: (folder: string) => boolean,
): ReadonlySet<string> =>
  new Set(
    worlds
      .flatMap(worldFolders)
      .filter(
        folder =>
          folder.toLowerCase() !== worldName.toLowerCase() &&
          (!isFolderOf(worldName, folder) || hasOverworld(folder)),
      ),
  );

const RESERVED_FOLDERS = new Set([...DISPOSABLE, ...MOD_FOLDERS, 'config']);

export const assertWorldName = (name: string): void => {
  const usable =
    /^[^<>:"/\\|?*\p{Cc}]+$/u.test(name) &&
    !/^\.|[. ]$/.test(name) &&
    !RESERVED_FOLDERS.has(name.toLowerCase());
  if (!usable) throw new AppError('world-name-unsafe', { name });
};

export const LEVEL_FILES = ['level.dat', 'level.dat_old'];

export const worldsAmong = (paths: Iterable<string>): string[] => {
  const found = new Set<string>();
  for (const path of paths) {
    const [top = '', file = '', ...rest] = path.split('/');
    if (rest.length === 0 && LEVEL_FILES.includes(file)) found.add(top);
  }
  return [...found];
};

export const classify = (
  path: string,
  worldName: string,
  others: ReadonlySet<string> = new Set(),
): ContentCategory => {
  const [top = ''] = path.split('/');
  if (others.has(top)) return 'skip';
  if (isFolderOf(worldName, top)) return path.endsWith('/session.lock') ? 'skip' : 'world';
  if (DISPOSABLE.has(top)) return 'skip';
  if (PLAYER_LISTS.includes(path)) return 'playerLists';
  if (MOD_FOLDERS.includes(top)) return 'mods';
  if (/\.jar$/i.test(top)) return 'program';
  return 'settings';
};
