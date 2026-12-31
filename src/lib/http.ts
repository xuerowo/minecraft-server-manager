import { createHash } from 'node:crypto';
import dns from 'node:dns';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { LookupFunction } from 'node:net';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Agent, errors, fetch, type RequestInit, type Response } from 'undici';
import { AppError } from '@shared/errors';

export const USER_AGENT =
  'xuerowo/minecraft-server-manager (github.com/xuerowo/minecraft-server-manager)';

const CONNECT_TIMEOUT_MS = 6_000;
const ATTEMPTS = 4;
const MAX_JSON_BYTES = 64 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 4 * 1024 ** 3;
const BAD_ADDRESS_TTL_MS = 10 * 60_000;
const PUBLIC_RESOLVERS = ['1.1.1.1', '8.8.8.8'];

const badAddresses = new Map<string, number>();
const knownAddresses = new Map<string, Set<string>>();

const isBad = (address: string): boolean => (badAddresses.get(address) ?? 0) > Date.now();

const resolveWith = async (host: string, servers?: string[]): Promise<string[]> => {
  if (!servers)
    return (await dns.promises.lookup(host, { all: true, family: 4 })).map(entry => entry.address);
  const resolver = new dns.promises.Resolver({ timeout: 2_000, tries: 1 });
  resolver.setServers(servers);
  return resolver.resolve4(host);
};

const candidates = async (host: string): Promise<string[]> => {
  const known = knownAddresses.get(host) ?? new Set<string>();
  const addSystem = await resolveWith(host).then(
    list => list.forEach(address => known.add(address)),
    (error: unknown) => error,
  );
  if (![...known].some(address => !isBad(address))) {
    const extra = await Promise.allSettled(
      PUBLIC_RESOLVERS.map(server => resolveWith(host, [server])),
    );
    for (const result of extra) {
      if (result.status === 'fulfilled') result.value.forEach(address => known.add(address));
    }
  }
  if (known.size === 0)
    throw addSystem instanceof Error ? addSystem : new Error(`no address for ${host}`);
  knownAddresses.set(host, known);
  return [...known].sort((a, b) => Number(isBad(a)) - Number(isBad(b)));
};

const lookup: LookupFunction = (host, options, callback) => {
  candidates(host).then(
    addresses => {
      if (options.all)
        callback(
          null,
          addresses.map(address => ({ address, family: 4 })),
        );
      else callback(null, addresses[0] ?? '', 4);
    },
    (error: NodeJS.ErrnoException) => callback(error, '', 4),
  );
};

const agent = new Agent({
  connect: {
    lookup,
    timeout: CONNECT_TIMEOUT_MS,
    autoSelectFamily: true,
    autoSelectFamilyAttemptTimeout: 1_500,
  },
  headersTimeout: 20_000,
  bodyTimeout: 30_000,
});

const collectFailedAddresses = (error: unknown, seen: string[] = []): string[] => {
  if (!(error instanceof Error)) return seen;
  if ('address' in error && typeof error.address === 'string') seen.push(error.address);
  if (error instanceof AggregateError)
    error.errors.forEach(inner => collectFailedAddresses(inner, seen));
  collectFailedAddresses(error.cause, seen);
  return seen;
};

const markFailure = (host: string, error: unknown): void => {
  const failed = collectFailedAddresses(error);
  const targets =
    failed.length > 0
      ? failed
      : [...(knownAddresses.get(host) ?? [])].filter(a => !isBad(a)).slice(0, 1);
  for (const address of targets) badAddresses.set(address, Date.now() + BAD_ADDRESS_TTL_MS);
};

const readLimited = async (response: Response, limit: number): Promise<Buffer> => {
  const chunks: Uint8Array[] = [];
  let received = 0;
  for await (const chunk of response.body ?? []) {
    received += (chunk as Uint8Array).length;
    if (received > limit) throw new AppError('download-corrupt', { file: response.url });
    chunks.push(chunk as Uint8Array);
  }
  return Buffer.concat(chunks);
};

const sleep = (ms: number, signal?: AbortSignal | null): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new AppError('cancelled'));
      },
      { once: true },
    );
  });

export interface RequestOptions {
  signal?: AbortSignal;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  redirect?: 'follow' | 'error';
}

export const request = async (url: string, options: RequestOptions = {}): Promise<Response> => {
  const { host, hostname } = new URL(url);
  const init: RequestInit = {
    dispatcher: agent,
    method: options.method ?? 'GET',
    headers: { 'user-agent': USER_AGENT, ...options.headers },
    ...(options.body === undefined ? {} : { body: options.body }),
    ...(options.signal ? { signal: options.signal } : {}),
    redirect: options.redirect ?? 'follow',
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (options.signal?.aborted) throw new AppError('cancelled');
    if (attempt > 0) await sleep(300 * 2 ** attempt, options.signal);
    try {
      const response = await fetch(url, init);
      if (response.ok) return response;
      await response.body?.cancel();
      if (response.status < 500 && response.status !== 429) {
        throw new AppError('http-status', { host, status: response.status });
      }
      lastError = new AppError('http-status', { host, status: response.status });
    } catch (error) {
      if (options.signal?.aborted) throw new AppError('cancelled');
      if (error instanceof AppError) throw error;
      markFailure(hostname, error);
      lastError = error;
    }
  }
  if (lastError instanceof AppError) throw lastError;
  throw new AppError('offline', { host }, { cause: lastError });
};

export const fetchBytes = async (
  url: string,
  limit: number,
  options?: RequestOptions,
): Promise<Buffer> => {
  const response = await request(url, options);
  return readLimited(response, limit).catch((error: unknown) => {
    if (options?.signal?.aborted) throw new AppError('cancelled');
    if (error instanceof AppError) throw error;
    throw new AppError('offline', { host: new URL(url).host }, { cause: error });
  });
};

export const fetchJson = async <T>(
  url: string,
  parse: (value: unknown) => T,
  options?: RequestOptions,
): Promise<T> =>
  parse(JSON.parse((await fetchBytes(url, MAX_JSON_BYTES, options)).toString('utf8')));

export interface DownloadOptions {
  signal?: AbortSignal;
  hash?: { algorithm: 'sha1' | 'sha256' | 'sha512'; value: string };
  size?: number;
  onProgress?: (received: number, total: number | undefined) => void;
}

const downloadOnce = async (
  url: string,
  destination: string,
  options: DownloadOptions,
): Promise<void> => {
  const response = await request(url, options.signal ? { signal: options.signal } : {});
  if (!response.body) throw new AppError('download-corrupt', { file: url });

  const total = options.size ?? (Number(response.headers.get('content-length')) || undefined);
  const digest = createHash(options.hash?.algorithm ?? 'sha256');
  let received = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      if (received > (options.size ?? MAX_DOWNLOAD_BYTES))
        return done(new AppError('download-corrupt', { file: new URL(url).pathname }));
      digest.update(chunk);
      options.onProgress?.(received, total);
      done(null, chunk);
    },
  });

  await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(destination), {
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const sizeMatches = options.size === undefined || options.size === received;
  const hashMatches = !options.hash || digest.digest('hex') === options.hash.value.toLowerCase();
  if (!sizeMatches || !hashMatches)
    throw new AppError('download-corrupt', { file: new URL(url).pathname });
};

const isRetryable = (error: unknown): boolean =>
  error instanceof AppError
    ? error.code === 'download-corrupt'
    : error instanceof errors.UndiciError ||
      ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_BODY_TIMEOUT'].includes(
        (error as NodeJS.ErrnoException).code ?? '',
      ) ||
      error instanceof TypeError;

export const downloadFile = async (
  url: string,
  destination: string,
  options: DownloadOptions = {},
): Promise<void> => {
  for (let attempt = 1; ; attempt++) {
    try {
      await downloadOnce(url, destination, options);
      return;
    } catch (error) {
      await rm(destination, { force: true, maxRetries: 5, retryDelay: 100 });
      if (options.signal?.aborted) throw new AppError('cancelled');
      if (attempt >= 3 || !isRetryable(error)) {
        if (error instanceof AppError || (error as NodeJS.ErrnoException).code === 'ENOSPC')
          throw error;
        throw new AppError('offline', { host: new URL(url).host }, { cause: error });
      }
    }
  }
};
