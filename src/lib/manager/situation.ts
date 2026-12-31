import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { DiagnosisInput } from '@lib/diagnose';
import { freeSpace } from '../files';
import { readLevel } from '../world/level';

const jarsIn = async (directory: string, folder: string): Promise<string[]> =>
  (await readdir(join(directory, folder)).catch(() => []))
    .filter(name => name.endsWith('.jar'))
    .map(name => `${folder}/${name}`);

export const describeSituation = async (
  directory: string,
  { version, worldName }: { version: string; worldName: string },
): Promise<Pick<DiagnosisInput, 'version' | 'worldVersion' | 'freeDiskBytes' | 'modFiles'>> => {
  const [level, freeDiskBytes, mods, plugins] = await Promise.all([
    readLevel(join(directory, worldName)).catch(() => null),
    freeSpace(directory).catch(() => undefined),
    jarsIn(directory, 'mods'),
    jarsIn(directory, 'plugins'),
  ]);
  return {
    modFiles: [...mods, ...plugins],
    ...(version ? { version } : {}),
    ...(level?.versionName ? { worldVersion: level.versionName } : {}),
    ...(freeDiskBytes === undefined ? {} : { freeDiskBytes }),
  };
};
