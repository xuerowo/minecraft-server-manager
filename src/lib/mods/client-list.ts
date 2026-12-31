import { buffer } from 'node:stream/consumers';
import type { Readable } from 'node:stream';
import { ZipFile } from 'yazl';
import { z } from 'zod';
import { fetchJson } from '@lib/http';
import { AppError } from '@shared/errors';
import type { ModsContext } from './context';
import { identify, listInstalled, publishedAs, scanMods, type Published } from './installed';
import { jarOf } from './modrinth';
import { addFabricApi, resolveProjects } from './plan';

interface ClientFiles {
  mods: Published[];
  unresolved: string[];
}

export interface ClientListOptions {
  name: string;
  signal?: AbortSignal;
}

export interface ClientList<Content> {
  content: Content;
  unresolved: string[];
}

const collectClientFiles = async (
  context: ModsContext,
  signal?: AbortSignal,
): Promise<ClientFiles> => {
  const scanned = await scanMods(context);
  await identify(scanned, signal);
  const { mods } = await listInstalled(context, { lookUp: false });
  const enabled = mods.filter(mod => mod.enabled);
  const unknown = enabled.filter(mod => mod.clientNeeded === undefined).map(mod => mod.name);
  const needed = enabled.filter(mod => mod.clientNeeded).map(mod => mod.file);
  const sources = scanned
    .filter(mod => needed.includes(mod.file))
    .flatMap(mod => publishedAs(mod) ?? []);
  if (context.kind === 'fabric') return { mods: sources, unresolved: unknown };

  const target = { kind: 'fabric', version: context.version } as const;
  const { chosen, blockers } = await resolveProjects(
    target,
    sources.map(({ project }) => project.id),
    new Set(),
    signal,
  );
  await addFabricApi(target, chosen, new Set(), signal);
  return {
    mods: [...chosen.values()],
    unresolved: [...unknown, ...blockers.map(({ title }) => title)],
  };
};

const toText = (context: ModsContext, name: string, mods: readonly Published[]): string =>
  [
    `${name} (Minecraft ${context.version}, Fabric)`,
    '',
    ...mods.map(
      ({ project, version }) =>
        `${project.title} ${version.version_number}\nhttps://modrinth.com/mod/${project.slug}/version/${version.id}`,
    ),
    '',
  ].join('\n');

const latestFabricLoader = async (gameVersion: string, signal?: AbortSignal): Promise<string> => {
  const loaders = await fetchJson(
    `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(gameVersion)}`,
    value =>
      z
        .array(z.object({ loader: z.object({ version: z.string(), stable: z.boolean() }) }))
        .parse(value),
    signal ? { signal } : {},
  );
  const loader = (loaders.find(entry => entry.loader.stable) ?? loaders[0])?.loader;
  if (!loader) throw new AppError('version-unavailable', { version: gameVersion });
  return loader.version;
};

const toModpack = async (
  context: ModsContext,
  name: string,
  mods: readonly Published[],
  signal?: AbortSignal,
): Promise<Buffer> => {
  const index = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: new Date().toISOString().slice(0, 19),
    name,
    files: mods.flatMap(({ project, version }) => {
      const jar = jarOf(version);
      if (!jar) return [];
      return [
        {
          path: `mods/${jar.filename}`,
          hashes: jar.hashes,
          env: {
            client: 'required',
            server: project.server_side === 'unknown' ? 'optional' : project.server_side,
          },
          downloads: [jar.url],
          fileSize: jar.size,
        },
      ];
    }),
    dependencies: {
      minecraft: context.version,
      'fabric-loader': await latestFabricLoader(context.version, signal),
    },
  };
  const zip = new ZipFile();
  zip.addBuffer(Buffer.from(JSON.stringify(index, null, 2)), 'modrinth.index.json');
  zip.end();
  return buffer(zip.outputStream as Readable);
};

export function exportClientList(
  context: ModsContext,
  format: 'text',
  options: ClientListOptions,
): Promise<ClientList<string>>;
export function exportClientList(
  context: ModsContext,
  format: 'mrpack',
  options: ClientListOptions,
): Promise<ClientList<Buffer>>;
export async function exportClientList(
  context: ModsContext,
  format: 'text' | 'mrpack',
  { name, signal }: ClientListOptions,
): Promise<ClientList<string | Buffer>> {
  const { mods, unresolved } = await collectClientFiles(context, signal);
  if (mods.length === 0) {
    if (unresolved.length > 0)
      throw new AppError('mod-client-unresolved', { names: unresolved.join(', ') });
    throw new AppError('mod-client-none');
  }
  const content =
    format === 'text' ? toText(context, name, mods) : await toModpack(context, name, mods, signal);
  return { content, unresolved };
}
