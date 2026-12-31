import { EventEmitter } from 'node:events';
import { AppError } from '@shared/errors';
import type { BackupInfo, BackupReason, BackupUsage, RestoreSelection } from '@shared/types';
import { BackupStore, createBackup, restoreBackup } from '../backup';
import { exists, freeSpace } from '../files';
import { atLeast } from '../version';
import type { ManagedServer } from './ManagedServer';
import type { ServerManager } from './ServerManager';
import type { TaskContext } from './tasks';

const HOUR_MS = 60 * 60_000;
const SCHEDULE_CHECK_MS = 60_000;
const SAVE_TIMEOUT_MS = 90_000;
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
    manager.on('exit', (server, exit) => {
      const { playedSinceBackup } = server.meta.data;
      if (exit.outcome === 'clean' && playedSinceBackup && server.meta.options.autoBackup) {
        void this.automatic(server, 'after-stop');
      }
    });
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
    try {
      await this.create(server.id, reason);
    } catch (error) {
      if (error instanceof AppError && ['cancelled', 'server-busy'].includes(error.code)) return;
      const code = error instanceof AppError ? error.code : 'unexpected';
      server.record('backup-failed', { code });
      this.emit('failed', server, error);
    }
  }

  create(id: string, reason: BackupReason, note = ''): Promise<string> {
    return this.manager.tasks.run('backup', id, context =>
      this.write(this.manager.get(id), reason, note, context),
    );
  }

  async write(
    server: ManagedServer,
    reason: BackupReason,
    note: string,
    context: TaskContext,
  ): Promise<string> {
    if (server.state === 'starting' || server.state === 'stopping')
      throw new AppError('server-busy');
    const live = server.state === 'running';
    if (live) await this.pauseSaving(server, context);
    let stage = '';
    try {
      const { facts } = server;
      const path = await createBackup(
        this.store.directory,
        {
          id: server.id,
          name: server.name,
          directory: server.directory,
          worldName: facts.worldName,
          version: facts.version,
          kind: facts.kind,
        },
        reason,
        note,
        {
          signal: context.signal,
          onProgress: (step, done, total) => {
            if (step !== stage) context.stage((stage = step));
            context.progress(done, total);
          },
        },
      );
      this.lastBackupAt.set(server.id, Date.now());
      await server.meta.update({ playedSinceBackup: server.players.size > 0 });
      server.record('backup', { reason });
      await this.prune();
      this.emit('changed', server.id);
      return path;
    } finally {
      if (live && server.state === 'running') server.send('save-on');
    }
  }

  private async pauseSaving(server: ManagedServer, context: TaskContext): Promise<void> {
    context.stage('saving-world');
    const flush = atLeast(server.facts.version || '1.21', '1.13') ? 'save-all flush' : 'save-all';
    const saved = server.waitForLine(/Saved the (?:game|world)/i, SAVE_TIMEOUT_MS);
    server.send('save-off');
    server.send(flush);
    if (!(await saved)) {
      if (server.state === 'running') server.send('save-on');
      throw new AppError('save-timeout');
    }
  }

  private async prune(): Promise<void> {
    const removed = await this.store.prune(
      this.limitGb() * GIGABYTE,
      new Set(this.manager.all().map(server => server.id)),
    );
    for (const id of new Set(removed.map(info => info.serverId))) this.emit('changed', id);
  }

  list(id: string): Promise<BackupInfo[]> {
    const server = this.manager.get(id);
    return this.store.list({ id, name: server.name, directory: server.directory });
  }

  private async find(id: string, backupId: string): Promise<BackupInfo> {
    const info = (await this.list(id)).find(backup => backup.id === backupId);
    if (!info) throw new AppError('backup-not-found');
    return info;
  }

  async restore(id: string, backupId: string, selection: RestoreSelection): Promise<void> {
    const server = this.manager.get(id);
    this.manager.assertIdle(server);
    const info = await this.find(id, backupId);
    await this.manager.tasks.run('restore', id, async context => {
      if (server.facts.hasWorld) {
        await this.write(server, 'before-restore', '', context);
      }
      context.stage('replacing', false);
      await this.manager.dependencies.release?.(server.worldDirectory);
      await restoreBackup(info.id, server.directory, server.facts.worldName, selection, {
        program: info.reason === 'before-upgrade' && selection.world,
        onExtract: (done, total) => context.progress(done, total),
      });
      await server.refreshFacts();
    });
    server.record('restored', { at: info.createdAt });
    this.emit('changed', id);
  }

  async locate(backupId: string): Promise<BackupInfo> {
    const known = [
      ...(await this.store.listAll()),
      ...(await Promise.all(this.manager.all().map(server => this.list(server.id)))).flat(),
    ];
    const info = known.find(backup => backup.id === backupId);
    if (!info) throw new AppError('backup-not-found');
    return info;
  }

  async remove(backupId: string): Promise<void> {
    const info = await this.locate(backupId);
    await this.trash(info.id);
    this.emit('changed', info.serverId);
  }

  async usage(): Promise<BackupUsage> {
    const all = await this.store.listAll();
    const active = new Set(this.manager.all().map(server => server.id));
    const sum = (list: BackupInfo[]): number => list.reduce((total, info) => total + info.size, 0);
    return {
      directory: this.store.directory,
      total: sum(all),
      automatic: sum(all.filter(info => info.expires && active.has(info.serverId))),
      limit: this.limitGb() * GIGABYTE,
      free: (await exists(this.manager.directory)) ? await freeSpace(this.store.directory) : 0,
      orphans: all.filter(info => !active.has(info.serverId)),
    };
  }
}
