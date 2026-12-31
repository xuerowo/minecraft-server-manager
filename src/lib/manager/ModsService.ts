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
import type { ManagedServer } from './ManagedServer';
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
    protect: boolean,
    work: (context: ModsContext, task: TaskContext) => Promise<unknown>,
  ): Promise<void> {
    const server: ManagedServer = this.manager.get(id);
    this.manager.assertIdle(server);
    const context = this.context(id);
    return this.manager.tasks.run('mods', id, async task => {
      if (protect && server.facts.hasWorld)
        await this.backups.write(server, 'before-mods', '', task);
      task.stage('downloading');
      await work(context, task);
    });
  }

  install(id: string, projectIds: string[]): Promise<void> {
    return this.change(id, false, async (context, task) => {
      const plan = await planInstall(context, projectIds);
      await applyPlan(context, plan, {
        signal: task.signal,
        onProgress: (done, total) => task.progress(done, total),
      });
    });
  }

  update(id: string, files: string[]): Promise<void> {
    return this.change(id, true, (context, task) =>
      applyUpdates(context, files, {
        signal: task.signal,
        onProgress: (done, total) => task.progress(done, total),
      }),
    );
  }

  async setEnabled(id: string, file: string, enabled: boolean, force: boolean): Promise<void> {
    this.manager.assertIdle(this.manager.get(id));
    await setEnabled(this.context(id), file, enabled, { force });
  }

  async remove(id: string, files: string[], force: boolean): Promise<void> {
    const dependents = force ? [] : await findDependents(this.context(id), files);
    if (dependents.length > 0) {
      throw new AppError('mod-needed-by', {
        name: files.join(', '),
        dependents: dependents.join(', '),
      });
    }
    return this.change(id, true, context =>
      removeMods(context, files, { trash: this.trash, force }),
    );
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
