import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import type { BackupService } from '@lib/manager/BackupService';
import { ModsService } from '@lib/manager/ModsService';
import type { ServerManager } from '@lib/manager/ServerManager';
import { TaskRunner } from '@lib/manager/tasks';
import type { TaskKind } from '@shared/types';
import { catalog, contextWith, resetModrinth } from './fakeModrinth';

vi.mock('@lib/http', () => import('./fakeModrinth'));

beforeEach(resetModrinth);

const open = async (kind: 'fabric' | 'paper', installed: Record<string, string>) => {
  const { serverDir, version } = await contextWith(kind, installed);
  const folder = join(serverDir, kind === 'fabric' ? 'mods' : 'plugins');
  const server = { id: 'a', directory: serverDir, facts: { kind, version, hasWorld: true } };
  const tasks = new TaskRunner();
  const kinds = new Set<TaskKind>();
  tasks.on('change', task => kinds.add(task.kind));
  const manager = {
    get: () => server,
    exclusive: (task: TaskKind, id: string, work: (...values: unknown[]) => Promise<unknown>) =>
      tasks.run(task, id, context => work(server, context)),
  } as unknown as ServerManager;
  const protectedFiles: string[][] = [];
  const backups = {
    write: async (_server: unknown, reason: string) => {
      expect(reason).toBe('before-mods');
      protectedFiles.push(await readdir(folder));
    },
  } as unknown as BackupService;
  const service = new ModsService(manager, backups, path => rm(path));
  return { service, kinds, protectedFiles, files: () => readdir(folder) };
};

test('重新安裝已停用的模組會換掉舊檔，所以先備份', async () => {
  catalog.set('light', { loaders: ['fabric'] });
  catalog.set('P7dR8mSH', { loaders: ['fabric'], unpublished: true });
  const { service, protectedFiles, files, kinds } = await open('fabric', {
    'light-1.jar.disabled': 'light',
  });
  await service.install('a', ['light']);
  expect(protectedFiles).toEqual([['light-1.jar.disabled']]);
  expect(await files()).toEqual(['light-2.jar']);
  expect([...kinds]).toEqual(['mod-install']);
});

test('只是新增模組時不另外備份', async () => {
  catalog.set('light', { loaders: ['fabric'] });
  const { service, protectedFiles, files } = await open('fabric', {});
  await service.install('a', ['light']);
  expect(protectedFiles).toEqual([]);
  expect(await files()).toEqual(['light-2.jar']);
});

test('更新與移除都先備份，外掛的工作名稱和模組分開', async () => {
  const { service, protectedFiles, files, kinds } = await open('paper', { 'a.jar': 'a' });
  await service.remove('a', ['a.jar'], false);
  await service.update('a', []);
  expect(protectedFiles).toEqual([['a.jar'], []]);
  expect(await files()).toEqual([]);
  expect([...kinds]).toEqual(['plugin-remove', 'plugin-update']);
});
