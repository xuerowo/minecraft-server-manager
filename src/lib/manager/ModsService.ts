import { writeFile } from 'node:fs/promises';
import { AppError } from '@shared/errors';
import type { InstalledMod, ModPlanSummary } from '@shared/types';
import {
  applyPlan,
  applyUpdates,
  checkUpdates,
  exportClientList,
  findDependents,
  listInstalled,
  planInstall,
  removeMods,
  searchMods,
  setEnabled,
  type InstalledList,
  type ModsContext,
  type SearchPage,
} from '../mods';
import type { BackupService } from './BackupService';
import type { ServerManager } from './ServerManager';
import type { TaskContext } from './tasks';

export class ModsService {
  constructor(
    private readonly manager: ServerManager,
    private readonly backups: BackupService,
    private readonly trash: (path: string) => Promise<void>,
  ) {}

  private context(id: string): ModsContext {
    const { directory, facts } = this.manager.get(id);
    if (facts.kind !== 'fabric' && facts.kind !== 'paper') throw new AppError('mods-unsupported');
    return { serverDir: directory, kind: facts.kind, version: facts.version };
  }

  list(id: string, lookUp: boolean): Promise<InstalledList> {
    return listInstalled(this.context(id), { lookUp });
  }

  search(id: string, query: string, offset: number): Promise<SearchPage> {
    return searchMods(this.context(id), { query, offset });
  }

  async plan(id: string, projectIds: string[]): Promise<ModPlanSummary> {
    const { install, conflicts, blockers } = await planInstall(this.context(id), projectIds);
    return { install, conflicts, blockers };
  }

  updates(id: string): Promise<InstalledMod[]> {
    return checkUpdates(this.context(id));
  }

  private change(
    id: string,
    action: 'install' | 'update' | 'remove',
    work: (
      context: ModsContext,
      task: TaskContext,
      protect: () => Promise<unknown>,
    ) => Promise<unknown>,
  ): Promise<void> {
    const kind = this.context(id).kind === 'fabric' ? 'mod' : 'plugin';
    return this.manager.exclusive(`${kind}-${action}`, id, async (server, task) => {
      await work(this.context(id), task, () => this.backups.write(server, 'before-mods', '', task));
    });
  }

  install(id: string, projectIds: string[]): Promise<void> {
    return this.change(id, 'install', async (context, task, protect) => {
      task.stage('resolving');
      const plan = await planInstall(context, projectIds, { signal: task.signal });
      if (plan.install.some(item => item.replaces !== undefined)) await protect();
      task.stage('downloading');
      await applyPlan(context, plan, {
        signal: task.signal,
        onProgress: (done, total) => task.progress(done, total),
      });
    });
  }

  update(id: string, files: string[]): Promise<void> {
    return this.change(id, 'update', async (context, task, protect) => {
      await protect();
      task.stage('downloading');
      await applyUpdates(context, files, {
        signal: task.signal,
        onProgress: (done, total) => task.progress(done, total),
      });
    });
  }

  async setEnabled(id: string, file: string, enabled: boolean, force: boolean): Promise<void> {
    await this.manager.reserve(id, () => setEnabled(this.context(id), file, enabled, { force }));
  }

  async remove(id: string, files: string[], force: boolean): Promise<void> {
    const dependents = force ? [] : await findDependents(this.context(id), files);
    if (dependents.length > 0) {
      throw new AppError('mod-needed-by', {
        name: files.join(', '),
        dependents: dependents.join(', '),
      });
    }
    return this.change(id, 'remove', async (context, task, protect) => {
      await protect();
      task.stage('finishing', false);
      await removeMods(context, files, { trash: this.trash, force });
    });
  }

  async export(id: string, format: 'text' | 'mrpack', destination: string): Promise<string[]> {
    const server = this.manager.get(id);
    const { content, unresolved } =
      format === 'text'
        ? await exportClientList(this.context(id), 'text', { name: server.name })
        : await exportClientList(this.context(id), 'mrpack', { name: server.name });
    await writeFile(destination, content);
    return unresolved;
  }
}
