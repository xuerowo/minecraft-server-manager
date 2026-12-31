import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout } from 'node:timers/promises';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { AppError } from '@shared/errors';
import { isMissing, renameWithRetry, toFileError } from './files';

export interface ZipSource {
  absolute: string;
  name: string;
  size: number;
  modifiedAt: number;
}

export class SourceChangedError extends Error {}

export interface ZipEntry {
  name: string;
  size: number;
  directory: boolean;
  raw: yauzl.Entry;
}

type Progress = (done: number, total: number) => void;

const ALREADY_COMPRESSED = /\.(zip|jar|png|gz|mrpack|ogg)$/i;
const MUST_STAY_STILL = /\.(mca|mcr|mcc|dat)$/i;
const WHOLE_LIMIT = 64 * 1024 * 1024;
const READ_ATTEMPTS = 5;
const READ_PAUSE_MS = 100;
const FAST_COMPRESSION = /\.(mca|mcr|mcc|dat|dat_old|nbt)$/i;

const decoders = ['utf-8', 'big5', 'gb18030'].map(label => new TextDecoder(label, { fatal: true }));

const decodeName = (bytes: Buffer): string => {
  for (const decoder of decoders) {
    try {
      return decoder.decode(bytes);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
  }
  return bytes.toString('latin1');
};

const chooseDecoder = (names: Buffer[]): ((bytes: Buffer) => string) => {
  const shared = decoders.find(decoder =>
    names.every(name => {
      try {
        decoder.decode(name);
        return true;
      } catch {
        return false;
      }
    }),
  );
  return shared ? bytes => shared.decode(bytes) : decodeName;
};

const NAME_LIMIT = 1024;
const SEGMENT_LIMIT = 255;
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³]) *(\.|$)/i;

const segmentsOf = (name: string): string[] => name.split(/[/\\]/);

const refuse = (name: string): never => {
  throw new AppError('archive-unsafe', { file: name.slice(0, 120) });
};

export const assertContained = (name: string): void => {
  if (/^[/\\]|[:\0]/.test(name) || segmentsOf(name).some(segment => /[. ]$/.test(segment)))
    refuse(name);
};

export const assertSafeName = (name: string): void => {
  assertContained(name);
  if (name.length > NAME_LIMIT || segmentsOf(name).some(segment => DEVICE.test(segment)))
    refuse(name);
};

const checksum = (): { stream: Transform; result: () => { crc: number; size: number } } => {
  let crc = 0;
  let size = 0;
  return {
    stream: new Transform({
      transform(chunk: Buffer, _encoding, done) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        done(null, chunk);
      },
    }),
    result: () => ({ crc, size }),
  };
};

export class ZipReader {
  private constructor(
    private readonly file: yauzl.ZipFile,
    readonly entries: ZipEntry[],
  ) {}

  static async open(path: string, maxEntries = Infinity): Promise<ZipReader> {
    let opened: yauzl.ZipFile | undefined;
    try {
      const file = await yauzl.openPromise(path, {
        lazyEntries: true,
        autoClose: false,
        decodeStrings: false,
      });
      opened = file;
      if (file.entryCount > maxEntries) throw new AppError('archive-too-large');
      const raw: yauzl.Entry[] = [];
      await new Promise<void>((done, fail) => {
        file.on('entry', (entry: yauzl.Entry) => {
          raw.push(entry);
          file.readEntry();
        });
        file.once('end', done);
        file.once('error', fail);
        file.readEntry();
      });
      const decode = chooseDecoder(raw.map(entry => entry.fileName as unknown as Buffer));
      const entries = raw.map(entry => {
        const name = decode(entry.fileName as unknown as Buffer)
          .replace(/\\/g, '/')
          .replace(/^(\.\/)+/, '');
        return { name, size: entry.uncompressedSize, directory: name.endsWith('/'), raw: entry };
      });
      return new ZipReader(file, entries);
    } catch (error) {
      opened?.close();
      if (error instanceof AppError) throw error;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new AppError('backup-not-found');
      if (['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? ''))
        throw toFileError(error, path);
      throw new AppError('archive-corrupt', {}, { cause: error });
    }
  }

  private async pipe(
    entry: ZipEntry,
    sink: NodeJS.WritableStream | null,
    signal?: AbortSignal,
  ): Promise<void> {
    const check = checksum();
    const source: Readable = await this.file.openReadStreamPromise(entry.raw);
    const options = signal ? { signal } : {};
    if (sink) await pipeline(source, check.stream, sink, options);
    else await pipeline(source, check.stream.resume(), options);
    const { crc, size } = check.result();
    if (crc !== entry.raw.crc32 >>> 0 || size !== entry.size)
      throw new AppError('archive-corrupt', { file: entry.name });
  }

  async read(name: string, limit = 64 * 1024 * 1024): Promise<Buffer | null> {
    const entry = this.entries.find(candidate => candidate.name === name && !candidate.directory);
    if (!entry) return null;
    if (entry.size > limit) throw new AppError('archive-too-large');
    const chunks: Buffer[] = [];
    const collect = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        chunks.push(chunk);
        done();
      },
    });
    await this.pipe(entry, collect.resume());
    return Buffer.concat(chunks);
  }

  async verify(onProgress?: Progress, signal?: AbortSignal): Promise<void> {
    const total = this.entries.reduce((sum, entry) => sum + entry.size, 0);
    let done = 0;
    for (const entry of this.entries) {
      if (entry.directory) continue;
      await this.pipe(entry, null, signal);
      onProgress?.((done += entry.size), total);
    }
  }

  async extract(
    destination: string,
    select: (name: string) => string | null,
    onProgress?: Progress,
    signal?: AbortSignal,
  ): Promise<number> {
    const root = resolve(destination);
    const jobs = this.entries.flatMap(entry => {
      assertContained(entry.name);
      const target = select(entry.name);
      if (target === null || target === '') return [];
      assertContained(target);
      if (
        /[<>"|?*\p{Cc}]/u.test(target) ||
        segmentsOf(target).some(segment => segment.length > SEGMENT_LIMIT)
      )
        refuse(entry.name);
      const absolute = resolve(join(root, target));
      if (!absolute.startsWith(root + sep))
        throw new AppError('archive-unsafe', { file: entry.name });
      return [{ entry, absolute }];
    });
    const total = jobs.reduce((sum, job) => sum + job.entry.size, 0);
    let done = 0;
    let files = 0;
    for (const { entry, absolute } of jobs) {
      try {
        await mkdir(entry.directory ? absolute : dirname(absolute), { recursive: true });
        if (entry.directory) continue;
        await this.pipe(entry, createWriteStream(absolute, { flags: 'wx' }), signal);
      } catch (error) {
        if (signal?.aborted) throw new AppError('cancelled');
        if (['EEXIST', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''))
          refuse(entry.name);
        throw toFileError(error, absolute);
      }
      files++;
      onProgress?.((done += entry.size), total);
    }
    return files;
  }

  close(): void {
    this.file.close();
  }
}

export const withZip = async <T>(
  path: string,
  use: (zip: ZipReader) => Promise<T>,
  maxEntries?: number,
): Promise<T> => {
  const zip = await ZipReader.open(path, maxEntries);
  try {
    return await use(zip);
  } finally {
    zip.close();
  }
};

export interface CreateZipOptions {
  extra?: { name: string; content: string }[];
  signal?: AbortSignal;
  onCompress?: Progress;
  onVerify?: Progress;
}

const readWhole = async (path: string): Promise<Buffer> => {
  for (let attempt = 1; ; attempt++) {
    const before = await stat(path);
    const bytes = await readFile(path);
    const after = await stat(path);
    const steady = before.mtimeMs === after.mtimeMs && bytes.length === after.size;
    if (steady || attempt === READ_ATTEMPTS) return bytes;
    await setTimeout(READ_PAUSE_MS);
  }
};

const isReadWhole = ({ name, size }: ZipSource): boolean =>
  !MUST_STAY_STILL.test(name) && size <= WHOLE_LIMIT;

const readAsListed = ({ absolute, size }: ZipSource): Readable =>
  size === 0 ? Readable.from([]) : createReadStream(absolute, { end: size - 1 });

const assertUnchanged = async (sources: ZipSource[]): Promise<void> => {
  for (const { absolute, name, size, modifiedAt } of sources) {
    if (!MUST_STAY_STILL.test(name)) continue;
    const now = await stat(absolute).catch(() => null);
    if (now?.size !== size || now.mtimeMs !== modifiedAt) throw new SourceChangedError(name);
  }
};

export const createVerifiedZip = async (
  destination: string,
  sources: ZipSource[],
  options: CreateZipOptions = {},
): Promise<void> => {
  const partial = `${destination}.partial`;
  const total = sources.reduce((sum, source) => sum + source.size, 0);
  await mkdir(dirname(destination), { recursive: true });
  await rm(partial, { force: true });

  try {
    const archive = new yazl.ZipFile();
    const failure = new Promise<never>((_resolve, reject) =>
      archive.on('error', (error: Error) =>
        reject(
          /unexpected number of bytes/.test(error.message) || isMissing(error)
            ? new SourceChangedError(error.message)
            : error,
        ),
      ),
    );
    for (const source of sources) {
      const compress = !ALREADY_COMPRESSED.test(source.name);
      archive.addReadStreamLazy(
        source.name,
        {
          compress,
          ...(isReadWhole(source) ? {} : { size: source.size }),
          mtime: new Date(source.modifiedAt),
          ...(compress && FAST_COMPRESSION.test(source.name) ? { compressionLevel: 1 } : {}),
        },
        use => {
          const fail = (error: unknown): boolean => archive.emit('error', error);
          if (isReadWhole(source)) {
            readWhole(source.absolute).then(
              bytes => use(null, Readable.from(bytes.length > 0 ? [bytes] : [])),
              fail,
            );
            return;
          }
          const content = readAsListed(source);
          content.on('error', fail);
          use(null, content);
        },
      );
    }
    for (const { name, content } of options.extra ?? [])
      archive.addBuffer(Buffer.from(content), name);
    archive.end();

    let written = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        written += chunk.length;
        options.onCompress?.(Math.min(written, total), total);
        done(null, chunk);
      },
    });
    await Promise.race([
      pipeline(
        archive.outputStream,
        meter,
        createWriteStream(partial),
        options.signal ? { signal: options.signal } : {},
      ),
      failure,
    ]);

    await assertUnchanged(sources);
    await withZip(partial, async zip => {
      const expected = new Set([
        ...sources.map(source => source.name),
        ...(options.extra ?? []).map(item => item.name),
      ]);
      const actual = new Set(zip.entries.map(entry => entry.name));
      if (expected.size !== actual.size || [...expected].some(name => !actual.has(name))) {
        throw new AppError('backup-incomplete');
      }
      await zip.verify(options.onVerify, options.signal);
    });
    await renameWithRetry(partial, destination);
  } catch (error) {
    await rm(partial, { force: true, maxRetries: 10, retryDelay: 100 });
    if (options.signal?.aborted) throw new AppError('cancelled');
    if (error instanceof AppError || error instanceof SourceChangedError) throw error;
    throw toFileError(error, (error as NodeJS.ErrnoException).path ?? destination);
  }
};
