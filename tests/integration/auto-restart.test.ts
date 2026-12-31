import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { readSession } from '@lib/session';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('auto-restart');
});

const running = (server: { state: string }) =>
  expect.poll(() => server.state, { timeout: 90_000 }).toBe('running');

test('異常結束後自動重新啟動，超過 3 次就停下來', async () => {
  const { manager, create, servers } = await openWorkspace(guard);
  const id = await create('重啟測試', '1.21.8', 25722);
  const server = manager.get(id);
  const killJava = async (): Promise<void> => {
    const session = await readSession(join(servers, id));
    const exit = once(server, 'exit');
    spawnSync('taskkill', ['/F', '/PID', String(session?.javaPid)]);
    await exit;
  };
  await manager.start(id);
  await running(server);
  for (let attempt = 0; attempt < 3; attempt++) {
    await killJava();
    await running(server);
  }
  await killJava();
  await expect
    .poll(() => server.meta.data.lastExit)
    .toMatchObject({ outcome: 'crashed', restartsExhausted: true });
  await new Promise(resolve => setTimeout(resolve, 7_000));
  expect(server.state).toBe('stopped');
}, 300_000);
