import { join } from 'node:path';
import { z } from 'zod';
import type { LastExit, ServerEvent, ServerOptions } from '@shared/types';
import { readTextIfExists, writeFileAtomic } from '../files';
import { META_DIR } from '../layout';

const EVENT_LIMIT = 200;

const metaSchema = z.object({
  schema: z.literal(1).default(1),
  name: z.string().optional(),
  options: z
    .object({
      autoRestart: z.boolean(),
      startWithApp: z.boolean(),
      idleStopMinutes: z.number().nullable(),
      autoBackup: z.boolean(),
      openPort: z.boolean().nullable(),
      allowReachabilityCheck: z.boolean(),
    })
    .partial()
    .default({}),
  cover: z
    .object({
      view: z.object({ x: z.number(), z: z.number(), scale: z.number() }).optional(),
      veiled: z.boolean().default(false),
    })
    .default({ veiled: false }),
  lastPlayed: z.number().optional(),
  lastExit: z.custom<LastExit>(value => typeof value === 'object' && value !== null).optional(),
  playedSinceBackup: z.boolean().default(false),
  events: z
    .array(z.custom<ServerEvent>(value => typeof value === 'object' && value !== null))
    .default([]),
  tunnelAddress: z.string().optional(),
  pendingProperties: z.record(z.string(), z.string()).default({}),
});

export type ServerMeta = z.infer<typeof metaSchema>;

const DEFAULT_OPTIONS: ServerOptions = {
  autoRestart: true,
  startWithApp: false,
  idleStopMinutes: null,
  autoBackup: true,
  openPort: null,
  allowReachabilityCheck: false,
};

export class MetaStore {
  private pending: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    private value: ServerMeta,
  ) {}

  static async load(serverDir: string): Promise<MetaStore> {
    const path = join(serverDir, META_DIR, 'server.json');
    const text = await readTextIfExists(path);
    let stored: unknown = {};
    try {
      stored = text === null ? {} : JSON.parse(text);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      await writeFileAtomic(`${path}.broken`, text ?? '');
    }
    const parsed = metaSchema.safeParse(stored);
    return new MetaStore(path, parsed.success ? parsed.data : metaSchema.parse({}));
  }

  get data(): Readonly<ServerMeta> {
    return this.value;
  }

  get options(): ServerOptions {
    return { ...DEFAULT_OPTIONS, ...this.value.options };
  }

  update(change: Partial<ServerMeta>): Promise<void> {
    this.value = { ...this.value, ...change };
    const content = JSON.stringify(this.value, null, 2);
    this.pending = this.pending
      .catch(() => undefined)
      .then(() => writeFileAtomic(this.path, content));
    return this.pending;
  }

  addEvent(event: ServerEvent): Promise<void> {
    return this.update({ events: [...this.value.events, event].slice(-EVENT_LIMIT) });
  }

  settled(): Promise<void> {
    return this.pending;
  }
}
