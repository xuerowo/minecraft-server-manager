import { spawn } from 'node:child_process';
import koffi from 'koffi';

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const MEGABYTE = 1024 * 1024;
const FILETIME_EPOCH_MS = 11_644_473_600_000;
const TICKS_PER_MS = 10_000;
const START_TOLERANCE_MS = 60_000;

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
  startedAt: number;
  memoryMb: number;
  cpuTimeMs: number;
}

export const readProcess = (pid: number): ProcessUsage | null => {
  const handle: unknown = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;
  try {
    const counters: { WorkingSetSize?: number } = {};
    const created = [0];
    const exited = [0];
    const kernelTime = [0];
    const userTime = [0];
    if (!processTimes(handle, created, exited, kernelTime, userTime)) return null;
    if (Number(exited[0]) !== 0) return null;
    if (!memoryInfo(handle, counters, koffi.sizeof(Counters))) return null;
    return {
      startedAt: Number(created[0]) / TICKS_PER_MS - FILETIME_EPOCH_MS,
      memoryMb: Number(counters.WorkingSetSize ?? 0) / MEGABYTE,
      cpuTimeMs: (Number(kernelTime[0]) + Number(userTime[0])) / TICKS_PER_MS,
    };
  } finally {
    closeHandle(handle);
  }
};

export const isStillRunning = (pid: number | null, startedNear: number): boolean => {
  const process = pid === null ? null : readProcess(pid);
  return process !== null && Math.abs(process.startedAt - startedNear) < START_TOLERANCE_MS;
};

export const endProcessTree = (pid: number): void => {
  spawn('taskkill', ['/F', '/T', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' });
};
