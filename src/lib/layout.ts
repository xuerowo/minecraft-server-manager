import type { RestoreSelection } from '@shared/types';

export type ContentCategory = keyof RestoreSelection | 'program' | 'skip';

export const META_DIR = '.worldstead';

const PLAYER_LISTS = new Set([
  'ops.json',
  'whitelist.json',
  'banned-players.json',
  'banned-ips.json',
  'usercache.json',
  'ops.txt',
  'white-list.txt',
  'banned-players.txt',
  'banned-ips.txt',
]);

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

export const classify = (path: string, worldName: string): ContentCategory => {
  const [top = ''] = path.split('/');
  if (worldFolders(worldName).includes(top))
    return path.endsWith('/session.lock') ? 'skip' : 'world';
  if (DISPOSABLE.has(top)) return 'skip';
  if (PLAYER_LISTS.has(path)) return 'playerLists';
  if (top === 'mods' || top === 'plugins') return 'mods';
  if (/\.jar$/i.test(top)) return 'program';
  return 'settings';
};
