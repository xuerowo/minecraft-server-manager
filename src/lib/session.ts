import { join } from 'node:path';
import { z } from 'zod';
import type { SessionRecord } from '../guard/protocol';
import { readTextIfExists, removeTree } from './files';
import { META_DIR } from './layout';

const sessionSchema: z.ZodType<SessionRecord> = z.object({
  guardPid: z.number(),
  javaPid: z.number().nullable(),
  startedAt: z.number(),
  endedAt: z.number().nullable(),
  exitCode: z.number().nullable(),
  managerLost: z.boolean(),
  forced: z.boolean(),
});

export const sessionFile = (serverDir: string): string => join(serverDir, META_DIR, 'session.json');

export const readSession = async (serverDir: string): Promise<SessionRecord | null> => {
  const text = await readTextIfExists(sessionFile(serverDir));
  if (text === null) return null;
  try {
    return sessionSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
};

export const clearSession = (serverDir: string): Promise<void> =>
  removeTree(sessionFile(serverDir));
