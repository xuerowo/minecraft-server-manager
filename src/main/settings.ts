import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { AppSettings, Language } from '@shared/types';
import { isDirectory, readTextIfExists, writeFileAtomic } from '@lib/files';

const languageSchema = z.enum(['zh-TW', 'zh-CN', 'en-US']);

export const settingsSchema = z.object({
  language: languageSchema,
  serversPath: z.string().min(1),
  backupsPath: z.string().min(1),
  backupLimitGb: z.number().min(1).max(100_000),
  launchAtLogin: z.boolean(),
  closeHintShown: z.boolean(),
  notifications: z.object({ crash: z.boolean(), join: z.boolean(), backupFailed: z.boolean() }),
});

const legacySchema = z.object({
  language: languageSchema.optional().catch(undefined),
  customServerPath: z.string().optional().catch(undefined),
});

export const pickLanguage = (locale: string): Language => {
  if (/^zh\b/i.test(locale)) return /\b(cn|sg|hans)\b/i.test(locale) ? 'zh-CN' : 'zh-TW';
  return 'en-US';
};

const readObject = async (path: string): Promise<Record<string, unknown> | null> => {
  const text = await readTextIfExists(path);
  if (text === null) return null;
  try {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(text));
  } catch {
    await writeFileAtomic(`${path}.broken`, text);
    return null;
  }
};

const readLegacy = async (path: string): Promise<Partial<AppSettings>> => {
  const parsed = legacySchema.safeParse(await readObject(path));
  if (!parsed.success) return {};
  const { language, customServerPath } = parsed.data;
  const usable = customServerPath !== undefined && (await isDirectory(customServerPath));
  return {
    ...(language ? { language } : {}),
    ...(usable ? { serversPath: customServerPath } : {}),
  };
};

const defaults = (locale: string): AppSettings => ({
  language: pickLanguage(locale),
  serversPath: join(homedir(), 'Worldstead', 'servers'),
  backupsPath: '',
  backupLimitGb: 100,
  launchAtLogin: false,
  closeHintShown: false,
  notifications: { crash: true, join: true, backupFailed: true },
});

export class SettingsStore {
  private constructor(
    private readonly path: string,
    private value: AppSettings,
    readonly machine: string,
  ) {}

  static async load(path: string, legacyPath: string, locale: string): Promise<SettingsStore> {
    const base = defaults(locale);
    const stored = await readObject(path);
    const merged = stored
      ? { ...base, ...keepValid(stored) }
      : { ...base, ...(await readLegacy(legacyPath)) };
    merged.backupsPath ||= join(dirname(merged.serversPath), 'backups');
    const machine = z.uuid().safeParse(stored?.machine).data;
    const store = new SettingsStore(path, merged, machine ?? randomUUID());
    if (!machine) await store.update({});
    return store;
  }

  get current(): AppSettings {
    return this.value;
  }

  async update(change: Partial<AppSettings>): Promise<AppSettings> {
    this.value = { ...this.value, ...change };
    await writeFileAtomic(
      this.path,
      JSON.stringify({ ...this.value, machine: this.machine }, null, 2),
    );
    return this.value;
  }
}

const keepValid = (stored: Record<string, unknown>): Partial<AppSettings> =>
  Object.fromEntries(
    Object.entries(settingsSchema.shape).flatMap(([key, schema]) => {
      const parsed = schema.safeParse(stored[key]);
      return parsed.success ? [[key, parsed.data]] : [];
    }),
  );
