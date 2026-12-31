import { promises as dns } from 'node:dns';
import { isIP } from 'node:net';
import { AppError } from '@shared/errors';
import { queryStatus, type ServerStatus } from './status';

export interface JoinAddress {
  host: string;
  port?: number;
}

const DEFAULT_PORT = 25_565;
const HOST_NAME = /^(?=.{1,253}$)([a-z\d]([a-z\d-]{0,61}[a-z\d])?\.)+[a-z][a-z\d-]*[a-z\d]$/i;

export const parseJoinAddress = (input: string): JoinAddress => {
  const text = input
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/+$/, '');
  const [host = '', portText, ...rest] = text.split(':');
  const port = portText === undefined ? undefined : Number(portText);
  const portIsValid =
    portText === undefined ||
    (/^\d{1,5}$/.test(portText) && Number(port) >= 1 && Number(port) <= 65_535);
  if (rest.length > 0 || !portIsValid || (isIP(host) !== 4 && !HOST_NAME.test(host)))
    throw new AppError('join-address-invalid', { address: input.trim() });
  return { host: host.toLowerCase(), ...(port === undefined ? {} : { port }) };
};

const resolveTarget = async ({ host, port }: JoinAddress): Promise<Required<JoinAddress>> => {
  if (port !== undefined) return { host, port };
  if (isIP(host)) return { host, port: DEFAULT_PORT };
  const [record] = await dns.resolveSrv(`_minecraft._tcp.${host}`).catch(() => []);
  return record ? { host: record.name, port: record.port } : { host, port: DEFAULT_PORT };
};

export const queryJoinAddress = async (
  address: JoinAddress,
  timeout?: number,
): Promise<ServerStatus | null> => {
  const { host, port } = await resolveTarget(address);
  return queryStatus(host, port, timeout);
};
