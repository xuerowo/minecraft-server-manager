import { z } from 'zod';
import { fetchJson } from '@lib/http';
import { LOADERS, type ModServerKind } from './context';

const API = 'https://api.modrinth.com/v2';
const IDS_PER_REQUEST = 100;

const side = z.enum(['required', 'optional', 'unsupported', 'unknown']).catch('unknown');

const projectSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  client_side: side,
  server_side: side,
  loaders: z.array(z.string()),
  icon_url: z.string().nullish(),
});

const fileSchema = z.object({
  url: z.url({ protocol: /^https$/ }),
  filename: z.string().transform(name => name.replace(/[<>:"/\\|?*]/g, '_')),
  primary: z.boolean(),
  size: z.number(),
  hashes: z.object({ sha1: z.string(), sha512: z.string() }),
});

const versionSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  version_number: z.string(),
  version_type: z.enum(['release', 'beta', 'alpha']),
  date_published: z.string().transform(value => Date.parse(value)),
  loaders: z.array(z.string()),
  game_versions: z.array(z.string()),
  dependencies: z.array(
    z.object({
      project_id: z.string().nullish(),
      version_id: z.string().nullish(),
      dependency_type: z.string(),
    }),
  ),
  files: z.array(fileSchema),
});

const searchSchema = z.object({
  total_hits: z.number(),
  hits: z.array(
    z.object({
      project_id: z.string(),
      slug: z.string(),
      title: z.string(),
      description: z.string(),
      author: z.string(),
      downloads: z.number(),
      icon_url: z.string().nullish(),
      client_side: side,
      server_side: side,
    }),
  ),
});

export type ModrinthProject = z.infer<typeof projectSchema>;
export type ModrinthVersion = z.infer<typeof versionSchema>;
export type ModrinthFile = z.infer<typeof fileSchema>;
export type ReleaseChannel = ModrinthVersion['version_type'];
export type SearchResponse = z.infer<typeof searchSchema>;
export type SearchSort = 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated';

const endpoint = (
  path: string,
  query: Record<string, string | readonly unknown[]> = {},
): string => {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(query))
    url.searchParams.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  return url.href;
};

const get = <T>(url: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> =>
  fetchJson(url, value => schema.parse(value), signal ? { signal } : {});

const post = <T>(
  path: string,
  body: object,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> =>
  fetchJson(endpoint(path), value => schema.parse(value), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

const byIds = async <T>(
  path: string,
  ids: readonly string[],
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T[]> => {
  const unique = [...new Set(ids)];
  const pages: Promise<T[]>[] = [];
  for (let start = 0; start < unique.length; start += IDS_PER_REQUEST)
    pages.push(
      get(
        endpoint(path, { ids: unique.slice(start, start + IDS_PER_REQUEST) }),
        z.array(schema),
        signal,
      ),
    );
  return (await Promise.all(pages)).flat();
};

export const fetchProjects = (
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<ModrinthProject[]> => byIds('/projects', ids, projectSchema, signal);

export const fetchVersions = (
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<ModrinthVersion[]> => byIds('/versions', ids, versionSchema, signal);

export const fetchCompatibleVersions = (
  projectId: string,
  kind: ModServerKind,
  gameVersion: string,
  signal?: AbortSignal,
): Promise<ModrinthVersion[]> =>
  get(
    endpoint(`/project/${encodeURIComponent(projectId)}/version`, {
      loaders: LOADERS[kind],
      game_versions: [gameVersion],
      include_changelog: 'false',
    }),
    z.array(versionSchema),
    signal,
  );

export const fetchVersionsByHash = (
  hashes: readonly string[],
  signal?: AbortSignal,
): Promise<Record<string, ModrinthVersion>> =>
  post(
    '/version_files',
    { hashes, algorithm: 'sha512' },
    z.record(z.string(), versionSchema),
    signal,
  );

export const fetchLatestByHash = (
  hashes: readonly string[],
  channel: ReleaseChannel,
  kind: ModServerKind,
  gameVersion: string,
  signal?: AbortSignal,
): Promise<Record<string, ModrinthVersion>> =>
  post(
    '/version_files/update',
    {
      hashes,
      algorithm: 'sha512',
      loaders: LOADERS[kind],
      game_versions: [gameVersion],
      version_types: [channel],
    },
    z.record(z.string(), versionSchema),
    signal,
  );

export const fetchSearch = (
  query: string,
  facets: readonly (readonly string[])[],
  sort: SearchSort,
  offset: number,
  limit: number,
  signal?: AbortSignal,
): Promise<SearchResponse> =>
  get(
    endpoint('/search', {
      query,
      facets,
      index: sort,
      offset: String(offset),
      limit: String(limit),
    }),
    searchSchema,
    signal,
  );

const CHANNELS: readonly ReleaseChannel[] = ['release', 'beta', 'alpha'];

const loaderRank = (version: ModrinthVersion, kind: ModServerKind): number =>
  LOADERS[kind].findIndex(loader => version.loaders.includes(loader));

export const jarOf = (version: ModrinthVersion): ModrinthFile | undefined => {
  const jars = version.files.filter(file => file.filename.toLowerCase().endsWith('.jar'));
  return jars.find(file => file.primary) ?? jars[0];
};

export const supports = (
  version: ModrinthVersion,
  kind: ModServerKind,
  gameVersion: string,
): boolean => loaderRank(version, kind) >= 0 && version.game_versions.includes(gameVersion);

export const pickVersion = (
  versions: readonly ModrinthVersion[],
  kind: ModServerKind,
): ModrinthVersion | undefined => {
  const [best] = versions
    .filter(jarOf)
    .sort(
      (a, b) =>
        CHANNELS.indexOf(a.version_type) - CHANNELS.indexOf(b.version_type) ||
        b.date_published - a.date_published,
    );
  if (!best) return undefined;
  return versions
    .filter(
      version =>
        version.version_number === best.version_number &&
        version.version_type === best.version_type &&
        jarOf(version),
    )
    .sort(
      (a, b) => loaderRank(a, kind) - loaderRank(b, kind) || b.date_published - a.date_published,
    )[0];
};

export const isUpdate = (
  current: ModrinthVersion,
  candidate: ModrinthVersion,
  kind: ModServerKind,
  gameVersion: string,
): boolean =>
  candidate.id !== current.id &&
  (!supports(current, kind, gameVersion) ||
    (candidate.version_number !== current.version_number &&
      candidate.date_published > current.date_published));
