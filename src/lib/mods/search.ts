import type { ModSearchHit } from '@shared/types';
import { LOADERS, type ModsContext } from './context';
import { listInstalled } from './installed';
import { fetchSearch, type SearchSort } from './modrinth';

export const SEARCH_PAGE_SIZE = 20;

export interface SearchOptions {
  query?: string;
  offset?: number;
  sort?: SearchSort;
  signal?: AbortSignal;
}

export interface SearchPage {
  hits: ModSearchHit[];
  total: number;
}

const facetsFor = ({ kind, version }: ModsContext): string[][] => [
  [kind === 'fabric' ? 'project_type:mod' : 'project_type:plugin'],
  LOADERS[kind].map(loader => `categories:${loader}`),
  [`versions:${version}`],
  ...(kind === 'fabric' ? [['server_side:required', 'server_side:optional']] : []),
];

export const searchMods = async (
  context: ModsContext,
  { query = '', offset = 0, sort, signal }: SearchOptions = {},
): Promise<SearchPage> => {
  const text = query.trim();
  const order = sort ?? (text ? 'relevance' : 'downloads');
  const [response, installed] = await Promise.all([
    fetchSearch(text, facetsFor(context), order, offset, SEARCH_PAGE_SIZE, signal),
    listInstalled(context, signal ? { signal } : {}),
  ]);
  const installedIds = new Set(installed.mods.map(mod => mod.projectId));
  const usable = response.hits.filter(
    hit => context.kind === 'paper' || hit.server_side !== 'unsupported',
  );
  return {
    total: response.total_hits,
    hits: usable.map(hit => ({
      projectId: hit.project_id,
      slug: hit.slug,
      title: hit.title,
      summary: hit.description,
      author: hit.author,
      downloads: hit.downloads,
      ...(hit.icon_url ? { iconUrl: hit.icon_url } : {}),
      clientNeeded: hit.client_side === 'required',
      installed: installedIds.has(hit.project_id),
    })),
  };
};
