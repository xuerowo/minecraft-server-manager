import { spawn } from 'node:child_process';
import koffi from 'koffi';

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const MEGABYTE = 1024 * 1024;
const FILETIME_EPOCH_MS = 11_644_473_600_000;
const TICKS_PER_MS = 10_000;
const LAUNCH_WINDOW_MS = 30_000;
const CLOCK_SLACK_MS = 1_000;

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

interface Times {
  startedAt: number;
  cpuTimeMs: number;
}

export interface ProcessUsage extends Times {
  memoryMb: number;
}

const inspect = <T>(pid: number, read: (handle: unknown, times: Times) => T): T | null => {
  const handle: unknown = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!handle) return null;
  try {
    const created = [0];
    const exited = [0];
    const kernelTime = [0];
    const userTime = [0];
    if (!processTimes(handle, created, exited, kernelTime, userTime)) return null;
    if (Number(exited[0]) !== 0) return null;
    return read(handle, {
      startedAt: Number(created[0]) / TICKS_PER_MS - FILETIME_EPOCH_MS,
      cpuTimeMs: (Number(kernelTime[0]) + Number(userTime[0])) / TICKS_PER_MS,
    });
  } finally {
    closeHandle(handle);
  }
};

export const readProcess = (pid: number): ProcessUsage | null =>
  inspect(pid, (handle, times) => {
    const counters: { WorkingSetSize?: number } = {};
    if (!memoryInfo(handle, counters, koffi.sizeof(Counters))) return null;
    return { ...times, memoryMb: Number(counters.WorkingSetSize ?? 0) / MEGABYTE };
  });

const startOf = (pid: number | null): number | null =>
  pid === null ? null : inspect(pid, (_handle, { startedAt }) => startedAt);

export interface SessionProcesses {
  guardPid: number;
  javaPid: number | null;
  startedAt: number;
}

export const isJavaRunning = ({ javaPid, startedAt }: SessionProcesses): boolean => {
  const start = startOf(javaPid);
  return (
    start !== null && start > startedAt - CLOCK_SLACK_MS && start < startedAt + LAUNCH_WINDOW_MS
  );
};

export const isGuardRunning = ({ guardPid, startedAt }: SessionProcesses): boolean => {
  const start = startOf(guardPid);
  return (
    start !== null && start > startedAt - LAUNCH_WINDOW_MS && start < startedAt + CLOCK_SLACK_MS
  );
};

export const endProcessTree = (pid: number): void => {
  spawn('taskkill', ['/F', '/T', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' });
};
