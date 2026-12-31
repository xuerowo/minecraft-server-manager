import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import type { BackupInfo, BackupReason, RestoreSelection, ServerKind } from '@shared/types';
import { exists, freeSpace, isDirectory, listFiles, removeTree } from './files';
import { classify, worldFolders } from './layout';
import { updateProperties } from './propertiesFile';
import { Swap } from './swap';
import { createVerifiedZip, withZip, type ZipReader } from './zip';

const MANIFEST_NAME = 'worldstead-backup.json';
const RETAINED_REASONS = new Set<BackupReason>(['manual', 'before-upgrade']);
const KEEP_RECENT = 24;
const KEEP_DAILY = 7;
const KEEP_WEEKLY = 4;
const DAY_MS = 86_400_000;

const manifestSchema = z.object({
  schema: z.literal(1),
  serverId: z.string(),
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
  worldName: z.string(),
  note: z.string(),
  programFiles: z.array(z.string()),
});

type Manifest = z.infer<typeof manifestSchema>;

export interface BackupSubject {
  id: string;
  name: string;
  directory: string;
  worldName: string;
  version: string;
  kind: ServerKind;
}

export interface BackupHooks {
  signal?: AbortSignal;
  onProgress?: (stage: 'compressing' | 'verifying', done: number, total: number) => void;
}

const fileStamp = (at: number): string => {
  const date = new Date(at - new Date(at).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 23).replace('T', '_').replace(/[:.]/g, '-');
};

export const createBackup = async (
  backupsRoot: string,
  subject: BackupSubject,
  reason: BackupReason,
  note = '',
  hooks: BackupHooks = {},
): Promise<string> => {
  const createdAt = Date.now();
  const files = await listFiles(
    subject.directory,
    path => classify(path, subject.worldName) !== 'skip',
  );
  const included = files.filter(file => {
    const category = classify(file.path, subject.worldName);
    return category !== 'program' || reason === 'before-upgrade';
  });
  const total = included.reduce((sum, file) => sum + file.size, 0);
  if ((await freeSpace(backupsRoot)) < total + 200 * 1024 * 1024) throw new AppError('disk-full');

  const manifest: Manifest = {
    schema: 1,
    serverId: subject.id,
    serverName: subject.name,
    reason,
    createdAt,
    version: subject.version,
    kind: subject.kind,
    worldName: subject.worldName,
    note,
    programFiles: included
      .filter(file => classify(file.path, subject.worldName) === 'program')
      .map(file => file.path),
  };
  const path = join(backupsRoot, subject.id, `${fileStamp(createdAt)}_${reason}.zip`);
  await createVerifiedZip(
    path,
    included.map(file => ({
      absolute: join(subject.directory, file.path),
      name: file.path,
      size: file.size,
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

const readManifest = async (zip: ZipReader): Promise<Manifest | null> => {
  const text = await zip.read(MANIFEST_NAME);
  if (!text) return null;
  const parsed = manifestSchema.safeParse(JSON.parse(text.toString('utf8')));
  if (!parsed.success) throw new AppError('backup-corrupt');
  return parsed.data;
};

const guessWorldName = (zip: ZipReader): string => {
  const levels = zip.entries
    .map(entry => /^([^/]+)\/level\.dat$/.exec(entry.name)?.[1])
    .filter((name): name is string => name !== undefined);
  return levels.find(name => !/_(nether|the_end)$/.test(name)) ?? levels[0] ?? 'world';
};

const STAMP = /(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3}Z)/;

const stampedTime = (name: string): number | undefined => {
  const [, hour, minute, second, rest] = STAMP.exec(name) ?? [];
  const time = Date.parse(`${hour}:${minute}:${second}.${rest}`);
  return Number.isNaN(time) ? undefined : time;
};

export class BackupStore {
  private readonly cache = new Map<string, { size: number; mtime: number; info: BackupInfo }>();

  constructor(private root: string) {}

  get directory(): string {
    return this.root;
  }

  relocate(root: string): void {
    this.root = root;
    this.cache.clear();
  }

  private async inspect(
    path: string,
    owner: { id: string; name: string },
    legacy: boolean,
  ): Promise<BackupInfo | null> {
    const { size, mtimeMs } = await stat(path);
    const hit = this.cache.get(path);
    if (hit?.size === size && hit.mtime === mtimeMs) return hit.info;
    const info = await withZip(path, async (zip): Promise<BackupInfo> => {
      const manifest = await readManifest(zip);
      const worldName = manifest?.worldName ?? guessWorldName(zip);
      return {
        id: path,
        serverId: owner.id,
        serverName: manifest?.serverName ?? owner.name,
        reason: manifest?.reason ?? 'manual',
        createdAt: manifest?.createdAt ?? stampedTime(path) ?? mtimeMs,
        size,
        version: manifest?.version ?? '',
        worldName,
        note:
          manifest?.note ??
          (legacy
            ? basename(path, '.zip')
                .replace(STAMP, '')
                .replace(/^[\d_]+$/, '')
            : ''),
        includesConfig: zip.entries.some(
          entry => classify(entry.name, worldName) === 'settings' && entry.name !== MANIFEST_NAME,
        ),
        legacy,
        expires: manifest ? !RETAINED_REASONS.has(manifest.reason) : false,
      };
    }).catch((error: unknown) => {
      if (!(error instanceof AppError)) throw error;
      if (error.code === 'backup-not-found') return null;
      if (!['archive-corrupt', 'backup-corrupt'].includes(error.code)) throw error;
      return {
        id: path,
        serverId: owner.id,
        serverName: owner.name,
        reason: 'manual' as const,
        createdAt: stampedTime(path) ?? mtimeMs,
        size,
        version: '',
        worldName: '',
        note: basename(path, '.zip'),
        includesConfig: false,
        legacy,
        expires: false,
        damaged: true,
      };
    });
    if (info) this.cache.set(path, { size, mtime: mtimeMs, info });
    return info;
  }

  private async inFolder(
    folder: string,
    owner: { id: string; name: string },
    legacy: boolean,
  ): Promise<BackupInfo[]> {
    if (!(await isDirectory(folder))) return [];
    const archives = (await readdir(folder)).filter(name => name.toLowerCase().endsWith('.zip'));
    const found = await Promise.all(
      archives.map(name => this.inspect(join(folder, name), owner, legacy)),
    );
    return found.filter(info => info !== null);
  }

  async list(owner: { id: string; name: string; directory?: string }): Promise<BackupInfo[]> {
    const [current, legacy] = await Promise.all([
      this.inFolder(join(this.root, owner.id), owner, false),
      owner.directory ? this.inFolder(join(owner.directory, 'backups'), owner, true) : [],
    ]);
    return [...current, ...legacy].sort((a, b) => b.createdAt - a.createdAt);
  }

  async listAll(): Promise<BackupInfo[]> {
    if (!(await exists(this.root))) return [];
    const folders = (await readdir(this.root, { withFileTypes: true })).filter(entry =>
      entry.isDirectory(),
    );
    return (await Promise.all(folders.map(({ name }) => this.list({ id: name, name })))).flat();
  }

  async prune(limitBytes: number, activeIds: ReadonlySet<string>): Promise<BackupInfo[]> {
    const removable = (await this.listAll()).filter(
      info => info.expires && activeIds.has(info.serverId),
    );
    const doomed = selectExpired(removable, limitBytes);
    for (const info of doomed) {
      await removeTree(info.id);
      this.cache.delete(info.id);
    }
    return doomed;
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
  program?: boolean;
  onExtract?: (done: number, total: number) => void;
}

export const restoreBackup = async (
  archive: string,
  serverDir: string,
  liveWorldName: string,
  selection: RestoreSelection,
  options: RestoreOptions = {},
): Promise<void> =>
  withZip(archive, async zip => {
    const manifest = await readManifest(zip);
    const archivedWorld = manifest?.worldName ?? guessWorldName(zip);
    const rename = (path: string): string => {
      const [top = '', ...rest] = path.split('/');
      const index = worldFolders(archivedWorld).indexOf(top);
      return index === -1 ? path : [worldFolders(liveWorldName)[index], ...rest].join('/');
    };
    const wanted = (path: string): boolean => {
      if (path === MANIFEST_NAME) return false;
      const category = classify(path, archivedWorld);
      if (category === 'skip') return false;
      return category === 'program' ? options.program === true : selection[category];
    };
    if (
      selection.world &&
      !zip.entries.some(entry => entry.name === `${archivedWorld}/level.dat`)
    ) {
      throw new AppError('archive-no-world');
    }
    const needed = zip.entries
      .filter(entry => wanted(entry.name))
      .reduce((sum, entry) => sum + entry.size, 0);
    if ((await freeSpace(serverDir)) < needed + 200 * 1024 * 1024) throw new AppError('disk-full');

    const swap = new Swap(serverDir);
    try {
      await swap.prepare();
      await zip.extract(
        swap.stage,
        name => (wanted(name) ? rename(name) : null),
        options.onExtract,
        options.signal,
      );
      if (selection.settings && (await exists(join(swap.stage, 'server.properties')))) {
        await updateProperties(swap.stage, { 'level-name': liveWorldName });
      }
      const staged = await listFiles(swap.stage);
      const targets = new Set(
        staged.map(file => {
          const top = file.path.split('/')[0] ?? file.path;
          return ['world', 'mods'].includes(classify(file.path, liveWorldName)) ? top : file.path;
        }),
      );
      if (selection.world) worldFolders(liveWorldName).forEach(folder => targets.add(folder));
      if (targets.size === 0) throw new AppError('archive-no-world');
      await swap.apply([...targets]);
    } catch (error) {
      await swap.discard();
      throw error;
    }
  });
