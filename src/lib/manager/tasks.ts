import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { AppError, toErrorInfo } from '@shared/errors';
import type { TaskKind, TaskProgress, TaskStage } from '@shared/types';

const EMIT_INTERVAL_MS = 80;

export interface TaskContext {
  readonly signal: AbortSignal;
  stage(stage: TaskStage, cancellable?: boolean): void;
  progress(done: number, total?: number, isBytes?: boolean): void;
  attach(serverId: string): void;
  unlessCancelled<T>(work: Promise<T>): Promise<T>;
  yieldToStop(): void;
}

interface Entry {
  progress: TaskProgress;
  controller: AbortController;
  yields: boolean;
  abandoned: boolean;
  finished: Promise<void>;
}

export class TaskRunner extends EventEmitter<{ change: [TaskProgress] }> {
  private readonly active = new Map<string, Entry>();

  list(): TaskProgress[] {
    return [...this.active.values()].map(task => task.progress);
  }

  forServer(serverId: string): TaskProgress | undefined {
    return this.list().find(task => task.serverId === serverId);
  }

  isRunning(...kinds: TaskKind[]): boolean {
    return this.list().some(task => kinds.includes(task.kind));
  }

  cancel(id: string): void {
    const task = this.active.get(id);
    if (task?.progress.cancellable) task.controller.abort();
  }

  async cancelAll(): Promise<void> {
    const tasks = [...this.active.values()];
    for (const task of tasks) {
      if (task.progress.kind === 'backup' && !task.yields) continue;
      if (task.progress.cancellable) task.controller.abort();
      else task.abandoned = true;
    }
    await Promise.all(tasks.map(task => task.finished));
  }

  async finished(): Promise<void> {
    while (this.active.size > 0)
      await Promise.all([...this.active.values()].map(task => task.finished));
  }

  async giveWay(serverId: string): Promise<void> {
    const task = [...this.active.values()].find(entry => entry.progress.serverId === serverId);
    if (!task) return;
    if (!task.yields) throw new AppError('server-busy');
    task.controller.abort();
    await task.finished;
  }

  async run<T>(
    kind: TaskKind,
    serverId: string | undefined,
    work: (context: TaskContext) => Promise<T>,
    name?: string,
  ): Promise<T> {
    if (serverId && this.forServer(serverId)) throw new AppError('server-busy');
    const id = randomUUID();
    const controller = new AbortController();
    let finish = (): void => undefined;
    const entry: Entry = {
      controller,
      yields: false,
      abandoned: false,
      finished: new Promise(resolve => (finish = resolve)),
      progress: {
        id,
        kind,
        stage: 'queued',
        cancellable: true,
        state: 'active',
        ...(serverId ? { serverId } : {}),
        ...(name ? { name } : {}),
      },
    };
    this.active.set(id, entry);

    let emittedAt = 0;
    const publish = (change: Partial<TaskProgress>, force: boolean): void => {
      entry.progress = { ...entry.progress, ...change };
      if (!force && Date.now() - emittedAt < EMIT_INTERVAL_MS) return;
      emittedAt = Date.now();
      this.emit('change', entry.progress);
    };

    const context: TaskContext = {
      signal: controller.signal,
      stage: (stage, cancellable = true) => {
        if (cancellable && entry.abandoned) controller.abort();
        controller.signal.throwIfAborted();
        const { fraction, bytes, ...rest } = entry.progress;
        entry.progress = rest;
        publish({ stage, cancellable }, true);
      },
      progress: (done, total, isBytes = true) => {
        publish(
          {
            ...(total ? { fraction: Math.min(1, done / total) } : {}),
            ...(isBytes ? { bytes: { done, ...(total ? { total } : {}) } } : {}),
          },
          false,
        );
      },
      attach: id => publish({ serverId: id }, true),
      unlessCancelled: work =>
        new Promise((resolve, reject) => {
          const cancel = (): void => reject(new AppError('cancelled'));
          if (controller.signal.aborted) cancel();
          controller.signal.addEventListener('abort', cancel, { once: true });
          work
            .then(resolve, reject)
            .finally(() => controller.signal.removeEventListener('abort', cancel));
        }),
      yieldToStop: () => (entry.yields = true),
    };

    publish({}, true);
    try {
      const result = await work(context);
      this.active.delete(id);
      publish({ state: 'done', fraction: 1, cancellable: false }, true);
      return result;
    } catch (error) {
      this.active.delete(id);
      const cancelled = controller.signal.aborted;
      const failure = cancelled ? new AppError('cancelled') : error;
      publish(
        {
          state: cancelled ? 'cancelled' : 'failed',
          cancellable: false,
          error: toErrorInfo(failure),
        },
        true,
      );
      throw failure;
    } finally {
      finish();
    }
  }
}
