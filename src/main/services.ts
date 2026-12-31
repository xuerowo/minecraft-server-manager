import { join } from 'node:path';
import { app, nativeImage, shell } from 'electron';
import { AppError } from '@shared/errors';
import { FaceStore, type PictureCodec } from '@lib/faces';
import { JavaStore } from '@lib/java';
import { BackupService } from '@lib/manager/BackupService';
import { ModsService } from '@lib/manager/ModsService';
import { NetworkService } from '@lib/manager/NetworkService';
import { PlayerService } from '@lib/manager/PlayerService';
import { PropertiesService } from '@lib/manager/PropertiesService';
import { Provisioner } from '@lib/manager/Provisioner';
import { ServerManager } from '@lib/manager/ServerManager';
import { WorldService } from '@lib/manager/WorldService';
import { CoverService } from './covers';
import { MapService } from './map/MapService';
import type { SettingsStore } from './settings';

const moveToTrash = (path: string): Promise<void> =>
  shell.trashItem(path).catch((error: unknown) => {
    throw new AppError('trash-failed', { path }, { cause: error });
  });

const pictures: PictureCodec = {
  decode: png => {
    const image = nativeImage.createFromBuffer(png);
    return { ...image.getSize(), pixels: image.toBitmap() };
  },
  encode: ({ pixels, ...size }) => nativeImage.createFromBitmap(Buffer.from(pixels), size).toPNG(),
};

export interface Services {
  settings: SettingsStore;
  manager: ServerManager;
  backups: BackupService;
  provisioner: Provisioner;
  worlds: WorldService;
  players: PlayerService;
  properties: PropertiesService;
  network: NetworkService;
  mods: ModsService;
  maps: MapService;
  covers: CoverService;
  faces: FaceStore;
}

export const createServices = (settings: SettingsStore): Services => {
  const data = app.getPath('userData');
  const maps = new MapService({
    cacheDir: join(data, 'maps'),
    workerPath: join(import.meta.dirname, 'map.js'),
  });
  const covers = new CoverService(join(data, 'covers'), maps);
  const manager = new ServerManager(settings.current.serversPath, {
    machine: settings.machine,
    guard: { executable: process.execPath, script: join(import.meta.dirname, 'guard.js') },
    java: new JavaStore(join(data, 'java')),
    trash: moveToTrash,
    coverOf: server => covers.describe(server),
    release: worldDirectory => maps.release(worldDirectory),
    prepare: server => covers.recall(server),
  });
  const backups = new BackupService(
    manager,
    settings.current.backupsPath,
    () => settings.current.backupLimitGb,
    moveToTrash,
  );
  const provisioner = new Provisioner(manager, backups);
  covers.on('changed', server => manager.publish(server));
  return {
    settings,
    maps,
    covers,
    faces: new FaceStore(join(data, 'faces'), pictures),
    manager,
    backups,
    provisioner,
    worlds: new WorldService(manager, backups, provisioner, moveToTrash),
    players: new PlayerService(manager),
    properties: new PropertiesService(manager),
    network: new NetworkService(manager),
    mods: new ModsService(manager, backups, moveToTrash),
  };
};
