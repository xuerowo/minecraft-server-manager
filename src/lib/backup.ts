import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import type {
  BackupInfo,
  BackupReason,
  RestorePart,
  RestoreSelection,
  ServerKind,
} from '@shared/types';
import { chooseServerJar, matchPath } from './detect';
import {
  exists,
  freeSpace,
  isDirectory,
  listFiles,
  removeTree,
  renameWithRetry,
  toFileError,
} from './files';
import { parseScript, readCommand, SCRIPT_NAME, writeCommand } from './launchScript';
import {
  assertWorldName,
  classify,
  type ContentCategory,
  DIMENSION_FOLDERS,
  LEVEL_FILES,
  MOD_FOLDERS,
  otherWorlds,
  OVERWORLD_FOLDERS,
  PLAYER_LISTS,
  standaloneWorlds,
  worldFolders,
  worldsAmong,
} from './layout';
import { updateProperties } from './propertiesFile';
import { Swap } from './swap';
import { isStandaloneWorld } from './world/level';
import { createVerifiedZip, SourceChangedError, withZip, type ZipReader } from './zip';

const MANIFEST_NAME = 'worldstead-backup.json';
const RESTORE_PARTS: RestorePart[] = ['program', 'settings', 'playerLists', 'mods'];
const RETAINED_REASONS = new Set<BackupReason>(['manual', 'before-upgrade']);
const KEEP_RECENT = 24;
const KEEP_HOURLY = 24;
const KEEP_DAILY = 7;
const KEEP_WEEKLY = 4;
const ATTEMPTS = 3;
const SETTLE_MS = 1_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const manifestSchema = z.object({
  schema: z.literal(1),
  serverId: z.string(),
  serverKey: z.string().optional(),
  serverName: z.string(),
  reason: z.enum([
    'manual',
    'hourly',
    'after-stop',
    'before-restore',
    'before-upgrade',
    'before-replace',
    'before-mods',
  ]),
  createdAt: z.number(),
  version: z.string(),
  kind: z.string(),
  jar: z.string().nullable().optional(),
  worldName: z.string(),
  note: z.string(),
});

type Manifest = z.infer<typeof manifestSchema>;

export interface BackupSubject {
  id: string;
  key: string;
  name: string;
  directory: string;
  worldName: string;
  version: string;
  kind: ServerKind;
  jar: string | null;
}

export interface BackupHooks {
  withProgram?: boolean;
  signal?: AbortSignal;
  onProgress?: (stage: 'compressing' | 'verifying', done: number, total: number) => void;
}

const fileStamp = (at: number): string => {
  const date = new Date(at - new Date(at).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 23).replace('T', '_').replace(/[:.]/g, '-');
};

const worldsOnDisk = async (serverDir: string): Promise<string[]> => {
  const folders = (await readdir(serverDir)).filter(name => !name.startsWith('.'));
  const levels = folders.flatMap(name => LEVEL_FILES.map(file => `${name}/${file}`));
  const present = await Promise.all(levels.map(path => exists(join(serverDir, path))));
  return worldsAmong(levels.filter((_path, index) => present[index]));
};

export const otherWorldsIn = async (
  serverDir: string,
  worldName: string,
): Promise<ReadonlySet<string>> => {
  const worlds = await worldsOnDisk(serverDir);
  const checked = await Promise.all(worlds.map(name => isStandaloneWorld(join(serverDir, name))));
  const standalone = new Set(worlds.filter((_name, index) => checked[index]));
  return otherWorlds(worlds, worldName, folder => standalone.has(folder));
};

const writeBackup = async (
  backupsRoot: string,
  subject: BackupSubject,
  reason: BackupReason,
  note = '',
  hooks: BackupHooks = {},
): Promise<string> => {
  const createdAt = Date.now();
  assertWorldName(subject.worldName);
  const others = await otherWorldsIn(subject.directory, subject.worldName);
  const categoryOf = (path: string) => classify(path, subject.worldName, others);
  const files = await listFiles(
    subject.directory,
    path => path !== MANIFEST_NAME && categoryOf(path) !== 'skip',
  );
  const included = files.filter(
    file => categoryOf(file.path) !== 'program' || reason === 'before-upgrade' || hooks.withProgram,
  );
  const total = included.reduce((sum, file) => sum + file.size, 0);
  if ((await freeSpace(backupsRoot)) < total + 200 * 1024 * 1024) throw new AppError('disk-full');

  const manifest: Manifest = {
    schema: 1,
    serverId: subject.id,
    serverKey: subject.key,
    serverName: subject.name,
    reason,
    createdAt,
    version: subject.version,
    kind: subject.kind,
    jar: subject.jar,
    worldName: subject.worldName,
    note,
  };
  const path = join(backupsRoot, subject.id, `${fileStamp(createdAt)}_${reason}.zip`);
  await createVerifiedZip(
    path,
    included.map(file => ({
      absolute: join(subject.directory, file.path),
      name: file.path,
      size: file.size,
      modifiedAt: file.modifiedAt,
    })),
    {
      extra: [{ name: MANIFEST_NAME, content: JSON.stringify(manifest, null, 2) }],
      onCompress: (done, size) => hooks.onProgress?.('compressing', done, size),
      onVerify: (done, size) => hooks.onProgress?.('verifying', done, size),
      ...(hooks.signal ? { signal: hooks.signal } : {}),
    },
  );
  return path;
};

export const createBackup = async (...request: Parameters<typeof writeBackup>): Promise<string> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await writeBackup(...request);
    } catch (error) {
      if (!(error instanceof SourceChangedError)) throw error;
      if (attempt === ATTEMPTS) throw new AppError('backup-incomplete', {}, { cause: error });
      await setTimeout(SETTLE_MS);
    }
  }
};

const readManifest = async (zip: ZipReader): Promise<Manifest | null> => {
  const text = await zip.read(MANIFEST_NAME);
  if (!text) return null;
  try {
    return manifestSchema.parse(JSON.parse(text.toString('utf8')));
  } catch (error) {
    throw new AppError('backup-corrupt', {}, { cause: error });
  }
};

const topOf = (path: string): string => path.split('/')[0] ?? path;

interface Archive {
  manifest: Manifest | null;
  worlds: string[];
  parts: RestorePart[];
  withoutMods: boolean;
  categoriesFor: (worldName: string) => (path: string) => ContentCategory;
}

const jarInScript = (script: Buffer | null): string | undefined => {
  if (!script) return undefined;
  try {
    const [flag, jar] = parseScript(script.toString('utf8')).target;
    return flag === '-jar' ? jar : undefined;
  } catch {
    return undefined;
  }
};

const holdsProgram = async (
  zip: ZipReader,
  names: string[],
  recorded: string | null | undefined,
): Promise<boolean> => {
  const programs = names.filter(name => !name.includes('/'));
  const jar = recorded === undefined ? jarInScript(await zip.read(SCRIPT_NAME)) : recorded;
  if (jar === null) return false;
  return jar === undefined
    ? chooseServerJar(programs) !== null
    : matchPath(programs, jar) !== undefined;
};

const describeArchive = async (zip: ZipReader): Promise<Archive> => {
  const manifest = await readManifest(zip);
  const names = zip.entries.filter(entry => !entry.directory).map(entry => entry.name);
  const all = worldsAmong(names);
  const holds = (folder: string, inner: string[]): boolean =>
    names.some(name => inner.some(path => name.startsWith(`${folder}/${path}/`)));
  const isStandalone = (folder: string): boolean =>
    holds(folder, OVERWORLD_FOLDERS) || !holds(folder, DIMENSION_FOLDERS);
  const recorded = manifest?.worldName.toLowerCase();
  const worlds =
    recorded === undefined
      ? standaloneWorlds(all, isStandalone)
      : all.filter(name => name.toLowerCase() === recorded);
  const categoriesFor: Archive['categoriesFor'] = worldName => {
    const others = otherWorlds(all, worldName, isStandalone);
    return path => {
      if (path === MANIFEST_NAME) return 'skip';
      const category = classify(path, worldName, others);
      const unknown =
        manifest === null && path.includes('/') && topOf(path).toLowerCase() !== 'config';
      return category === 'settings' && unknown ? 'skip' : category;
    };
  };
  const found = new Set(names.map(categoriesFor(manifest?.worldName ?? worlds[0] ?? 'world')));
  const program = found.has('program') && (await holdsProgram(zip, names, manifest?.jar));
  const takesMods = manifest?.kind === 'fabric' || manifest?.kind === 'paper';
  return {
    manifest,
    worlds,
    parts: RESTORE_PARTS.filter(part =>
      part === 'program' ? program : found.has(part) || (part === 'mods' && takesMods),
    ),
    withoutMods: takesMods && !found.has('mods'),
    categoriesFor,
  };
};

const STAMP = /(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3}Z)/;

const stampedTime = (name: string): number | undefined => {
  const [, hour, minute, second, rest] = STAMP.exec(name) ?? [];
  const time = Date.parse(`${hour}:${minute}:${second}.${rest}`);
  return Number.isNaN(time) ? undefined : time;
};

export interface BackupOwner {
  id: string;
  name: string;
  key?: string;
  directory?: string;
}

interface Inspected {
  info: BackupInfo;
  serverKey?: string;
}

const PARTIAL = /^\d{4}-\d{2}-\d{2}_.*\.zip\.partial$/;

const isArchive = (name: string): boolean => /\.zip$/i.test(name);

export class BackupStore {
  readonly pinned = new Set<string>();
  private readonly cache = new Map<string, Inspected & { size: number; mtime: number }>();

  constructor(private root: string) {}

  get directory(): string {
    return this.root;
  }

  relocate(root: string): void {
    this.root = root;
    this.cache.clear();
  }

  private async inspect(path: string, owner: BackupOwner): Promise<BackupInfo | null> {
    const file = await stat(path).catch(() => null);
    if (!file) return null;
    const { size, mtimeMs } = file;
    const hit = this.cache.get(path);
    const known = hit?.size === size && hit.mtime === mtimeMs;
    const { info, serverKey } = known ? hit : await this.read(path, owner, size, mtimeMs);
    return {
      ...info,
      expires: info.expires && owner.key !== undefined && serverKey === owner.key,
    };
  }

  private async read(
    path: string,
    owner: BackupOwner,
    size: number,
    mtime: number,
  ): Promise<Inspected> {
    const createdAt = stampedTime(path) ?? mtime;
    const label = basename(path, '.zip');
    const base = { id: path, serverId: owner.id, serverName: owner.name, createdAt, size };
    try {
      const inspected = await withZip(path, async (zip): Promise<Inspected> => {
        const { manifest, worlds, parts, withoutMods } = await describeArchive(zip);
        const details = manifest ?? {
          reason: 'manual' as const,
          version: '',
          note: label.replace(STAMP, '').replace(/^[\d_]+$/, ''),
        };
        return {
          info: {
            ...base,
            serverName: manifest?.serverName ?? owner.name,
            createdAt: manifest?.createdAt ?? createdAt,
            reason: details.reason,
            version: details.version,
            note: details.note,
            worlds,
            parts,
            ...(withoutMods ? { withoutMods } : {}),
            legacy: manifest === null,
            expires: manifest !== null && !RETAINED_REASONS.has(manifest.reason),
          },
          ...(manifest?.serverKey ? { serverKey: manifest.serverKey } : {}),
        };
      });
      this.cache.set(path, { ...inspected, size, mtime });
      return inspected;
    } catch {
      return {
        info: {
          ...base,
          reason: 'manual',
          version: '',
          worlds: [],
          note: label,
          parts: [],
          legacy: false,
          expires: false,
          damaged: true,
        },
      };
    }
  }

  private async inFolder(folder: string, owner: BackupOwner): Promise<BackupInfo[]> {
    if (!(await isDirectory(folder))) return [];
    const archives = (await readdir(folder)).filter(isArchive);
    const found = await Promise.all(archives.map(name => this.inspect(join(folder, name), owner)));
    return found.filter(info => info !== null);
  }

  async list(owner: BackupOwner): Promise<BackupInfo[]> {
    const [current, old] = await Promise.all([
      this.inFolder(join(this.root, owner.id), owner),
      owner.directory ? this.inFolder(join(owner.directory, 'backups'), owner) : [],
    ]);
    return [...current, ...old].sort((a, b) => b.createdAt - a.createdAt);
  }

  async listAll(owners: ReadonlyMap<string, BackupOwner> = new Map()): Promise<BackupInfo[]> {
    if (!(await exists(this.root))) return [];
    const folders = (await readdir(this.root, { withFileTypes: true })).filter(entry =>
      entry.isDirectory(),
    );
    const lists = folders.map(({ name }) =>
      this.inFolder(join(this.root, name), owners.get(name) ?? { id: name, name }),
    );
    return (await Promise.all(lists)).flat();
  }

  async prune(limitBytes: number, owners: ReadonlyMap<string, BackupOwner>): Promise<BackupInfo[]> {
    const removable = (await this.listAll(owners)).filter(
      info => info.expires && !this.pinned.has(info.id),
    );
    const doomed = selectExpired(removable, limitBytes);
    for (const info of doomed) {
      await removeTree(info.id);
      this.cache.delete(info.id);
    }
    return doomed;
  }

  async rescue(owner: BackupOwner & { directory: string }): Promise<void> {
    const folder = join(owner.directory, 'backups');
    if (!(await isDirectory(folder))) return;
    const destination = join(this.root, owner.id);
    for (const name of (await readdir(folder)).filter(isArchive)) {
      await mkdir(destination, { recursive: true });
      let target = join(destination, name);
      for (let copy = 2; await exists(target); copy++)
        target = join(destination, `${basename(name, extname(name))}-${copy}.zip`);
      const partial = `${target}.partial`;
      try {
        await copyFile(join(folder, name), partial);
        await renameWithRetry(partial, target);
      } catch (error) {
        await removeTree(partial);
        throw toFileError(error, name);
      }
    }
  }

  async sweep(): Promise<void> {
    if (!(await exists(this.root))) return;
    for (const folder of await readdir(this.root)) {
      const directory = join(this.root, folder);
      if (!(await isDirectory(directory))) continue;
      for (const name of (await readdir(directory)).filter(file => PARTIAL.test(file)))
        await removeTree(join(directory, name));
    }
  }
}

const localDay = (at: number): number =>
  Math.floor((at - new Date(at).getTimezoneOffset() * 60_000) / DAY_MS);

const weekOf = (at: number): number => Math.floor((localDay(at) + 3) / 7);

const keepBySchedule = (newestFirst: BackupInfo[]): Set<string> => {
  const kept = new Set(newestFirst.slice(0, KEEP_RECENT).map(info => info.id));
  const keepPerPeriod = (period: (at: number) => number, count: number): void => {
    const seen = new Set<number>();
    for (const info of newestFirst) {
      const key = period(info.createdAt);
      if (seen.has(key)) continue;
      if (seen.size >= count) break;
      seen.add(key);
      kept.add(info.id);
    }
  };
  keepPerPeriod(at => Math.floor(at / HOUR_MS), KEEP_HOURLY);
  keepPerPeriod(localDay, KEEP_DAILY);
  keepPerPeriod(weekOf, KEEP_WEEKLY);
  return kept;
};

export const selectExpired = (automatic: BackupInfo[], limitBytes: number): BackupInfo[] => {
  const groups = Map.groupBy(automatic, info => info.serverId);
  const kept: BackupInfo[] = [];
  const newestIds = new Set<string>();
  for (const group of groups.values()) {
    const newestFirst = group.toSorted((a, b) => b.createdAt - a.createdAt);
    const scheduled = keepBySchedule(newestFirst);
    kept.push(...newestFirst.filter(info => scheduled.has(info.id)));
    if (newestFirst[0]) newestIds.add(newestFirst[0].id);
  }
  let total = kept.reduce((sum, info) => sum + info.size, 0);
  const survivors = new Set(kept.map(info => info.id));
  for (const info of kept.toSorted((a, b) => a.createdAt - b.createdAt)) {
    if (total <= limitBytes) break;
    if (newestIds.has(info.id)) continue;
    survivors.delete(info.id);
    total -= info.size;
  }
  return automatic.filter(info => !survivors.has(info.id));
};

export interface RestoreOptions extends BackupHooks {
  currentJar?: string | null;
  onExtract?: (done: number, total: number) => void;
  protect?: () => Promise<string>;
  beforeReplace?: (stage: string) => Promise<void>;
}

const assertProtected = async (
  safeCopy: string,
  serverDir: string,
  targets: string[],
): Promise<void> => {
  const kept = await withZip(safeCopy, zip =>
    Promise.resolve(new Set(zip.entries.map(entry => entry.name))),
  );
  const folded = targets.map(target => target.toLowerCase());
  const doomed = await listFiles(serverDir, path => {
    const name = path.toLowerCase();
    return folded.some(
      target => name === target || name.startsWith(`${target}/`) || target.startsWith(`${name}/`),
    );
  });
  const lost = doomed.find(({ path }) => !path.endsWith('/session.lock') && !kept.has(path));
  if (lost) throw new AppError('restore-unprotected', { file: lost.path });
};

const mergeLaunchScript = async (stage: string, serverDir: string): Promise<void> => {
  if (!(await exists(join(stage, SCRIPT_NAME)))) return;
  const [archived, live] = await Promise.all([readCommand(stage), readCommand(serverDir)]);
  await writeCommand(stage, { ...archived, java: live.java, target: live.target });
};

export const restoreBackup = async (
  archive: string,
  serverDir: string,
  liveWorldName: string,
  selection: RestoreSelection,
  options: RestoreOptions = {},
): Promise<void> =>
  withZip(archive, async zip => {
    const { manifest, worlds, parts, categoriesFor } = await describeArchive(zip);
    const { world } = selection;
    if (world !== null && !worlds.includes(world)) throw new AppError('archive-no-world');
    if (selection.program && !parts.includes('program')) throw new AppError('jar-missing');
    const categoryOf = categoriesFor(world ?? manifest?.worldName ?? worlds[0] ?? 'world');
    const current = new Set((await worldsOnDisk(serverDir)).map(name => name.toLowerCase()));
    const wanted = (path: string): boolean => {
      if (selection.program && path === SCRIPT_NAME) return true;
      const category = categoryOf(path);
      if (category === 'world') return world !== null;
      if (category === 'settings' && current.has(topOf(path).toLowerCase())) return false;
      return category !== 'skip' && selection[category];
    };
    const worldTargets: string[] = [];
    if (world !== null) {
      assertWorldName(world);
      const separate = new Set(
        [...(await otherWorldsIn(serverDir, world))].map(name => name.toLowerCase()),
      );
      const clash = zip.entries
        .filter(({ name }) => categoryOf(name) === 'world')
        .map(({ name }) => topOf(name))
        .find(name => separate.has(name.toLowerCase()));
      if (clash !== undefined) throw new AppError('restore-would-overwrite', { name: clash });
      worldTargets.push(...worldFolders(world).filter(name => !separate.has(name.toLowerCase())));
    }
    const needed = zip.entries
      .filter(entry => wanted(entry.name))
      .reduce((sum, entry) => sum + entry.size, 0);
    if ((await freeSpace(serverDir)) < needed + 200 * 1024 * 1024) throw new AppError('disk-full');

    const safeCopy = await options.protect?.();
    const swap = new Swap(serverDir);
    try {
      await swap.prepare();
      await zip.extract(
        swap.stage,
        name => (wanted(name) ? name : null),
        options.onExtract,
        options.signal,
      );
      const activeWorld = world ?? liveWorldName;
      const properties = join(swap.stage, 'server.properties');
      if (activeWorld !== liveWorldName && !(await exists(properties)))
        await copyFile(join(serverDir, 'server.properties'), properties);
      if (await exists(properties))
        await updateProperties(swap.stage, { 'level-name': activeWorld });
      if (!selection.program) await mergeLaunchScript(swap.stage, serverDir);

      const targets = new Set(
        (await listFiles(swap.stage)).map(({ path }) =>
          ['world', 'mods'].includes(categoryOf(path)) ? topOf(path) : path,
        ),
      );
      const covers = (part: RestorePart): boolean => selection[part] && parts.includes(part);
      worldTargets.forEach(folder => targets.add(folder));
      if (covers('playerLists')) PLAYER_LISTS.forEach(file => targets.add(file));
      if (covers('mods')) MOD_FOLDERS.forEach(folder => targets.add(folder));
      if (selection.program && options.currentJar) targets.add(options.currentJar);
      if (targets.size === 0) throw new AppError('archive-no-world');
      if (safeCopy !== undefined) await assertProtected(safeCopy, serverDir, [...targets]);
      await options.beforeReplace?.(swap.stage);
      await swap.apply([...targets]);
    } catch (error) {
      await swap.discardStage();
      throw error;
    }
  });
