import { createServer, type AddressInfo } from 'node:net';
import { expect, onTestFinished, test } from 'vitest';
import { isPortFree, suggestPort } from '@lib/ports';

test.each(['127.0.0.1', '::1'])('%s 上被占用的連接埠看得出來，也不會被建議', async host => {
  const blocker = createServer().listen(0, host);
  await new Promise(resolve => blocker.once('listening', resolve));
  onTestFinished(() => void blocker.close());
  const { port } = blocker.address() as AddressInfo;
  expect(await isPortFree(port)).toBe(false);
  expect(await suggestPort(new Set([port + 1]), port)).toBeGreaterThan(port + 1);
  await new Promise(resolve => blocker.close(resolve));
  expect(await isPortFree(port)).toBe(true);
});
