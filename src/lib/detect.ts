import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ServerKind } from '@shared/types';
import { exists } from './files';
import { isReleaseId } from './version';
import { withZip, type ZipReader } from './zip';

export interface JarIdentity {
  kind: ServerKind;
  version?: string;
  dataVersion?: number;
}

const MAIN_CLASSES: [RegExp, ServerKind][] = [
  [/io\.papermc\.paperclip|com\.destroystokyo\.paperclip/, 'paper'],
  [/net\.fabricmc/, 'fabric'],
  [/org\.bukkit\.craftbukkit/, 'spigot'],
  [/net\.neoforged/, 'neoforge'],
  [/net\.minecraftforge|cpw\.mods/, 'forge'],
  [/net\.minecraft\./, 'vanilla'],
];

const cache = new Map<string, JarIdentity>();

const readVersionFile = async (
  zip: ZipReader,
): Promise<Pick<JarIdentity, 'version' | 'dataVersion'>> => {
  const file = await zip.read('version.json');
  if (!file) return {};
  const value = JSON.parse(file.toString('utf8')) as {
    id?: unknown;
    name?: unknown;
    world_version?: unknown;
  };
  const label = [value.id, value.name].find(item => typeof item === 'string');
  return {
    ...(typeof label === 'string' ? { version: label.split(/[ /]/)[0] ?? label } : {}),
    ...(typeof value.world_version === 'number' ? { dataVersion: value.world_version } : {}),
  };
};

const readFabricVersion = async (zip: ZipReader): Promise<string | undefined> =>
  /^game-version=(.+)$/m
    .exec((await zip.read('install.properties'))?.toString('utf8') ?? '')?.[1]
    ?.trim();

const readBundledVersion = async (zip: ZipReader): Promise<string | undefined> => {
  const list = (await zip.read('META-INF/versions.list'))?.toString('utf8') ?? '';
  const properties = (await zip.read('patch.properties'))?.toString('utf8') ?? '';
  return /\t([^\t]+)\t/.exec(list)?.[1] ?? /^version=(.+)$/m.exec(properties)?.[1]?.trim();
};

const readEmbeddedVersion = async (zip: ZipReader): Promise<string | undefined> =>
  /\x01\0.(1\.\d+(?:\.\d+)?)(?=[\x01-\x12])/s.exec(
    (await zip.read('net/minecraft/server/MinecraftServer.class'))?.toString('latin1') ?? '',
  )?.[1];

export const identifyJar = async (path: string): Promise<JarIdentity> => {
  const info = await stat(path);
  const key = `${path}|${info.size}|${info.mtimeMs}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const identity = await withZip(path, async (zip): Promise<JarIdentity> => {
    const manifest = (await zip.read('META-INF/MANIFEST.MF'))?.toString('utf8') ?? '';
    const mainClass = /^(?:Main|Launcher-Agent)-Class: (.+)$/m.exec(manifest)?.[1] ?? '';
    const kind = MAIN_CLASSES.find(([pattern]) => pattern.test(mainClass))?.[1] ?? 'unknown';
    const details = await readVersionFile(zip);
    const version =
      details.version ??
      (await readFabricVersion(zip)) ??
      (await readBundledVersion(zip)) ??
      (await readEmbeddedVersion(zip));
    return { ...details, kind, ...(version ? { version } : {}) };
  }).catch((): JarIdentity => ({ kind: 'unknown' }));
  cache.set(key, identity);
  return identity;
};

export const splitFolderName = (folder: string): { version?: string; name: string } => {
  const match = /^(\d+\.\d+(?:\.\d+)?)-(.+)$/.exec(folder);
  return match?.[1] && match[2] && isReleaseId(match[1])
    ? { version: match[1], name: match[2] }
    : { name: folder };
};

const JAR_PREFERENCE = [
  /^server\.jar$/i,
  /^fabric-server/i,
  /^paper/i,
  /^(craftbukkit|spigot|purpur)/i,
  /server/i,
];

export const chooseServerJar = (names: string[]): string | null => {
  const jars = names.filter(
    name => /^[^/]+\.jar$/i.test(name) && !/installer|buildtools/i.test(name),
  );
  for (const pattern of JAR_PREFERENCE) {
    const found = jars.find(name => pattern.test(name));
    if (found) return found;
  }
  return null;
};

export const matchPath = (names: string[], path: string): string | undefined => {
  const wanted = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  return names.find(name => name.toLowerCase() === wanted.toLowerCase());
};

export const findServerJar = async (
  serverDir: string,
  scriptJar?: string,
): Promise<string | null> => {
  const names = await readdir(serverDir);
  const named = scriptJar && matchPath(names, scriptJar);
  if (named) return named;
  if (scriptJar && (await exists(join(serverDir, scriptJar)))) return scriptJar;
  return chooseServerJar(names);
};

const detectForgeArguments = async (serverDir: string): Promise<JarIdentity | null> => {
  const roots: [string, ServerKind][] = [
    ['libraries/net/neoforged/neoforge', 'neoforge'],
    ['libraries/net/minecraftforge/forge', 'forge'],
  ];
  for (const [path, kind] of roots) {
    if (!(await exists(join(serverDir, path)))) continue;
    const [folder] = await readdir(join(serverDir, path));
    const version = kind === 'forge' ? folder?.split('-')[0] : undefined;
    return { kind, ...(version ? { version } : {}) };
  }
  return null;
};

export const identifyServer = async (
  serverDir: string,
  jar: string | null,
): Promise<JarIdentity> => {
  const forge = await detectForgeArguments(serverDir);
  if (forge) return forge;
  return jar ? identifyJar(join(serverDir, jar)) : { kind: 'unknown' };
};
