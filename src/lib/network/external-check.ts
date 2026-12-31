import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { request } from '@lib/http';
import { AppError } from '@shared/errors';
import { stripFormatting, type ServerStatus } from './status';

export type ExternalVerdict = 'online' | 'offline' | 'unavailable';

export interface ExternalReport {
  online: boolean;
  age: number;
  expiresIn: number;
  max?: number;
  version?: string;
  motd?: string;
}

export interface ExternalProvider {
  url: (host: string, port: number) => string;
  parse: (body: unknown, servedAt: number) => ExternalReport;
}

export interface ExternalCheckRequest {
  host: string;
  port: number;
  expected: Pick<ServerStatus, 'max' | 'version' | 'motd'>;
  changedAt?: number;
  signal?: AbortSignal;
  providers?: [primary: ExternalProvider, backup: ExternalProvider];
}

const REQUEST_TIMEOUT_MS = 15_000;
const FRESH_WITHIN_MS = 3_000;
const EXPIRY_MARGIN_MS = 1_500;
const LONGEST_WAIT_MS = 65_000;

const mcstatusSchema = z.object({
  online: z.boolean(),
  retrieved_at: z.number(),
  expires_at: z.number(),
  version: z.object({ name_clean: z.string() }).nullish(),
  players: z.object({ max: z.number().nullish() }).nullish(),
  motd: z.object({ clean: z.string() }).nullish(),
});

export const mcstatus: ExternalProvider = {
  url: (host, port) => `https://api.mcstatus.io/v2/status/java/${host}:${port}`,
  parse: (body, servedAt) => {
    const report = mcstatusSchema.parse(body);
    return {
      online: report.online,
      age: servedAt - report.retrieved_at,
      expiresIn: report.expires_at - servedAt,
      ...(typeof report.players?.max === 'number' ? { max: report.players.max } : {}),
      ...(report.version ? { version: report.version.name_clean } : {}),
      ...(report.motd ? { motd: report.motd.clean } : {}),
    };
  },
};

const mcsrvstatSchema = z.object({
  online: z.boolean(),
  debug: z.object({ cachetime: z.number(), cacheexpire: z.number() }),
  version: z.string().nullish(),
  players: z.object({ max: z.number() }).nullish(),
  motd: z.object({ raw: z.array(z.string()) }).nullish(),
});

export const mcsrvstat: ExternalProvider = {
  url: (host, port) => `https://api.mcsrvstat.us/3/${host}:${port}`,
  parse: (body, servedAt) => {
    const report = mcsrvstatSchema.parse(body);
    return {
      online: report.online,
      age: servedAt - report.debug.cachetime * 1_000,
      expiresIn: report.debug.cacheexpire * 1_000 - servedAt,
      ...(report.players ? { max: report.players.max } : {}),
      ...(report.version ? { version: report.version } : {}),
      ...(report.motd ? { motd: report.motd.raw.join('\n') } : {}),
    };
  },
};

const comparable = (text: string | undefined): string =>
  stripFormatting(text ?? '').replace(/\s+/g, '');

const isSameServer = (
  report: ExternalReport,
  expected: ExternalCheckRequest['expected'],
): boolean =>
  report.max === expected.max &&
  (comparable(report.version) === comparable(expected.version) ||
    comparable(report.motd) === comparable(expected.motd));

const ask = async (
  provider: ExternalProvider,
  { host, port, expected, signal }: ExternalCheckRequest,
): Promise<ExternalReport | null> => {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await request(provider.url(host, port), {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const servedAt = Date.parse(response.headers.get('date') ?? '') || Date.now();
    const report = provider.parse(await response.json(), servedAt);
    return { ...report, online: report.online && isSameServer(report, expected) };
  } catch (error) {
    if (signal?.aborted) throw new AppError('cancelled', {}, { cause: error });
    return null;
  }
};

const isFresh = (report: ExternalReport): boolean => report.age <= FRESH_WITHIN_MS;

export const checkFromOutside = async (query: ExternalCheckRequest): Promise<ExternalVerdict> => {
  const [primary, backup] = query.providers ?? [mcstatus, mcsrvstat];
  const { changedAt = 0, signal } = query;
  const isCurrent = (report: ExternalReport): boolean =>
    isFresh(report) || report.age < Date.now() - changedAt;

  const first = await ask(primary, query);
  if (first?.online && isCurrent(first)) return 'online';

  const firstIsConclusive = first !== null && isFresh(first);
  const second = await ask(backup, query);
  if (second?.online && (isFresh(second) || (!firstIsConclusive && isCurrent(second))))
    return 'online';
  if (firstIsConclusive || (second && isFresh(second))) return 'offline';

  const cached = first
    ? { provider: primary, report: first }
    : { provider: backup, report: second };
  if (!cached.report) return 'unavailable';
  const wait = cached.report.expiresIn + EXPIRY_MARGIN_MS;
  if (wait > LONGEST_WAIT_MS) return 'unavailable';
  await delay(Math.max(0, wait), undefined, signal ? { signal } : {}).catch((cause: unknown) => {
    throw new AppError('cancelled', {}, { cause });
  });
  const retried = await ask(cached.provider, query);
  if (!retried) return 'unavailable';
  return retried.online ? 'online' : 'offline';
};
