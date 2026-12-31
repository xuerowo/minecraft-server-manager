import { removeTree } from '@lib/files';
import type { Dimension, MapView } from '@shared/types';
import { MapBroker, type BrokerLimits, type SpawnMapWorker } from './broker';
import { worldCacheFolder } from './cacheFolder';
import type { CoverOptions, CoverResult } from './protocol';

export class MapClient {
  private readonly broker: MapBroker;

  constructor(
    private readonly cacheDir: string,
    spawn: SpawnMapWorker,
    limits?: BrokerLimits,
  ) {
    this.broker = new MapBroker(spawn, limits);
  }

  cover(worldDir: string, options: CoverOptions, signal?: AbortSignal): Promise<CoverResult> {
    return this.broker.run({ kind: 'cover', worldDir, ...options }, signal);
  }

  view(worldDir: string, signal?: AbortSignal): Promise<MapView> {
    return this.broker.run({ kind: 'view', worldDir }, signal);
  }

  async tile(
    worldDir: string,
    dimension: Dimension,
    zoom: number,
    x: number,
    z: number,
    signal?: AbortSignal,
  ): Promise<string | null> {
    const job = { kind: 'tile', worldDir, dimension, zoom, x, z } as const;
    const first = await this.broker.run({ ...job, settled: false }, signal);
    if (first.stale.length === 0) return first.file;
    await Promise.allSettled(
      first.stale.map(region =>
        this.broker.run({ kind: 'tile', worldDir, ...region, settled: false }, signal),
      ),
    );
    return (await this.broker.run({ ...job, settled: true }, signal)).file;
  }

  release(worldDir: string): Promise<void> {
    return this.broker.release(worldDir);
  }

  async forget(worldDir: string): Promise<void> {
    await this.release(worldDir);
    await removeTree(worldCacheFolder(this.cacheDir, worldDir));
  }

  dispose(): void {
    this.broker.dispose();
  }
}
