import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapBroker, type MapWorkerEvents, type SpawnMapWorker } from '../../../src/map/broker';
import { MapClient } from '../../../src/map/client';
import type { MapJob, TileResult, WorkerRequest } from '../../../src/map/protocol';

interface FakeWorker {
  events: MapWorkerEvents;
  requests: WorkerRequest[];
  killed: boolean;
}

let workers: FakeWorker[];
const spawn: SpawnMapWorker = events => {
  const worker: FakeWorker = { events, requests: [], killed: false };
  workers.push(worker);
  return {
    post: request => worker.requests.push(request),
    kill: () => {
      worker.killed = true;
    },
  };
};

const tileJob = (x: number, worldDir = 'world'): MapJob & { kind: 'tile' } => ({
  kind: 'tile',
  worldDir,
  dimension: 'overworld',
  zoom: 0,
  x,
  z: 0,
  settled: false,
});
const latest = (): FakeWorker => workers.at(-1)!;
const current = (): WorkerRequest => latest().requests.at(-1)!;
const answer = (result: TileResult = { file: 'a.png', stale: [] }): void =>
  latest().events.message({ id: current().id, ok: true, result });
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

let broker: MapBroker;
beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  broker = new MapBroker(spawn, { jobTimeoutMs: 1000, idleMs: 5000 });
});
afterEach(() => {
  broker.dispose();
  vi.useRealTimers();
});

describe('MapBroker', () => {
  it('shares one job between identical requests', async () => {
    const both = Promise.all([broker.run(tileJob(1)), broker.run(tileJob(1))]);
    answer();
    expect(await both).toHaveLength(2);
    expect(latest().requests).toHaveLength(1);
  });

  it('draws covers first and the newest tiles before older ones', async () => {
    const all = [1, 2, 3].map(x => broker.run(tileJob(x)));
    all.push(broker.run({ kind: 'view', worldDir: 'world' }) as never);
    for (let index = 0; index < 4; index++) answer();
    await Promise.all(all);
    expect(latest().requests.map(({ job }) => (job.kind === 'tile' ? job.x : job.kind))).toEqual([
      1,
      'view',
      3,
      2,
    ]);
  });

  it('drops a queued job once nobody is waiting for it', async () => {
    const first = broker.run(tileJob(1));
    const [one, two] = [new AbortController(), new AbortController()];
    const waiting = [broker.run(tileJob(2), one.signal), broker.run(tileJob(2), two.signal)];
    const outcomes = Promise.allSettled(waiting);
    one.abort();
    two.abort();
    answer();
    await first;
    expect(await outcomes).toMatchObject([
      { status: 'rejected', reason: { code: 'cancelled' } },
      { status: 'rejected', reason: { code: 'cancelled' } },
    ]);
    expect(latest().requests).toHaveLength(1);
  });

  it('keeps a job that someone else still wants', async () => {
    void broker.run(tileJob(1));
    const impatient = new AbortController();
    const outcome = broker.run(tileJob(2), impatient.signal).catch(() => 'cancelled');
    const patient = broker.run(tileJob(2));
    impatient.abort();
    expect(await outcome).toBe('cancelled');
    answer();
    answer();
    expect(await patient).toEqual({ file: 'a.png', stale: [] });
  });

  it('restarts a crashed worker and repeats the job once', async () => {
    const job = broker.run(tileJob(1));
    latest().events.exit();
    expect(workers).toHaveLength(2);
    answer();
    expect(await job).toEqual({ file: 'a.png', stale: [] });
  });

  it('gives up on a job that crashes twice and carries on with the rest', async () => {
    const bad = broker.run(tileJob(1)).catch((error: unknown) => error);
    const good = broker.run(tileJob(2));
    latest().events.exit();
    latest().events.exit();
    expect(await bad).toMatchObject({ code: 'map-unreadable' });
    answer();
    expect(await good).toEqual({ file: 'a.png', stale: [] });
  });

  it('replaces a worker that stopped responding', async () => {
    const job = broker.run(tileJob(1));
    await vi.advanceTimersByTimeAsync(1000);
    expect(workers.map(worker => worker.killed)).toEqual([true, false]);
    workers[0]!.events.exit();
    answer();
    expect(await job).toEqual({ file: 'a.png', stale: [] });
    expect(workers).toHaveLength(2);
  });

  it('passes errors on with their code', async () => {
    const job = broker.run(tileJob(1));
    latest().events.message({
      id: current().id,
      ok: false,
      error: { code: 'map-no-terrain', params: {} },
    });
    await expect(job).rejects.toMatchObject({ code: 'map-no-terrain' });
  });

  it('stops the worker when idle and starts it again on demand', async () => {
    const job = broker.run(tileJob(1));
    answer();
    await job;
    await vi.advanceTimersByTimeAsync(5000);
    expect(latest().killed).toBe(true);
    const next = broker.run(tileJob(2));
    answer();
    await next;
    expect(workers).toHaveLength(2);
  });

  it('release waits until the world is no longer being read', async () => {
    const active = broker.run(tileJob(1, 'a'));
    const queued = broker.run(tileJob(2, 'a')).catch((error: unknown) => error);
    const other = broker.run(tileJob(3, 'b'));
    let released = false;
    const release = broker.release('a').then(() => (released = true));
    expect(await queued).toMatchObject({ code: 'cancelled' });
    expect(released).toBe(false);
    answer();
    await Promise.all([active, release]);
    answer();
    await other;
  });

  it('cancels everything when disposed', async () => {
    const jobs = [1, 2].map(x => broker.run(tileJob(x)).catch((error: unknown) => error));
    broker.dispose();
    expect(await Promise.all(jobs)).toMatchObject([{ code: 'cancelled' }, { code: 'cancelled' }]);
    expect(latest().killed).toBe(true);
    await expect(broker.run(tileJob(3))).rejects.toMatchObject({ code: 'cancelled' });
  });
});

it('MapClient draws missing regions before the zoomed-out tile', async () => {
  const client = new MapClient('cache', spawn);
  const result = client.tile('world', 'overworld', -1, 0, 0);
  answer({
    file: null,
    stale: [0, 1].map(x => ({ dimension: 'overworld', zoom: 0, x, z: 0 })),
  });
  await settle();
  answer();
  await settle();
  answer();
  await settle();
  expect(current().job).toMatchObject({ zoom: -1, settled: true });
  answer({ file: 'big.png', stale: [] });
  expect(await result).toBe('big.png');
  client.dispose();
});
