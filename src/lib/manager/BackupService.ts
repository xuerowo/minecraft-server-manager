import { EventEmitter } from 'node:events';
import { AppError, toErrorInfo } from '@shared/errors';
import type { BackupInfo, BackupReason, BackupUsage, RestoreSelection } from '@shared/types';
import { join } from 'node:path';
import { BackupStore, createBackup, restoreBackup, type BackupOwner } from '../backup';
import { exists, freeSpace } from '../files';
import { atLeast } from '../version';
import { readLevel } from '../world/level';
import type { ManagedServer } from './ManagedServer';
import type { ServerManager } from './ServerManager';
import type { TaskContext } from './tasks';

const HOUR_MS = 60 * 60_000;
const SCHEDULE_CHECK_MS = 60_000;
const SAVE_TIMEOUT_MS = 90_000;
const SAVING_PAUSED =
  /^(?:Automatic saving is now disabled|Turned off world auto-saving|Saving is already turned off)/i;
const GIGABYTE = 1024 ** 3;

export class BackupService extends EventEmitter<{
  failed: [ManagedServer, unknown];
  changed: [string];
}> {
  readonly store: BackupStore;
  private readonly lastBackupAt = new Map<string, number>();
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly manager: ServerManager,
    directory: string,
    private limitGb: () => number,
    private readonly trash: (path: string) => Promise<void>,
  ) {
    super();
    this.store = new BackupStore(directory);
    this.timer = setInterval(() => void this.runSchedule(), SCHEDULE_CHECK_MS);
    void this.sweep();
    manager.beforeRemoval(server => this.store.rescue(this.ownerOf(server)));
    manager.on('exit', (server, exit) => {
      const played = exit.outcome === 'clean' && server.readyAt !== undefined;
      if (played && server.meta.options.autoBackup && !manager.isRestarting(server.id))
        void this.automatic(server, 'after-stop');
    });
  }

  relocate(directory: string): void {
    this.store.relocate(directory);
    void this.sweep();
  }

  private async sweep(): Promise<void> {
    await this.store
      .sweep()
      .catch((error: unknown) => this.manager.emit('fault', 'backup-sweep', error));
  }

  private ownerOf(server: ManagedServer): BackupOwner & { directory: string } {
    const { id, name, directory, meta } = server;
    return { id, name, directory, key: meta.data.key };
  }

  private owners(): Map<string, BackupOwner> {
    return new Map(this.manager.all().map(server => [server.id, this.ownerOf(server)]));
  }

  dispose(): void {
    clearInterval(this.timer);
  }

  private async runSchedule(): Promise<void> {
    for (const server of this.manager.all()) {
      if (
        server.state !== 'running' ||
        !server.meta.options.autoBackup ||
        !server.meta.data.playedSinceBackup
      )
        continue;
      const since = Math.max(this.lastBackupAt.get(server.id) ?? 0, server.readyAt ?? Date.now());
      if (Date.now() - since >= HOUR_MS && !this.manager.tasks.forServer(server.id))
        await this.automatic(server, 'hourly');
    }
  }

  private async automatic(server: ManagedServer, reason: BackupReason): Promise<void> {
    await this.create(server.id, reason).catch(() => undefined);
  }

  async create(id: string, reason: BackupReason, note = ''): Promise<string> {
    try {
      return await this.perform(id, reason, note);
    } catch (error) {
      const { code, params } = toErrorInfo(error);
      if (!['cancelled', 'server-busy', 'backup-interrupted'].includes(code)) {
        const server = this.manager.get(id);
        server.record('backup-failed', { ...params, code });
        this.emit('failed', server, error);
      }
      throw error;
    }
  }

  private perform(id: string, reason: BackupReason, note: string): Promise<string> {
    const work = async (server: ManagedServer, context: TaskContext): Promise<string> => {
      if (reason === 'hourly') context.yieldToStop();
      return this.write(server, reason, note, context);
    };
    const server = this.manager.get(id);
    if (server.state === 'stopped') return this.manager.exclusive('backup', id, work);
    return this.manager.tasks.run('backup', id, context => work(server, context));
  }

  async write(
    server: ManagedServer,
    reason: BackupReason,
    note: string,
    context: TaskContext,
    { worldName = server.facts.worldName, withProgram = false } = {},
  ): Promise<string> {
    if (server.state === 'starting' || server.state === 'stopping')
      throw new AppError('server-busy');
    const live = server.state === 'running';
    const interruption = new AbortController();
    const watch = (): void => {
      if (live && server.state !== 'running') interruption.abort();
    };
    server.on('change', watch);
    const { playedSinceBackup } = server.meta.data;
    let stage = '';
    try {
      if (live) await this.pauseSaving(server, context);
      await server.meta.update({ playedSinceBackup: server.players.size > 0 });
      const { facts } = server;
      const path = await createBackup(
        this.store.directory,
        {
          id: server.id,
          key: server.meta.data.key,
          name: server.name,
          directory: server.directory,
          worldName,
          version: facts.version,
          kind: facts.kind,
          jar: facts.jar,
        },
        reason,
        note,
        {
          withProgram,
          signal: AbortSignal.any([context.signal, interruption.signal]),
          onProgress: (step, done, total) => {
            if (step !== stage) context.stage((stage = step));
            context.progress(done, total);
          },
        },
      );
      this.lastBackupAt.set(server.id, Date.now());
      server.record('backup', { reason });
      this.emit('changed', server.id);
      await this.prune();
      return path;
    } catch (error) {
      if (playedSinceBackup) await server.meta.update({ playedSinceBackup });
      if (interruption.signal.aborted && !context.signal.aborted)
        throw new AppError('backup-interrupted', {}, { cause: error });
      throw error;
    } finally {
      server.off('change', watch);
      if (live && server.state === 'running') server.send('save-on');
    }
  }

  private async pauseSaving(server: ManagedServer, context: TaskContext): Promise<void> {
    context.stage('saving-world');
    const flush = atLeast(server.facts.version || '1.21', '1.13') ? 'save-all flush' : 'save-all';
    const paused = server.waitForSystemLine(SAVING_PAUSED, SAVE_TIMEOUT_MS);
    server.send('save-off');
    if (!(await paused)) throw new AppError('save-timeout');
    const saved = server.waitForSystemLine(/^Saved the (?:game|world)$/i, SAVE_TIMEOUT_MS);
    server.send(flush);
    if (!(await saved)) throw new AppError('save-timeout');
  }

  private async prune(): Promise<void> {
    try {
      const removed = await this.store.prune(this.limitGb() * GIGABYTE, this.owners());
      for (const id of new Set(removed.map(info => info.serverId))) this.emit('changed', id);
    } catch (error) {
      this.manager.emit('fault', 'backup-prune', error);
    }
  }

  list(id: string): Promise<BackupInfo[]> {
    return this.store.list(this.ownerOf(this.manager.get(id)));
  }

  private async find(id: string, backupId: string): Promise<BackupInfo> {
    const info = (await this.list(id)).find(backup => backup.id === backupId);
    if (!info) throw new AppError('backup-not-found');
    return info;
  }

  async restore(id: string, backupId: string, selection: RestoreSelection): Promise<void> {
    await this.manager.reserve(id, async server => {
      const info = await this.find(id, backupId);
      this.store.pinned.add(info.id);
      try {
        await this.manager.tasks.run('restore', id, context =>
          this.replaceWith(server, info, selection, context),
        );
      } finally {
        this.store.pinned.delete(info.id);
      }
      server.record('restored', { at: info.createdAt });
    });
    this.emit('changed', id);
  }

  private async replaceWith(
    server: ManagedServer,
    info: BackupInfo,
    selection: RestoreSelection,
    context: TaskContext,
  ): Promise<void> {
    const { directory, facts } = server;
    const { world, program: withProgram } = selection;
    if (withProgram && world === null) throw new AppError('archive-no-world');
    const replaced = world !== null && (await exists(join(directory, world)));
    const worldName = replaced ? world : facts.worldName;
    await restoreBackup(info.id, directory, facts.worldName, selection, {
      currentJar: facts.jar,
      signal: context.signal,
      protect: async () => {
        const options = { worldName, withProgram };
        const path = await this.write(server, 'before-restore', '', context, options);
        context.stage('extracting');
        return path;
      },
      onExtract: (done, total) => context.progress(done, total),
      beforeReplace: async stage => {
        if (world !== null) {
          const level = withProgram ? null : await readLevel(join(stage, world));
          if (level) this.manager.assertLevelFits(level, facts.version, facts.dataVersion);
          await this.manager.dependencies.release?.(join(directory, world));
        }
        context.stage('replacing', false);
      },
    });
    await server.refreshFacts();
  }

  async locate(backupId: string): Promise<BackupInfo> {
    const known = [
      ...(await this.store.listAll(this.owners())),
      ...(await Promise.all(this.manager.all().map(server => this.list(server.id)))).flat(),
    ];
    const info = known.find(backup => backup.id === backupId);
    if (!info) throw new AppError('backup-not-found');
    return info;
  }

  async remove(backupId: string): Promise<void> {
    const info = await this.locate(backupId);
    if (this.store.pinned.has(info.id)) throw new AppError('server-busy');
    await this.trash(info.id);
    this.emit('changed', info.serverId);
  }

  async usage(): Promise<BackupUsage> {
    const active = this.owners();
    const all = await this.store.listAll(active);
    const sum = (list: BackupInfo[]): number => list.reduce((total, info) => total + info.size, 0);
    return {
      directory: this.store.directory,
      total: sum(all),
      automatic: sum(all.filter(info => info.expires)),
      limit: this.limitGb() * GIGABYTE,
      free: await freeSpace(this.store.directory),
      orphans: all.filter(info => !active.has(info.serverId)),
    };
  }
}
