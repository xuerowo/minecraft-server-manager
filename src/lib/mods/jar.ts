import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { fromBufferPromise, openPromise, type Entry, type ZipFile } from 'yauzl';
import { z } from 'zod';
import type { ModServerKind } from './context';
import { parseYaml, type YamlValue } from './yaml';

const DESCRIPTOR_LIMIT = 1024 * 1024;
const UNPACK_BUDGET = 256 * 1024 * 1024;
const MAX_NESTING = 5;

export type Requirements = Record<string, string[]>;

export interface ModMetadata {
  id: string;
  name: string;
  version: string;
  provides: Map<string, string>;
  depends: Requirements;
  breaks: Requirements;
  clientOnly: boolean;
}

export interface JarInfo {
  sha512: string;
  metadata: ModMetadata | undefined;
}

const requirementsSchema = z
  .record(z.string(), z.union([z.string().transform(range => [range]), z.array(z.string())]))
  .catch({});

const fabricSchema = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string().optional().catch(undefined),
  environment: z.string().optional().catch(undefined),
  provides: z.array(z.string()).catch([]),
  depends: requirementsSchema,
  breaks: requirementsSchema,
  jars: z.array(z.object({ file: z.string() })).catch([]),
});

const quiltDependency = z.union([
  z.string().transform(id => ({ id, optional: false })),
  z.object({ id: z.string(), optional: z.boolean().default(false) }),
]);

const quiltSchema = z.object({
  quilt_loader: z.object({
    id: z.string(),
    version: z.string(),
    metadata: z.object({ name: z.string().optional() }).catch({}),
    depends: z.array(quiltDependency.nullable().catch(null)).catch([]),
  }),
});

type FabricDescriptor = z.infer<typeof fabricSchema>;

class Archive {
  private constructor(
    private readonly zip: ZipFile,
    private readonly entries: Map<string, Entry>,
    private readonly budget: { remaining: number },
  ) {}

  static async use<T>(
    source: string | Buffer,
    budget: { remaining: number },
    work: (archive: Archive) => Promise<T>,
  ): Promise<T> {
    const options = { autoClose: false, lazyEntries: true };
    const zip = await (typeof source === 'string'
      ? openPromise(source, options)
      : fromBufferPromise(source, options));
    try {
      const entries = new Map<string, Entry>();
      for await (const entry of zip.eachEntry()) {
        if (/\.(jar|json|yml)$/.test(entry.fileName)) entries.set(entry.fileName, entry);
      }
      return await work(new Archive(zip, entries, budget));
    } finally {
      zip.close();
    }
  }

  async read(name: string, limit = Infinity): Promise<Buffer | undefined> {
    const entry = this.entries.get(name);
    if (!entry) return undefined;
    this.budget.remaining -= entry.uncompressedSize;
    if (entry.uncompressedSize > limit || this.budget.remaining < 0)
      throw new RangeError(`${name} is too large`);
    return buffer(await this.zip.openReadStreamPromise(entry));
  }

  async readText(name: string): Promise<string | undefined> {
    return (await this.read(name, DESCRIPTOR_LIMIT))?.toString('utf8');
  }

  nested<T>(content: Buffer, work: (archive: Archive) => Promise<T>): Promise<T> {
    return Archive.use(content, this.budget, work);
  }
}

const parseLenientJson = (text: string): unknown =>
  JSON.parse(text.replace(/^\uFEFF/, '').replace(/[\u0000-\u001f]/g, ' '));

const collectProvided = async (
  archive: Archive,
  descriptor: FabricDescriptor,
  provided: Map<string, string>,
  depth: number,
): Promise<void> => {
  for (const id of [descriptor.id, ...descriptor.provides])
    if (!provided.has(id)) provided.set(id, descriptor.version);
  if (depth >= MAX_NESTING) return;
  for (const { file } of descriptor.jars) {
    const content = await archive.read(file);
    if (!content) continue;
    await archive.nested(content, async inner => {
      const text = await inner.readText('fabric.mod.json');
      if (text === undefined) return;
      await collectProvided(inner, fabricSchema.parse(parseLenientJson(text)), provided, depth + 1);
    });
  }
};

const readFabric = async (archive: Archive): Promise<ModMetadata | undefined> => {
  const text = await archive.readText('fabric.mod.json');
  if (text === undefined) return undefined;
  const descriptor = fabricSchema.parse(parseLenientJson(text));
  const provides = new Map<string, string>();
  await collectProvided(archive, descriptor, provides, 0);
  return {
    id: descriptor.id,
    name: descriptor.name ?? descriptor.id,
    version: descriptor.version,
    provides,
    depends: descriptor.depends,
    breaks: descriptor.breaks,
    clientOnly: descriptor.environment === 'client',
  };
};

const readQuilt = async (archive: Archive): Promise<ModMetadata | undefined> => {
  const text = await archive.readText('quilt.mod.json');
  if (text === undefined) return undefined;
  const { id, version, metadata, depends } = quiltSchema.parse(parseLenientJson(text)).quilt_loader;
  const required = depends.filter(entry => entry !== null && !entry.optional);
  return {
    id,
    name: metadata.name ?? id,
    version,
    provides: new Map([[id, version]]),
    depends: Object.fromEntries(
      [{ id: 'quilt_loader' }, ...required].map(entry => [entry?.id ?? '', ['*']]),
    ),
    breaks: {},
    clientOnly: false,
  };
};

const asMap = (value: YamlValue | undefined): Record<string, YamlValue> =>
  typeof value === 'object' && !Array.isArray(value) ? value : {};

const asList = (value: YamlValue | undefined): string[] =>
  (Array.isArray(value) ? value : [value]).filter(
    (item): item is string => typeof item === 'string' && item !== '',
  );

const asText = (value: YamlValue | undefined): string => (typeof value === 'string' ? value : '');

const readPlugin = async (archive: Archive): Promise<ModMetadata | undefined> => {
  const paperText = await archive.readText('paper-plugin.yml');
  const text = paperText ?? (await archive.readText('plugin.yml'));
  if (text === undefined) return undefined;
  const descriptor = asMap(parseYaml(text));
  const name = asText(descriptor.name);
  if (!name) return undefined;
  const version = asText(descriptor.version);
  const apiVersion = asText(descriptor['api-version']);
  const required =
    paperText === undefined
      ? asList(descriptor.depend)
      : Object.entries(asMap(asMap(descriptor.dependencies).server))
          .filter(([, options]) => asMap(options).required !== 'false')
          .map(([id]) => id);
  return {
    id: name,
    name,
    version,
    provides: new Map([name, ...asList(descriptor.provides)].map(id => [id, version])),
    depends: {
      ...Object.fromEntries(required.map(id => [id, ['*']])),
      ...(apiVersion ? { minecraft: [`>=${apiVersion}-`] } : {}),
    },
    breaks: {},
    clientOnly: false,
  };
};

export const readMetadata = async (
  path: string,
  kind: ModServerKind,
): Promise<ModMetadata | undefined> => {
  try {
    return await Archive.use(path, { remaining: UNPACK_BUDGET }, async archive =>
      kind === 'paper'
        ? readPlugin(archive)
        : ((await readFabric(archive)) ?? (await readQuilt(archive))),
    );
  } catch {
    return undefined;
  }
};

export const hashFile = async (path: string): Promise<string> => {
  const digest = createHash('sha512');
  await pipeline(createReadStream(path), digest);
  return digest.digest('hex');
};

const inspected = new Map<string, JarInfo & { stamp: string }>();

export const inspectJar = async (path: string, kind: ModServerKind): Promise<JarInfo> => {
  const { size, mtimeMs } = await stat(path);
  const stamp = `${kind}:${size}:${mtimeMs}`;
  const known = inspected.get(path);
  if (known?.stamp === stamp) return known;
  const [sha512, metadata] = await Promise.all([hashFile(path), readMetadata(path, kind)]);
  const info = { stamp, sha512, metadata };
  inspected.set(path, info);
  return info;
};
