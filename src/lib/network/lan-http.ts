import { request } from 'node:http';
import { GatewayUnreachable } from './gateway';

const TIMEOUT_MS = 4_000;
const MAX_BODY_BYTES = 512 * 1024;

export interface LanResponse {
  status: number;
  body: string;
}

export interface LanRequest {
  localAddress: string;
  headers?: Record<string, string>;
  body?: string;
}

export const requestLan = (url: URL, options: LanRequest): Promise<LanResponse> =>
  new Promise((resolve, reject) => {
    const fail = (cause: unknown): void => reject(new GatewayUnreachable({ cause }));
    const outgoing = request(
      url,
      {
        method: options.body === undefined ? 'GET' : 'POST',
        localAddress: options.localAddress,
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          connection: 'close',
          ...(options.body === undefined
            ? {}
            : { 'content-length': String(Buffer.byteLength(options.body)) }),
          ...options.headers,
        },
      },
      response => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          chunks.push(chunk);
          if (size > MAX_BODY_BYTES) outgoing.destroy(new RangeError('response too large'));
        });
        response.once('error', fail);
        response.once('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    outgoing.once('error', fail);
    outgoing.end(options.body);
  });
