import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { AppError } from '@shared/errors';
import { exists, removeTree, renameWithRetry } from './files';
import { downloadFile, fetchJson } from './http';
import { withZip } from './zip';

const run = promisify(execFile);

const releaseSchema = z
  .array(
    z.object({
      release_name: z.string(),
      binary: z.object({
        package: z.object({
          link: z.url(),
          checksum: z.string(),
          size: z.number(),
          name: z.string(),
        }),
      }),
    }),
  )
  .min(1);

export interface JavaRuntime {
  path: string;
  major: number;
  managed: boolean;
}

export type JavaProgress = (
  step: 'downloading-java' | 'extracting' | 'verifying',
  done: number,
  total: number,
) => void;

interface Installation {
  job: Promise<JavaRuntime>;
  followers: Set<JavaProgress>;
  stop: AbortController;
}

export const probeJava = async (path: string): Promise<{ major: number; home: string } | null> => {
  try {
    const { stderr, stdout } = await run(path, ['-XshowSettings:properties', '-version'], {
      timeout: 20_000,
      windowsHide: true,
    });
    const output = stderr + stdout;
    const version = /java\.specification\.version = (?:1\.)?(\d+)/.exec(output)?.[1];
    const home = /java\.home = (.+)/.exec(output)?.[1]?.trim();
    return version && home ? { major: Number(version), home } : null;
  } catch {
    return null;
  }
};

export const realExecutable = async (path: string): Promise<JavaRuntime | null> => {
  const probe = await probeJava(path);
  if (!probe) return null;
  const direct = join(probe.home, 'bin', 'java.exe');
  return { path: (await exists(direct)) ? direct : path, major: probe.major, managed: false };
};

export class JavaStore {
  private readonly installing = new Map<number, Installation>();

  constructor(private readonly root: string) {}

  executable(major: number): string {
    return join(this.root, String(major), 'bin', 'java.exe');
  }

  owns(path: string): boolean {
    return path.toLowerCase().startsWith(this.root.toLowerCase());
  }

  async installed(): Promise<number[]> {
    if (!(await exists(this.root))) return [];
    const names = await readdir(this.root);
    const present = await Promise.all(
      names
        .filter(name => /^\d+$/.test(name))
        .map(async name => ((await exists(this.executable(Number(name)))) ? Number(name) : 0)),
    );
    return present.filter(Boolean).sort((a, b) => a - b);
  }

  ensure(
    major: number,
    onProgress: JavaProgress = () => undefined,
    signal?: AbortSignal,
  ): Promise<JavaRuntime> {
    const installation = this.installing.get(major) ?? this.begin(major);
    return new Promise((resolve, reject) => {
      const leave = (): void => {
        installation.followers.delete(onProgress);
        signal?.removeEventListener('abort', cancel);
      };
      const cancel = (): void => {
        leave();
        if (installation.followers.size === 0) {
          this.installing.delete(major);
          installation.stop.abort();
        }
        reject(new AppError('cancelled'));
      };
      installation.followers.add(onProgress);
      if (signal?.aborted) return cancel();
      signal?.addEventListener('abort', cancel, { once: true });
      installation.job.then(resolve, reject).finally(leave);
    });
  }

  private begin(major: number): Installation {
    const stop = new AbortController();
    const followers = new Set<JavaProgress>();
    const job = this.install(
      major,
      (...progress) => followers.forEach(follow => follow(...progress)),
      stop.signal,
    ).finally(() => {
      if (this.installing.get(major) === installation) this.installing.delete(major);
    });
    const installation: Installation = { job, followers, stop };
    this.installing.set(major, installation);
    return installation;
  }

  private async install(
    major: number,
    onProgress: JavaProgress,
    signal: AbortSignal,
  ): Promise<JavaRuntime> {
    const runtime = { path: this.executable(major), major, managed: true };
    if (await exists(runtime.path)) return runtime;

    const url =
      `https://api.adoptium.net/v3/assets/latest/${major}/hotspot` +
      '?os=windows&architecture=x64&image_type=jre&vendor=eclipse';
    const [release] = await fetchJson(url, value => releaseSchema.parse(value), { signal }).catch(
      (error: unknown) => {
        if (error instanceof AppError && error.code === 'cancelled') throw error;
        throw new AppError('java-download-failed', { major }, { cause: error });
      },
    );
    if (!release) throw new AppError('java-unavailable', { major });

    const work = join(this.root, `.install-${randomUUID()}`);
    const archive = join(work, 'java.zip');
    const unpacked = join(work, 'java');
    const { link, checksum, size } = release.binary.package;
    try {
      await mkdir(work, { recursive: true });
      await downloadFile(link, archive, {
        size,
        hash: { algorithm: 'sha256', value: checksum },
        onProgress: received => onProgress('downloading-java', received, size),
        signal,
      });
      await withZip(archive, zip =>
        zip.extract(
          unpacked,
          name => name.split('/').slice(1).join('/'),
          (done, total) => onProgress('extracting', done, total),
          signal,
        ),
      );
      onProgress('verifying', 1, 1);
      const probe = await probeJava(join(unpacked, 'bin', 'java.exe'));
      if (probe?.major !== major) throw new AppError('java-download-failed', { major });
      signal.throwIfAborted();
      if (await exists(runtime.path)) return runtime;
      const target = join(this.root, String(major));
      await removeTree(target);
      await renameWithRetry(unpacked, target);
      return runtime;
    } finally {
      await removeTree(work);
    }
  }
}
