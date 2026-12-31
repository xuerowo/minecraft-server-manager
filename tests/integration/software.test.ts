import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { ManagedServer } from '@lib/manager/ManagedServer';
import { AppError } from '@shared/errors';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('software');
});

const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));

const running = (server: ManagedServer) =>
  expect.poll(() => server.state, { timeout: 120_000 }).toBe('running');

const projectId = async (
  mods: Awaited<ReturnType<typeof openWorkspace>>['mods'],
  id: string,
  slug: string,
): Promise<string> => {
  const { hits } = await mods.search(id, slug, 0);
  const hit = hits.find(candidate => candidate.slug === slug);
  if (!hit) throw new Error(`${slug} not found`);
  return hit.projectId;
};

test.concurrent(
  'Paper：建立、裝外掛、載入、中文指令、停止',
  async () => {
    const { manager, mods, create } = await openWorkspace(guard);
    const id = await create('外掛測試', '1.21.8', 25731, 'paper');
    const server = manager.get(id);
    expect(server.facts).toMatchObject({ kind: 'paper', version: '1.21.8' });
    await mods.install(id, [await projectId(mods, id, 'luckperms')]);
    const { mods: installed } = await mods.list(id, false);
    expect(installed.map(mod => mod.name)).toEqual(['LuckPerms']);

    await manager.start(id);
    await running(server);
    await expect(mods.remove(id, [installed[0]!.file], false).catch(code)).resolves.toBe(
      'server-running',
    );
    server.runCommand('say 你好，外掛');
    server.runCommand('plugins');
    const text = async (): Promise<string> =>
      (await server.history()).map(line => line.text).join('\n');
    await expect.poll(text).toContain('你好，外掛');
    await expect.poll(text).toMatch(/LuckPerms/);
    await expect
      .poll(() => server.metrics().samples.length, { timeout: 20_000 })
      .toBeGreaterThan(1);
    expect((await server.history()).filter(line => line.kind === 'ready')).toHaveLength(1);
    await manager.stop(id);
    expect(server.meta.data.lastExit?.outcome).toBe('clean');
  },
  240_000,
);

test.concurrent(
  'Fabric：自動補相依、停用、升級時模組不相容會退回',
  async () => {
    const { manager, mods, provisioner, create, servers } = await openWorkspace(guard);
    const id = await create('模組測試', '1.21.8', 25732, 'fabric');
    const server = manager.get(id);
    expect(server.facts).toMatchObject({ kind: 'fabric', version: '1.21.8' });
    const project = await projectId(mods, id, 'no-chat-reports');
    const plan = await mods.plan(id, [project]);
    expect(plan.install.some(item => item.dependency)).toBe(true);
    await mods.install(id, [project]);
    const files = await readdir(join(servers, id, 'mods'));
    expect(files).toHaveLength(plan.install.length);

    await manager.start(id);
    await running(server);
    await manager.stop(id);

    await expect(provisioner.upgrade(id, 'fabric', '1.21.11').catch(code)).resolves.toBe(
      'trial-run-failed',
    );
    expect(server.facts.version).toBe('1.21.8');
    expect(await readdir(join(servers, id, 'mods'))).toEqual(files);
    await manager.start(id);
    await running(server);
    await manager.stop(id);

    for (const { file } of (await mods.list(id, false)).mods)
      await mods.setEnabled(id, file, false, true);
    await provisioner.upgrade(id, 'fabric', '1.21.11');
    expect(server.facts).toMatchObject({ kind: 'fabric', version: '1.21.11' });
  },
  400_000,
);
