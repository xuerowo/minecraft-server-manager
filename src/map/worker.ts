import { constants, setPriority } from 'node:os';
import { toErrorInfo } from '@shared/errors';
import { MapEngine } from './engine';
import type { WorkerRequest, WorkerResponse } from './protocol';

const cacheDir = process.argv[2];
if (cacheDir === undefined) throw new Error('map cache directory is missing');

setPriority(constants.priority.PRIORITY_BELOW_NORMAL);

const engine = new MapEngine(cacheDir);
const port = process.parentPort;

const answer = async ({ id, job }: WorkerRequest): Promise<WorkerResponse> => {
  try {
    return { id, ok: true, result: await engine.run(job) };
  } catch (error) {
    return { id, ok: false, error: toErrorInfo(error) };
  }
};

port.on('message', ({ data }) => {
  void answer(data as WorkerRequest).then(response => port.postMessage(response));
});
