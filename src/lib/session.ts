import { join } from 'node:path';
import type { SessionRecord } from '../guard/protocol';
import { readTextIfExists, removeTree } from './files';
import { META_DIR } from './layout';

export const sessionFile = (serverDir: string): string => join(serverDir, META_DIR, 'session.json');

export const readSession = async (serverDir: string): Promise<SessionRecord | null> => {
  const text = await readTextIfExists(sessionFile(serverDir));
  return text === null ? null : (JSON.parse(text) as SessionRecord);
};

export const clearSession = (serverDir: string): Promise<void> =>
  removeTree(sessionFile(serverDir));

export const isProcessAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};
