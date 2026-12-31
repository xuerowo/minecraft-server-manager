import { utilityProcess } from 'electron';
import type { SpawnMapWorker } from '../../map/broker';
import { MapClient } from '../../map/client';
import type { WorkerResponse } from '../../map/protocol';

const MEMORY_FLAGS = ['--max-old-space-size=128', '--max-semi-space-size=8'];
const DECOMPRESSION_THREADS = 8;

export interface MapServiceOptions {
  cacheDir: string;
  workerPath: string;
}

const spawnUtility =
  ({ cacheDir, workerPath }: MapServiceOptions): SpawnMapWorker =>
  events => {
    const child = utilityProcess.fork(workerPath, [cacheDir], {
      serviceName: 'Worldstead Map',
      stdio: 'ignore',
      execArgv: MEMORY_FLAGS,
      env: { ...process.env, UV_THREADPOOL_SIZE: String(DECOMPRESSION_THREADS) },
    });
    child.on('message', (response: WorkerResponse) => events.message(response));
    child.on('exit', () => events.exit());
    return {
      post: request => child.postMessage(request),
      kill: () => {
        child.kill();
      },
    };
  };

export class MapService extends MapClient {
  constructor(options: MapServiceOptions) {
    super(options.cacheDir, spawnUtility(options));
  }
}
