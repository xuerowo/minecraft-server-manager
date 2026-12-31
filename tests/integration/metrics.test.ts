import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { expect, onTestFinished, test } from 'vitest';
import { UsageMeter } from '@lib/metrics';
import { readProcess } from '@lib/processes';

test('讀到的是該程序自己的記憶體與 CPU', async () => {
  const child = spawn(process.execPath, [
    '-e',
    'const b=Buffer.alloc(300*1024*1024,1);for(;;)b[0]^=1',
  ]);
  onTestFinished(() => void child.kill());
  const meter = new UsageMeter(child.pid!, 1);
  await new Promise(resolve => setTimeout(resolve, 1500));
  meter.sample();
  await new Promise(resolve => setTimeout(resolve, 1000));
  const sample = meter.sample()!;
  expect(sample.memory).toBeGreaterThan(300);
  expect(sample.memory).toBeLessThan(500);
  expect(sample.cpu).toBeGreaterThan(0.6);
  expect(availableParallelism()).toBeGreaterThan(0);
});

test('程序不存在時回傳 null', () => {
  expect(readProcess(4_000_000_000)).toBeNull();
});
