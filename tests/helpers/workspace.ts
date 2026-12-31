import { mkdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { onTestFinished } from 'vitest';
import { JavaStore } from '@lib/java';
import { BackupService } from '@lib/manager/BackupService';
import { ModsService } from '@lib/manager/ModsService';
import { Provisioner } from '@lib/manager/Provisioner';
import { ServerManager } from '@lib/manager/ServerManager';
import { WorldService } from '@lib/manager/WorldService';
import { updateProperties } from '@lib/propertiesFile';
import type { GuardLauncher } from '@lib/serverProcess';
import type { CreatableKind } from '@shared/types';
import { temporaryDirectory } from './temp';

export const openWorkspace = async (guard: GuardLauncher, existing?: string) => {
  const root = existing ?? (await temporaryDirectory());
  const bin = join(root, 'trash');
  await mkdir(bin, { recursive: true });
  const trash = (path: string): Promise<void> => rename(path, join(bin, basename(path)));
  const servers = join(root, 'servers');
  const manager = new ServerManager(servers, {
    guard,
    java: new JavaStore(join(tmpdir(), 'worldstead-test-java')),
    trash,
    coverOf: () => ({ accent: '#ffffff', origin: 'none', veiled: false }),
  });
  const backups = new BackupService(manager, join(root, 'backups'), () => 100, trash);
  const provisioner = new Provisioner(manager, backups);
  const worlds = new WorldService(manager, backups, provisioner, trash);
  onTestFinished(async () => {
    await manager.stopAll();
    backups.dispose();
  }, 60_000);

  const create = async (
    name: string,
    version: string,
    port: number,
    kind: CreatableKind = 'vanilla',
  ): Promise<string> => {
    const id = await provisioner.create({
      name,
      kind,
      version,
      port,
      maxMemoryMb: 1024,
      acceptEula: true,
    });
    await updateProperties(join(servers, id), {
      'server-ip': '127.0.0.1',
      'level-type': 'flat',
      'view-distance': '3',
      'max-tick-time': '-1',
    });
    return id;
  };
  const mods = new ModsService(manager, backups, trash);
  return { root, bin, servers, manager, backups, provisioner, worlds, mods, create };
};
