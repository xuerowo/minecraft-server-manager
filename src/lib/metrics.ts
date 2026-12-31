import koffi from 'koffi';
import type { MetricSample } from '@shared/types';

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const MEGABYTE = 1024 * 1024;

const kernel = koffi.load('kernel32.dll');
const Counters = koffi.struct('PROCESS_MEMORY_COUNTERS_EX', {
  cb: 'uint32',
  PageFaultCount: 'uint32',
  PeakWorkingSetSize: 'size_t',
  WorkingSetSize: 'size_t',
  QuotaPeakPagedPoolUsage: 'size_t',
  QuotaPagedPoolUsage: 'size_t',
  QuotaPeakNonPagedPoolUsage: 'size_t',
  QuotaNonPagedPoolUsage: 'size_t',
  PagefileUsage: 'size_t',
  PeakPagefileUsage: 'size_t',
  PrivateUsage: 'size_t',
});

const openProcess = kernel.func('void *OpenProcess(uint32 access, bool inherit, uint32 pid)');
const closeHandle = kernel.func('bool CloseHandle(void *handle)');
const memoryInfo = kernel.func(
  'bool K32GetProcessMemoryInfo(void *handle, _Out_ PROCESS_MEMORY_COUNTERS_EX *counters, uint32 size)',
);
const processTimes = kernel.func(
  'bool GetProcessTimes(void *handle, _Out_ uint64 *created, _Out_ uint64 *exited, _Out_ uint64 *kernel, _Out_ uint64 *user)',
);

export interface ProcessUsage {
  memoryMb: number;
  cpuTimeMs: number;
}

export const readProcessUsage = (pid: number): ProcessUsage | null => {
  const handle: unknown = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;
  try {
    const counters: { WorkingSetSize?: number } = {};
    const kernelTime = [0];
    const userTime = [0];
    if (!memoryInfo(handle, counters, koffi.sizeof(Counters))) return null;
    if (!processTimes(handle, [0], [0], kernelTime, userTime)) return null;
    return {
      memoryMb: Number(counters.WorkingSetSize ?? 0) / MEGABYTE,
      cpuTimeMs: (Number(kernelTime[0]) + Number(userTime[0])) / 10_000,
    };
  } finally {
    closeHandle(handle);
  }
};

export class UsageMeter {
  private previous: { at: number; cpuTimeMs: number } | null = null;

  constructor(
    private readonly pid: number,
    private readonly cores: number,
  ) {}

  sample(now = Date.now()): Omit<MetricSample, 'tick'> | null {
    const usage = readProcessUsage(this.pid);
    if (!usage) return null;
    const previous = this.previous;
    this.previous = { at: now, cpuTimeMs: usage.cpuTimeMs };
    const elapsed = previous ? now - previous.at : 0;
    const cpu =
      previous && elapsed > 0 ? (usage.cpuTimeMs - previous.cpuTimeMs) / elapsed / this.cores : 0;
    return { at: now, memory: usage.memoryMb, cpu: Math.min(1, Math.max(0, cpu)) };
  }
}
