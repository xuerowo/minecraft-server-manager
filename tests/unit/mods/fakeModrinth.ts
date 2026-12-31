import { writeFile } from 'node:fs/promises';
import type { ModsContext } from '@lib/mods';
import { createContext, fabricJar, sha512 } from './fixtures';

export interface FakeProject {
  loaders: string[];
  server_side?: string;
  requires?: string[];
  unpublished?: boolean;
}

export const catalog = new Map<string, FakeProject>();
const known = new Map<string, string>();

const projectOf = (id: string) => ({
  id,
  slug: id,
  title: id,
  client_side: 'optional',
  server_side: catalog.get(id)?.server_side ?? 'required',
  loaders: catalog.get(id)?.loaders ?? [],
});

const versionOf = (id: string, revision: number) => ({
  id: `${id}-${revision}`,
  project_id: id,
  version_number: String(revision),
  version_type: 'release',
  date_published: new Date(revision * 1000).toISOString(),
  loaders: catalog.get(id)?.loaders ?? [],
  game_versions: ['1.21.8'],
  dependencies: (catalog.get(id)?.requires ?? []).map(project_id => ({
    project_id,
    dependency_type: 'required',
  })),
  files: [
    {
      url: `https://cdn.modrinth.com/${id}.jar`,
      filename: `${id}-${revision}.jar`,
      primary: true,
      size: 1,
      hashes: { sha1: '', sha512: '0'.repeat(128) },
    },
  ],
});

const respond = (address: string, body: { hashes?: string[] }): unknown => {
  const url = new URL(address);
  const single = /\/project\/([^/]+)\/version$/.exec(url.pathname)?.[1];
  if (single) return catalog.get(single)?.unpublished ? [] : [versionOf(single, 2)];
  if (url.pathname.endsWith('/projects'))
    return (JSON.parse(url.searchParams.get('ids') ?? '[]') as string[])
      .filter(id => catalog.has(id))
      .map(projectOf);
  if (url.pathname.endsWith('/versions')) return [];
  const update = url.pathname.endsWith('/update');
  return Object.fromEntries(
    (body.hashes ?? []).flatMap(hash => {
      const id = known.get(hash);
      if (!id || (update && catalog.get(id)?.unpublished)) return [];
      return [[hash, versionOf(id, update ? 2 : 1)]];
    }),
  );
};

export const fetchJson = <T>(
  url: string,
  parse: (value: unknown) => T,
  options: { body?: string } = {},
): Promise<T> =>
  Promise.resolve(parse(respond(url, JSON.parse(options.body ?? '{}') as { hashes?: string[] })));

export const downloadFile = async (url: string, destination: string): Promise<void> => {
  const id = /([^/]+)\.jar$/.exec(url)?.[1] ?? '';
  await writeFile(destination, await fabricJar(id, { version: '2.0.0' }));
};

export const resetModrinth = (): void => {
  catalog.clear();
  known.clear();
};

export const contextWith = async (
  kind: ModsContext['kind'],
  installed: Record<string, string>,
): Promise<ModsContext> => {
  const files: Record<string, Buffer> = {};
  for (const [file, id] of Object.entries(installed)) {
    files[file] = await fabricJar(id, { marker: Math.random() });
    known.set(sha512(files[file]), id);
  }
  return createContext(kind, '1.21.8', files);
};
