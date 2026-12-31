import type { MetricSample } from '@shared/types';
import { readProcess } from './processes';

export class UsageMeter {
  private previous: { at: number; cpuTimeMs: number } | null = null;

  constructor(
    private readonly pid: number,
    private readonly cores: number,
  ) {}

  sample(now = Date.now()): Omit<MetricSample, 'tick'> | null {
    const usage = readProcess(this.pid);
    if (!usage) return null;
    const previous = this.previous;
    this.previous = { at: now, cpuTimeMs: usage.cpuTimeMs };
    const elapsed = previous ? now - previous.at : 0;
    const cpu =
      previous && elapsed > 0 ? (usage.cpuTimeMs - previous.cpuTimeMs) / elapsed / this.cores : 0;
    return { at: now, memory: usage.memoryMb, cpu: Math.min(1, Math.max(0, cpu)) };
  }
}
