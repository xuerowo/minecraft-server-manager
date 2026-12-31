import { basename } from 'node:path';
import { AppError } from '@shared/errors';
import type { MapJob, MapResult, WorkerRequest, WorkerResponse } from './protocol';

export interface MapWorker {
  post(request: WorkerRequest): void;
  kill(): void;
}

export interface MapWorkerEvents {
  message(response: WorkerResponse): void;
  exit(): void;
}

export type SpawnMapWorker = (events: MapWorkerEvents) => MapWorker;

export interface BrokerLimits {
  jobTimeoutMs: number;
  idleMs: number;
}

interface Subscriber {
  resolve(result: unknown): void;
  reject(error: AppError): void;
}

interface Task {
  id: number;
  key: string;
  job: MapJob;
  attempts: number;
  subscribers: Set<Subscriber>;
}

const MAX_ATTEMPTS = 2;
const DEFAULT_LIMITS: BrokerLimits = { jobTimeoutMs: 60_000, idleMs: 120_000 };

export class MapBroker {
  private worker: MapWorker | null = null;
  private active: Task | null = null;
  private queue: Task[] = [];
  private timer: NodeJS.Timeout | undefined;
  private nextId = 1;
  private disposed = false;

  constructor(
    private readonly spawn: SpawnMapWorker,
    private readonly limits: BrokerLimits = DEFAULT_LIMITS,
  ) {}

  run<Job extends MapJob>(job: Job, signal?: AbortSignal): Promise<MapResult<Job>> {
    return new Promise<MapResult<Job>>((resolve, reject) => {
      if (this.disposed || signal?.aborted) {
        reject(new AppError('cancelled'));
        return;
      }
      const task = this.enqueue(job);
      const cancel = (): void => {
        task.subscribers.delete(subscriber);
        if (task.subscribers.size === 0) this.queue = this.queue.filter(other => other !== task);
        reject(new AppError('cancelled'));
      };
      const subscriber: Subscriber = {
        resolve: result => {
          signal?.removeEventListener('abort', cancel);
          resolve(result as MapResult<Job>);
        },
        reject: error => {
          signal?.removeEventListener('abort', cancel);
          reject(error);
        },
      };
      task.subscribers.add(subscriber);
      signal?.addEventListener('abort', cancel, { once: true });
      this.advance();
    });
  }

  async release(worldDir: string): Promise<void> {
    const dropped = this.queue.filter(task => task.job.worldDir === worldDir);
    this.queue = this.queue.filter(task => task.job.worldDir !== worldDir);
    for (const task of dropped) this.fail(task, new AppError('cancelled'));
    const { active } = this;
    if (active?.job.worldDir !== worldDir) return;
    await new Promise<void>(resolve => {
      active.subscribers.add({ resolve: () => resolve(), reject: () => resolve() });
    });
  }

  dispose(): void {
    this.disposed = true;
    const pending = [...this.queue, ...(this.active ? [this.active] : [])];
    this.queue = [];
    this.active = null;
    this.stopWorker();
    for (const task of pending) this.fail(task, new AppError('cancelled'));
  }

  private enqueue(job: MapJob): Task {
    const key = JSON.stringify(job);
    const known = [this.active, ...this.queue].find(task => task?.key === key);
    if (known) return known;
    const task: Task = { id: this.nextId++, key, job, attempts: 0, subscribers: new Set() };
    this.queue.push(task);
    return task;
  }

  private takeNext(): Task | undefined {
    const urgent = this.queue.findIndex(task => task.job.kind !== 'tile');
    return this.queue.splice(urgent >= 0 ? urgent : this.queue.length - 1, 1)[0];
  }

  private advance(): void {
    if (this.active || this.disposed) return;
    clearTimeout(this.timer);
    const task = this.takeNext();
    if (!task) {
      this.timer = setTimeout(() => this.stopWorker(), this.limits.idleMs).unref();
      return;
    }
    this.active = task;
    task.attempts++;
    this.worker ??= this.startWorker();
    this.timer = setTimeout(() => this.abandonWorker(), this.limits.jobTimeoutMs).unref();
    this.worker.post({ id: task.id, job: task.job });
  }

  private startWorker(): MapWorker {
    const worker = this.spawn({
      message: response => {
        if (this.worker === worker) this.settle(response);
      },
      exit: () => {
        if (this.worker === worker) this.recover();
      },
    });
    return worker;
  }

  private stopWorker(): void {
    clearTimeout(this.timer);
    const { worker } = this;
    this.worker = null;
    worker?.kill();
  }

  private abandonWorker(): void {
    this.stopWorker();
    this.recover();
  }

  private settle(response: WorkerResponse): void {
    const task = this.active;
    if (!task || task.id !== response.id) return;
    this.active = null;
    if (response.ok) for (const subscriber of task.subscribers) subscriber.resolve(response.result);
    else this.fail(task, new AppError(response.error.code, response.error.params));
    this.advance();
  }

  private recover(): void {
    const task = this.active;
    this.worker = null;
    this.active = null;
    if (task && task.attempts < MAX_ATTEMPTS) this.queue.push(task);
    else if (task)
      this.fail(
        task,
        new AppError('map-unreadable', { world: basename(task.job.worldDir), detail: 'crash' }),
      );
    this.advance();
  }

  private fail(task: Task, error: AppError): void {
    for (const subscriber of task.subscribers) subscriber.reject(error);
  }
}
