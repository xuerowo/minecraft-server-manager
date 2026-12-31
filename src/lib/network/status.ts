import { connect } from 'node:net';
import { z } from 'zod';

export interface ServerStatus {
  online: number;
  max: number;
  sample: { name: string; id: string }[];
  version: string;
  protocol: number;
  motd: string;
  latency: number;
}

const UNSPECIFIED_PROTOCOL = -1;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

const responseSchema = z.object({
  version: z.object({ name: z.string(), protocol: z.number() }),
  players: z
    .object({
      online: z.number(),
      max: z.number(),
      sample: z.array(z.object({ name: z.string(), id: z.string() })).nullish(),
    })
    .default({ online: 0, max: 0 }),
  description: z.unknown(),
});

const encodeVarInt = (value: number): Buffer => {
  const bytes: number[] = [];
  let rest = value >>> 0;
  do {
    const more = rest > 0x7f;
    bytes.push((rest & 0x7f) | (more ? 0x80 : 0));
    rest >>>= 7;
  } while (rest > 0);
  return Buffer.from(bytes);
};

const decodeVarInt = (data: Buffer, offset: number): { value: number; next: number } | null => {
  let value = 0;
  for (let index = 0; index < 5; index++) {
    const byte = data[offset + index];
    if (byte === undefined) return null;
    value |= (byte & 0x7f) << (7 * index);
    if ((byte & 0x80) === 0) return { value: value >>> 0, next: offset + index + 1 };
  }
  throw new RangeError('varint too long');
};

const encodeString = (text: string): Buffer => {
  const bytes = Buffer.from(text, 'utf8');
  return Buffer.concat([encodeVarInt(bytes.length), bytes]);
};

const encodePacket = (id: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat([encodeVarInt(id), ...parts]);
  return Buffer.concat([encodeVarInt(body.length), body]);
};

const statusRequest = (host: string, port: number): Buffer => {
  const portBytes = Buffer.alloc(2);
  portBytes.writeUInt16BE(port);
  const handshake = encodePacket(
    0,
    encodeVarInt(UNSPECIFIED_PROTOCOL),
    encodeString(host),
    portBytes,
    encodeVarInt(1),
  );
  return Buffer.concat([handshake, encodePacket(0)]);
};

const takePacket = (data: Buffer): { id: number; body: Buffer; rest: Buffer } | null => {
  const length = decodeVarInt(data, 0);
  if (!length) return null;
  if (length.value > MAX_RESPONSE_BYTES) throw new RangeError('packet too large');
  const end = length.next + length.value;
  if (data.length < end) return null;
  const packet = data.subarray(length.next, end);
  const id = decodeVarInt(packet, 0);
  if (!id) throw new RangeError('empty packet');
  return { id: id.value, body: packet.subarray(id.next), rest: data.subarray(end) };
};

const plainText = (component: unknown): string => {
  if (typeof component === 'string') return component;
  if (Array.isArray(component)) return component.map(plainText).join('');
  if (typeof component !== 'object' || component === null) return '';
  const { text, translate, extra } = component as Record<string, unknown>;
  return plainText(text ?? translate) + plainText(extra);
};

export const stripFormatting = (text: string): string => text.replace(/§./gu, '');

const parseResponse = (body: Buffer): Omit<ServerStatus, 'latency'> => {
  const length = decodeVarInt(body, 0);
  if (!length) throw new RangeError('missing status text');
  const json = body.subarray(length.next, length.next + length.value).toString('utf8');
  const { version, players, description } = responseSchema.parse(JSON.parse(json));
  return {
    online: players.online,
    max: players.max,
    sample: players.sample ?? [],
    version: stripFormatting(version.name),
    protocol: version.protocol,
    motd: stripFormatting(plainText(description)),
  };
};

export const queryStatus = (
  host: string,
  port: number,
  timeout = 5_000,
): Promise<ServerStatus | null> =>
  new Promise(resolve => {
    const socket = connect({ host, port });
    let received: Buffer = Buffer.alloc(0);
    let status: Omit<ServerStatus, 'latency'> | undefined;
    let sentAt = 0;
    let latency = 0;

    const finish = (): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve(status ? { ...status, latency } : null);
    };
    const timer = setTimeout(finish, timeout);

    const handlePacket = (id: number, body: Buffer): void => {
      latency = Math.max(1, Math.round(performance.now() - sentAt));
      if (status) {
        finish();
        return;
      }
      if (id !== 0) throw new RangeError('unexpected packet');
      status = parseResponse(body);
      sentAt = performance.now();
      socket.write(encodePacket(1, Buffer.alloc(8)));
    };

    socket.setNoDelay(true);
    socket.once('connect', () => {
      sentAt = performance.now();
      socket.write(statusRequest(host, port));
    });
    socket.on('data', chunk => {
      received = Buffer.concat([received, chunk]);
      try {
        const packet = takePacket(received);
        if (!packet) return;
        received = packet.rest;
        handlePacket(packet.id, packet.body);
      } catch {
        finish();
      }
    });
    socket.once('error', finish);
    socket.once('close', finish);
  });

export const acceptsConnections = (host: string, port: number, timeout = 2_000): Promise<boolean> =>
  new Promise(resolve => {
    const socket = connect({ host, port, timeout });
    const finish = (accepted: boolean) => () => {
      socket.destroy();
      resolve(accepted);
    };
    socket.once('connect', finish(true));
    socket.once('timeout', finish(false));
    socket.once('error', finish(false));
  });
