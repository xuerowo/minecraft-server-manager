import { z } from 'zod';
import { AppError } from '@shared/errors';
import type { CreatableKind, VersionOption } from '@shared/types';
import { fetchJson, type DownloadOptions } from './http';
import { atLeast, compareVersions, isReleaseId, minimumJava } from './version';

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const PAPER_URL = 'https://fill.papermc.io/v3/projects/paper';
const FABRIC_URL = 'https://meta.fabricmc.net/v2/versions';
const CACHE_MS = 15 * 60_000;
const OLDEST_SERVER = '1.2.5';

const manifestSchema = z.object({
  latest: z.object({ release: z.string() }),
  versions: z.array(
    z.object({ id: z.string(), type: z.string(), url: z.url(), releaseTime: z.string() }),
  ),
});

const versionSchema = z.object({
  javaVersion: z.object({ majorVersion: z.number() }).optional(),
  downloads: z.object({
    server: z.object({ url: z.url(), sha1: z.string(), size: z.number() }).optional(),
  }),
});

const paperProjectSchema = z.object({ versions: z.record(z.string(), z.array(z.string())) });

const paperBuildsSchema = z.array(
  z.object({
    id: z.number(),
    channel: z.string(),
    downloads: z.record(
      z.string(),
      z.object({ url: z.url(), size: z.number(), checksums: z.object({ sha256: z.string() }) }),
    ),
  }),
);

const fabricGameSchema = z.array(z.object({ version: z.string(), stable: z.boolean() }));
const fabricToolSchema = z.array(z.object({ version: z.string(), stable: z.boolean() }));

export interface ServerDownload {
  url: string;
  javaMajor: number;
  verification: Pick<DownloadOptions, 'hash' | 'size'>;
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

const cached = <T>(key: string, load: () => Promise<T>): Promise<T> => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
};

const manifest = () =>
  cached('manifest', () => fetchJson(MANIFEST_URL, value => manifestSchema.parse(value)));

const vanillaDetails = async (version: string) => {
  const entry = (await manifest()).versions.find(candidate => candidate.id === version);
  if (!entry) throw new AppError('version-unavailable', { version });
  return cached(`vanilla:${version}`, () =>
    fetchJson(entry.url, value => versionSchema.parse(value)),
  );
};

const JAVA_WAIT_MS = 400;

export const javaFor = async (version: string): Promise<number> => {
  try {
    return (await vanillaDetails(version)).javaVersion?.majorVersion ?? minimumJava(version);
  } catch (error) {
    if (
      error instanceof AppError &&
      ['offline', 'http-status', 'version-unavailable'].includes(error.code)
    ) {
      return minimumJava(version);
    }
    throw error;
  }
};

export const javaForSoon = (version: string): Promise<number> =>
  Promise.race([
    javaFor(version),
    new Promise<number>(resolve => setTimeout(resolve, JAVA_WAIT_MS, minimumJava(version))),
  ]);

const paperBuilds = (version: string) =>
  cached(`paper:${version}`, () =>
    fetchJson(`${PAPER_URL}/versions/${version}/builds`, value => paperBuildsSchema.parse(value)),
  );

const listVanilla = async (): Promise<VersionOption[]> =>
  (await manifest()).versions
    .filter(version => version.type === 'release' && atLeast(version.id, OLDEST_SERVER))
    .map(version => ({
      id: version.id,
      releasedAt: Date.parse(version.releaseTime),
      channel: 'stable',
      javaMajor: minimumJava(version.id),
    }));

const listPaper = async (): Promise<VersionOption[]> => {
  const project = await cached('paper', () =>
    fetchJson(PAPER_URL, value => paperProjectSchema.parse(value)),
  );
  const versions = Object.values(project.versions)
    .flat()
    .filter(isReleaseId)
    .sort((a, b) => compareVersions(b, a));
  const newest = await Promise.all(
    versions.slice(0, 4).map(async id => [id, await paperBuilds(id)] as const),
  );
  const beta = new Set(
    newest.filter(([, builds]) => !builds.some(b => b.channel === 'STABLE')).map(([id]) => id),
  );
  return versions.map(id => ({
    id,
    channel: beta.has(id) ? 'beta' : 'stable',
    javaMajor: minimumJava(id),
  }));
};

const listFabric = async (): Promise<VersionOption[]> =>
  (
    await cached('fabric', () =>
      fetchJson(`${FABRIC_URL}/game`, value => fabricGameSchema.parse(value)),
    )
  )
    .filter(version => version.stable)
    .map(version => ({
      id: version.version,
      channel: 'stable',
      javaMajor: minimumJava(version.version),
    }));

const LISTS: Record<CreatableKind, () => Promise<VersionOption[]>> = {
  vanilla: listVanilla,
  paper: listPaper,
  fabric: listFabric,
};

export const listVersions = (kind: CreatableKind): Promise<VersionOption[]> => LISTS[kind]();

const resolveVanilla = async (version: string): Promise<ServerDownload> => {
  const details = await vanillaDetails(version);
  const server = details.downloads.server;
  if (!server) throw new AppError('version-unavailable', { version });
  return {
    url: server.url,
    javaMajor: details.javaVersion?.majorVersion ?? minimumJava(version),
    verification: { hash: { algorithm: 'sha1', value: server.sha1 }, size: server.size },
  };
};

const resolvePaper = async (version: string): Promise<ServerDownload> => {
  const builds = await paperBuilds(version);
  const newestFirst = [...builds].sort((a, b) => b.id - a.id);
  const build = newestFirst.find(candidate => candidate.channel === 'STABLE') ?? newestFirst[0];
  const file = build?.downloads['server:default'];
  if (!file) throw new AppError('version-unavailable', { version });
  return {
    url: file.url,
    javaMajor: await javaFor(version),
    verification: { hash: { algorithm: 'sha256', value: file.checksums.sha256 }, size: file.size },
  };
};

const resolveFabric = async (version: string): Promise<ServerDownload> => {
  const newestStable = async (tool: 'loader' | 'installer'): Promise<string> => {
    const list = await cached(`fabric:${tool}`, () =>
      fetchJson(`${FABRIC_URL}/${tool}`, value => fabricToolSchema.parse(value)),
    );
    const chosen = list.find(entry => entry.stable) ?? list[0];
    if (!chosen) throw new AppError('version-unavailable', { version });
    return chosen.version;
  };
  const [loader, installer] = await Promise.all([
    newestStable('loader'),
    newestStable('installer'),
  ]);
  return {
    url: `${FABRIC_URL}/loader/${version}/${loader}/${installer}/server/jar`,
    javaMajor: await javaFor(version),
    verification: {},
  };
};

const RESOLVERS: Record<CreatableKind, (version: string) => Promise<ServerDownload>> = {
  vanilla: resolveVanilla,
  paper: resolvePaper,
  fabric: resolveFabric,
};

export const resolveServer = (kind: CreatableKind, version: string): Promise<ServerDownload> =>
  RESOLVERS[kind](version);
