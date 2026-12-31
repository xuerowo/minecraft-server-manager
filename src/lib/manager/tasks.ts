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
}

export class TaskRunner extends EventEmitter<{ change: [TaskProgress] }> {
  private readonly active = new Map<
    string,
    { progress: TaskProgress; controller: AbortController }
  >();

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
    for (const task of this.active.values()) task.controller.abort();
    while (this.active.size > 0) await new Promise(resolve => setTimeout(resolve, 50));
  }

  async run<T>(
    kind: TaskKind,
    serverId: string | undefined,
    work: (context: TaskContext) => Promise<T>,
  ): Promise<T> {
    if (serverId && this.forServer(serverId)) throw new AppError('server-busy');
    const id = randomUUID();
    const controller = new AbortController();
    const entry = {
      controller,
      progress: {
        id,
        kind,
        stage: 'queued',
        cancellable: true,
        state: 'active',
        ...(serverId ? { serverId } : {}),
      } as TaskProgress,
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
    }
  }
}
