import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '@shared/errors';
import type { InstalledMod } from '@shared/types';
import { mapLimit } from './concurrency';
import { modsFolder, type ModsContext } from './context';
import { findIssues, providersOf, type ActiveMod } from './issues';
import { inspectJar, type JarInfo } from './jar';
import {
  fetchLatestByHash,
  fetchProjects,
  fetchVersionsByHash,
  isUpdate,
  type ModrinthProject,
  type ModrinthVersion,
  type ReleaseChannel,
} from './modrinth';
import { recoverInterrupted } from './transaction';

export const DISABLED_SUFFIX = '.disabled';
const JAR = /\.jar(\.disabled)?$/i;
const LOOKUP_TIMEOUT_MS = 10_000;

export interface Published {
  project: ModrinthProject;
  version: ModrinthVersion;
}

export interface ScannedMod extends JarInfo {
  file: string;
  enabled: boolean;
}

const published = new Map<string, Published>();

export const publishedAs = (mod: ScannedMod): Published | undefined => published.get(mod.sha512);

export const scanMods = async (context: ModsContext): Promise<ScannedMod[]> => {
  await recoverInterrupted(context);
  const folder = modsFolder(context);
  const names = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return mapLimit(
    names.filter(name => JAR.test(name)),
    4,
    async file => ({
      ...(await inspectJar(join(folder, file), context.kind)),
      file,
      enabled: !file.toLowerCase().endsWith(DISABLED_SUFFIX),
    }),
  );
};

export const activeMods = (mods: readonly ScannedMod[]): ActiveMod[] =>
  mods.flatMap(({ file, enabled, metadata }) => (enabled && metadata ? [{ file, metadata }] : []));

export const identify = async (
  mods: readonly ScannedMod[],
  signal?: AbortSignal,
): Promise<void> => {
  const hashes = mods.map(mod => mod.sha512).filter(hash => !published.has(hash));
  if (hashes.length === 0) return;
  const versions = await fetchVersionsByHash(hashes, signal);
  const projects = await fetchProjects(
    Object.values(versions).map(version => version.project_id),
    signal,
  );
  for (const [hash, version] of Object.entries(versions)) {
    const project = projects.find(({ id }) => id === version.project_id);
    if (project) published.set(hash, { project, version });
  }
};

const tryIdentify = async (mods: readonly ScannedMod[], signal?: AbortSignal): Promise<boolean> => {
  const timeout = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
  try {
    await identify(mods, signal ? AbortSignal.any([signal, timeout]) : timeout);
    return true;
  } catch (error) {
    if (signal?.aborted || !(error instanceof AppError)) throw error;
    return false;
  }
};

const clientNeededFiles = (mods: readonly ScannedMod[], context: ModsContext): Set<string> => {
  const active = activeMods(mods);
  const needed = new Set<string>();
  const byFile = new Map(mods.map(mod => [mod.file, mod]));
  const visit = (mod: ScannedMod): void => {
    if (needed.has(mod.file)) return;
    needed.add(mod.file);
    if (context.kind !== 'fabric' || !mod.enabled) return;
    for (const id of Object.keys(mod.metadata?.depends ?? {})) {
      for (const { file } of providersOf(active, id)) {
        const provider = byFile.get(file);
        const side = provider && publishedAs(provider)?.project.client_side;
        if (provider && side !== undefined && side !== 'unsupported') visit(provider);
      }
    }
  };
  mods.filter(mod => publishedAs(mod)?.project.client_side === 'required').forEach(visit);
  return needed;
};

const describeMods = (context: ModsContext, mods: readonly ScannedMod[]): InstalledMod[] => {
  const issues = findIssues(activeMods(mods), context.kind, context.version);
  const needed = clientNeededFiles(mods, context);
  return mods
    .map((mod): InstalledMod => {
      const { file, enabled, metadata } = mod;
      const source = publishedAs(mod);
      const found = issues.get(file);
      const missing = found?.missing ?? [];
      const problem = !metadata
        ? 'unreadable'
        : found?.wrongVersion
          ? 'wrong-version'
          : missing.length > 0
            ? 'missing-dependency'
            : undefined;
      const side = source?.project.client_side;
      return {
        file,
        enabled,
        name: source?.project.title ?? metadata?.name ?? file.replace(JAR, ''),
        version: source?.version.version_number ?? metadata?.version ?? '',
        ...(source ? { projectId: source.project.id, slug: source.project.slug } : {}),
        ...(source?.project.icon_url ? { iconUrl: source.project.icon_url } : {}),
        ...(side && side !== 'unknown' ? { clientNeeded: needed.has(file) } : {}),
        ...(problem ? { problem } : {}),
        ...(missing.length > 0 ? { missing } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

export interface InstalledList {
  mods: InstalledMod[];
  lookedUp: boolean;
}

export const listInstalled = async (
  context: ModsContext,
  options: { signal?: AbortSignal; lookUp?: boolean } = {},
): Promise<InstalledList> => {
  const mods = await scanMods(context);
  const lookedUp = options.lookUp !== false && (await tryIdentify(mods, options.signal));
  return { mods: describeMods(context, mods), lookedUp };
};

const findUpdates = async (
  context: ModsContext,
  mods: readonly ScannedMod[],
  signal?: AbortSignal,
): Promise<{ updates: Map<string, ModrinthVersion>; checked: Set<string> }> => {
  const updates = new Map<string, ModrinthVersion>();
  const checked = new Set<string>();
  let pending = mods.filter(publishedAs).map(mod => mod.sha512);
  for (const channel of ['release', 'beta', 'alpha'] satisfies ReleaseChannel[]) {
    if (pending.length === 0) break;
    const latest = await fetchLatestByHash(pending, channel, context.kind, context.version, signal);
    for (const mod of mods) {
      const candidate = latest[mod.sha512];
      const current = publishedAs(mod)?.version;
      if (candidate) checked.add(mod.file);
      if (candidate && current && isUpdate(current, candidate, context.kind, context.version))
        updates.set(mod.file, candidate);
    }
    pending = pending.filter(hash => !latest[hash]);
  }
  return { updates, checked };
};

export const checkUpdates = async (
  context: ModsContext,
  options: { signal?: AbortSignal } = {},
): Promise<InstalledMod[]> => {
  const mods = await scanMods(context);
  await identify(mods, options.signal);
  const { updates, checked } = await findUpdates(context, mods, options.signal);
  return describeMods(context, mods).map(mod => {
    const latest = updates.get(mod.file);
    return {
      ...mod,
      ...(latest ? { update: { versionId: latest.id, version: latest.version_number } } : {}),
      ...(checked.has(mod.file) ? {} : { updateUnknown: true }),
    };
  });
};
