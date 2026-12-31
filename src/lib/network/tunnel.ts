import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { runSystemTool } from './system-tool';

export interface TunnelPresence {
  installed: boolean;
  running: boolean;
}

export const PLAYIT_DOWNLOAD_URL = 'https://playit.gg/download/windows';
export const PLAYIT_TUNNELS_URL = 'https://playit.gg/account/tunnels';

const PROGRAMS = ['playit.exe', 'playitd.exe', 'playit-gui.exe'];
const RUNNING_PROGRAM = /^"playit[^"]*\.exe"/im;

const programDirectories = (): string[] =>
  [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
    .filter(root => root !== undefined)
    .map(root => join(root, 'playit_gg', 'bin'));

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

export const listsTunnelProgram = (processList: string): boolean =>
  RUNNING_PROGRAM.test(processList);

export const detectTunnel = async (directories = programDirectories()): Promise<TunnelPresence> => {
  const candidates = directories.flatMap(directory =>
    PROGRAMS.map(program => join(directory, program)),
  );
  const [found, processList] = await Promise.all([
    Promise.all(candidates.map(exists)),
    runSystemTool('tasklist.exe', ['/FO', 'CSV', '/NH']),
  ]);
  const running = listsTunnelProgram(processList);
  return { installed: running || found.includes(true), running };
};
