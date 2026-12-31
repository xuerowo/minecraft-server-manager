import { join } from 'node:path';
import { z } from 'zod';
import { readTextIfExists, removeTree, writeFileAtomic } from '../files';
import { META_DIR } from '../layout';
import type { MappingRecord } from './port-mapper';

const memorySchema = z.object({
  machine: z.string().optional(),
  mappings: z
    .array(z.object({ port: z.number().int(), description: z.string().nullable() }))
    .default([]),
  tunnel: z.object({ address: z.string(), port: z.number(), reachable: z.boolean() }).optional(),
});

type Contents = z.infer<typeof memorySchema>;

const parse = (text: string | null, machine: string): Contents => {
  const empty = { machine, mappings: [] };
  try {
    const { machine: origin = machine, ...contents } = memorySchema.parse(JSON.parse(text ?? '{}'));
    return origin === machine ? { ...contents, machine } : empty;
  } catch {
    return empty;
  }
};

export class NetworkMemory {
  private pending: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    private contents: Contents,
  ) {}

  static async load(serverDir: string, machine: string): Promise<NetworkMemory> {
    const path = join(serverDir, META_DIR, 'network.json');
    return new NetworkMemory(path, parse(await readTextIfExists(path), machine));
  }

  get mappings(): readonly MappingRecord[] {
    return this.contents.mappings;
  }

  remember(record: MappingRecord): Promise<void> {
    return this.save({ mappings: [...this.others(record.port), record] });
  }

  forget(port: number): Promise<void> {
    const mappings = this.others(port);
    return mappings.length === this.mappings.length ? this.pending : this.save({ mappings });
  }

  tunnelReachable(address: string, port: number): boolean | undefined {
    const { tunnel } = this.contents;
    return tunnel?.address === address && tunnel.port === port ? tunnel.reachable : undefined;
  }

  rememberTunnel(tunnel: Contents['tunnel']): Promise<void> {
    return this.save({ tunnel });
  }

  private others(port: number): MappingRecord[] {
    return this.contents.mappings.filter(mapping => mapping.port !== port);
  }

  private save(change: Partial<Contents>): Promise<void> {
    this.contents = { ...this.contents, ...change };
    const { mappings, tunnel } = this.contents;
    const text = JSON.stringify(this.contents, null, 2);
    this.pending = this.pending
      .catch(() => undefined)
      .then(() =>
        mappings.length === 0 && !tunnel ? removeTree(this.path) : writeFileAtomic(this.path, text),
      );
    return this.pending;
  }
}
