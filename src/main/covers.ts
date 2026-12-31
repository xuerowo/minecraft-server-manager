import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { nativeImage } from 'electron';
import { z } from 'zod';
import { exists, readTextIfExists, removeTree, writeFileAtomic } from '@lib/files';
import type { ManagedServer } from '@lib/manager/ManagedServer';
import type { CoverInfo } from '@shared/types';
import { coverUrl } from '@shared/ipc';
import type { MapClient } from '../map/client';

const WIDTH = 1600;
const HEIGHT = 1000;
const THUMBNAIL = 144;
const SPARSE_SCALE = 10;
const NEUTRAL_ACCENT = '#a9d36b';

const recordSchema = z.object({
  origin: z.enum(['map', 'icon', 'none']),
  accent: z.string(),
  source: z.string(),
  revision: z.number(),
  framing: z.object({ x: z.number(), z: z.number(), scale: z.number() }).optional(),
});

type CoverRecord = z.infer<typeof recordSchema>;

export class CoverService extends EventEmitter<{ changed: [ManagedServer] }> {
  private readonly records = new Map<string, CoverRecord>();

  constructor(
    private readonly directory: string,
    private readonly maps: MapClient,
  ) {
    super();
  }

  private key(server: ManagedServer): string {
    return createHash('sha1').update(server.directory.toLowerCase()).digest('hex').slice(0, 20);
  }

  file(server: ManagedServer, thumbnail: boolean): string {
    return join(this.directory, `${this.key(server)}${thumbnail ? '-small' : ''}.png`);
  }

  describe(server: ManagedServer): CoverInfo {
    const record = this.records.get(server.id);
    const { veiled } = server.meta.data.cover;
    if (!record || record.origin === 'none')
      return { accent: NEUTRAL_ACCENT, origin: 'none', veiled };
    return {
      url: coverUrl(server.id, record.revision),
      accent: record.accent,
      origin: record.origin,
      veiled,
    };
  }

  framing(server: ManagedServer): CoverRecord['framing'] {
    return this.records.get(server.id)?.framing;
  }

  async recall(server: ManagedServer): Promise<void> {
    this.records.delete(server.id);
    const text = await readTextIfExists(join(this.directory, `${this.key(server)}.json`));
    if (text === null) return;
    try {
      this.records.set(server.id, recordSchema.parse(JSON.parse(text)));
    } catch {
      this.records.delete(server.id);
    }
  }

  async refresh(server: ManagedServer): Promise<void> {
    const known = this.records.get(server.id);
    if (known && server.state !== 'stopped') return;
    if (known?.source !== (await this.fingerprint(server))) await this.render(server);
  }

  private async fingerprint(server: ManagedServer): Promise<string> {
    const info = await stat(join(server.worldDirectory, 'level.dat')).catch(() => null);
    return JSON.stringify([
      server.facts.worldName,
      info?.mtimeMs ?? 0,
      server.meta.data.cover.view ?? null,
    ]);
  }

  async render(server: ManagedServer): Promise<void> {
    const source = await this.fingerprint(server);
    await mkdir(this.directory, { recursive: true });
    const record = (await this.fromMap(server, source)) ?? (await this.fromIcon(server, source));
    this.records.set(server.id, record);
    await writeFileAtomic(join(this.directory, `${this.key(server)}.json`), JSON.stringify(record));
    this.emit('changed', server);
  }

  private async fromMap(server: ManagedServer, source: string): Promise<CoverRecord | null> {
    if (!server.facts.hasWorld) return null;
    const { view } = server.meta.data.cover;
    const file = this.file(server, false);
    const cover = await this.maps
      .cover(server.worldDirectory, {
        file,
        width: WIDTH,
        height: HEIGHT,
        ...(view ? { framing: view } : {}),
      })
      .catch(() => null);
    if (!cover || (!view && cover.scale >= SPARSE_SCALE)) return null;
    await this.writeThumbnail(server);
    const { x, z: depth, scale, accent } = cover;
    return { origin: 'map', accent, source, revision: Date.now(), framing: { x, z: depth, scale } };
  }

  private async fromIcon(server: ManagedServer, source: string): Promise<CoverRecord> {
    const base = { accent: NEUTRAL_ACCENT, source, revision: Date.now() };
    for (const path of [
      join(server.directory, 'server-icon.png'),
      join(server.worldDirectory, 'icon.png'),
    ]) {
      if (!(await exists(path)) || nativeImage.createFromPath(path).isEmpty()) continue;
      await copyFile(path, this.file(server, false));
      await this.writeThumbnail(server);
      return { ...base, origin: 'icon' };
    }
    return { ...base, origin: 'none' };
  }

  private async writeThumbnail(server: ManagedServer): Promise<void> {
    const image = nativeImage.createFromPath(this.file(server, false));
    const { width, height } = image.getSize();
    const edge = Math.min(width, height);
    const square = image.crop({
      x: Math.floor((width - edge) / 2),
      y: Math.floor((height - edge) / 2),
      width: edge,
      height: edge,
    });
    await writeFileAtomic(
      this.file(server, true),
      square.resize({ width: THUMBNAIL, height: THUMBNAIL, quality: 'best' }).toPNG(),
    );
  }

  async forget(server: ManagedServer): Promise<void> {
    this.records.delete(server.id);
    await Promise.all([
      removeTree(this.file(server, false)),
      removeTree(this.file(server, true)),
      removeTree(join(this.directory, `${this.key(server)}.json`)),
      this.maps.forget(server.worldDirectory),
    ]);
  }
}
