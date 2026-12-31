import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '@shared/errors';
import type { WorldInfo } from '@shared/types';
import { otherWorldsIn } from '../backup';
import { directorySize, exists } from '../files';
import { assertWorldName, isDimensionFolder, worldFolders } from '../layout';
import { updateProperties } from '../propertiesFile';
import { Swap } from '../swap';
import { findDimensions, isWorldDirectory, readLevel } from '../world/level';
import { copyWorldInto } from '../worldSource';
import type { BackupService } from './BackupService';
import type { ManagedServer } from './ManagedServer';
import type { Provisioner } from './Provisioner';
import type { ServerManager } from './ServerManager';

const foldersOf = async (serverDir: string, name: string): Promise<string[]> => {
  const others = await otherWorldsIn(serverDir, name);
  return worldFolders(name).filter(folder => !others.has(folder));
};

export class WorldService {
  constructor(
    private readonly manager: ServerManager,
    private readonly backups: BackupService,
    private readonly provisioner: Provisioner,
    private readonly trash: (path: string) => Promise<void>,
  ) {}

  async list(id: string): Promise<WorldInfo[]> {
    const server = this.manager.get(id);
    const folders = (await readdir(server.directory, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name);
    const flags = await Promise.all(
      folders.map(name => isWorldDirectory(join(server.directory, name))),
    );
    const { facts } = server;
    const names = folders.filter(
      (folder, index) => flags[index] || (facts.hasWorld && folder === facts.worldName),
    );
    const owned = await Promise.all(names.map(name => foldersOf(server.directory, name)));
    const companions = new Set(owned.flatMap(own => own.slice(1)));
    const worlds = await Promise.all(
      names.filter(name => !companions.has(name)).map(name => this.describe(server, name)),
    );
    return worlds.sort(
      (a, b) => Number(b.active) - Number(a.active) || b.modifiedAt - a.modifiedAt,
    );
  }

  private async describe(server: ManagedServer, name: string): Promise<WorldInfo> {
    const directory = join(server.directory, name);
    const sizes = (await foldersOf(server.directory, name)).map(async folder => {
      const path = join(server.directory, folder);
      return (await exists(path)) ? directorySize(path) : 0;
    });
    const [level, dimensions, info, ...parts] = await Promise.all([
      readLevel(directory).catch(() => null),
      findDimensions(directory),
      stat(join(directory, 'level.dat')).catch(() => stat(directory)),
      ...sizes,
    ]);
    return {
      name,
      active: name === server.facts.worldName,
      size: parts.reduce((sum, size) => sum + size, 0),
      modifiedAt: info.mtimeMs,
      dimensions: dimensions.map(({ dimension }) => dimension),
      ...(level?.versionName ? { version: level.versionName } : {}),
      ...(level?.dataVersion ? { dataVersion: level.dataVersion } : {}),
    };
  }

  private async require(server: ManagedServer, name: string): Promise<string> {
    const path = join(server.directory, name);
    if (!(await this.list(server.id)).some(world => world.name === name))
      throw new AppError('world-not-found', { name });
    return path;
  }

  activate(id: string, name: string): Promise<void> {
    return this.manager.reserve(id, async server => {
      await this.require(server, name);
      assertWorldName(name);
      await updateProperties(server.directory, { 'level-name': name });
      await server.refreshFacts();
    });
  }

  startFresh(id: string, name: string, seed: string): Promise<void> {
    const folder = this.newFolderName(name);
    return this.manager.reserve(id, async server => {
      if (await exists(join(server.directory, folder)))
        throw new AppError('name-taken', { name: folder });
      await updateProperties(server.directory, { 'level-name': folder, 'level-seed': seed });
      await server.refreshFacts();
    });
  }

  private newFolderName(name: string): string {
    const trimmed = name.trim();
    if (
      !/^[^<>:"/\\|?*.\p{Cc}][^<>:"/\\|?*\p{Cc}]{0,59}$/u.test(trimmed) ||
      /[. ]$/.test(trimmed) ||
      isDimensionFolder(trimmed)
    ) {
      throw new AppError('name-invalid', { name: trimmed });
    }
    assertWorldName(trimmed);
    return trimmed;
  }

  async replace(id: string, token: string, worldIndex: number): Promise<void> {
    const { source, candidate } = this.provisioner.pending(token, worldIndex);
    await this.manager.reserve(id, async server => {
      const { worldName, version, dataVersion } = server.facts;
      this.manager.assertLevelFits(candidate.level, version, dataVersion);
      await this.manager.tasks.run('import', id, async context => {
        await this.backups.write(server, 'before-replace', '', context);
        const swap = new Swap(server.directory);
        try {
          await swap.prepare();
          context.stage('extracting');
          await copyWorldInto(source, candidate, swap.stage, worldName, {
            signal: context.signal,
            onProgress: (done, total) => context.progress(done, total),
          });
          const level = await readLevel(join(swap.stage, worldName));
          this.manager.assertLevelFits(level, version, dataVersion);
          context.stage('replacing', false);
          await this.manager.dependencies.release?.(server.worldDirectory);
          await swap.apply(await foldersOf(server.directory, worldName));
        } catch (error) {
          await swap.discardStage();
          throw error;
        }
        await server.meta.update({ cover: { veiled: true } });
        await server.refreshFacts();
      });
    });
  }

  remove(id: string, name: string): Promise<void> {
    return this.manager.reserve(id, async server => {
      await this.require(server, name);
      const folders = await foldersOf(server.directory, name);
      if (folders.includes(server.facts.worldName)) throw new AppError('world-in-use', { name });
      await this.manager.dependencies.release?.(join(server.directory, name));
      for (const folder of folders) {
        const path = join(server.directory, folder);
        if (await exists(path)) await this.trash(path);
      }
    });
  }
}
