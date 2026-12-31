import { createSocket } from 'node:dgram';
import { GatewayUnreachable, LEASE_SECONDS, type AddOutcome, type Gateway } from './gateway';

const NAT_PMP_PORT = 5_351;
const RETRY_DELAYS_MS = [250, 500, 1_000];
const OPCODE = { address: 0, mapTcp: 2 };
const RESPONSE_FLAG = 0x80;
const RESPONSE_LENGTH: Record<number, number> = { [OPCODE.address]: 12, [OPCODE.mapTcp]: 16 };

export interface NatPmpRoute {
  gateway: string;
  localAddress: string;
  port?: number;
}

const exchange = (route: NatPmpRoute, message: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    const opcode = message.readUInt8(1);
    let attempt = 0;
    let timer: NodeJS.Timeout | undefined;

    const close = (): void => {
      clearTimeout(timer);
      socket.close();
    };
    const fail = (cause?: unknown): void => {
      close();
      reject(new GatewayUnreachable({ cause }));
    };
    const send = (): void => {
      const delay = RETRY_DELAYS_MS[attempt++];
      if (delay === undefined) {
        fail();
        return;
      }
      socket.send(message);
      timer = setTimeout(send, delay);
    };

    socket.on('message', reply => {
      if (reply.length < 4 || reply.readUInt8(0) !== 0) return;
      if (reply.readUInt8(1) !== opcode + RESPONSE_FLAG) return;
      if (reply.readUInt16BE(2) === 0 && reply.length < (RESPONSE_LENGTH[opcode] ?? 0)) return;
      close();
      resolve(reply);
    });
    socket.once('error', fail);
    socket.bind(0, route.localAddress, () => {
      socket.connect(route.port ?? NAT_PMP_PORT, route.gateway, (error?: Error) => {
        if (error) fail(error);
        else send();
      });
    });
  });

const mapMessage = (port: number, externalPort: number, lease: number): Buffer => {
  const message = Buffer.alloc(12);
  message.writeUInt8(OPCODE.mapTcp, 1);
  message.writeUInt16BE(port, 4);
  message.writeUInt16BE(externalPort, 6);
  message.writeUInt32BE(lease, 8);
  return message;
};

const succeeded = (reply: Buffer): boolean => reply.readUInt16BE(2) === 0;

const createNatPmpGateway = (route: NatPmpRoute): Gateway => {
  const remove = async (port: number): Promise<void> => {
    if (!succeeded(await exchange(route, mapMessage(port, 0, 0)))) throw new GatewayUnreachable();
  };

  return {
    localAddress: route.localAddress,

    async readExternalAddress(): Promise<string | null> {
      const reply = await exchange(route, Buffer.from([0, OPCODE.address]));
      const address = succeeded(reply) ? [...reply.subarray(8, 12)].join('.') : '0.0.0.0';
      return address === '0.0.0.0' ? null : address;
    },

    findMapping: () => Promise.resolve('unreadable'),

    async addMapping(port): Promise<AddOutcome> {
      const reply = await exchange(route, mapMessage(port, port, LEASE_SECONDS));
      if (!succeeded(reply)) return 'refused';
      if (reply.readUInt16BE(10) === port) return 'open';
      await remove(port);
      return 'conflict';
    },

    removeMapping: remove,
  };
};

export const openNatPmpGateway = async (route: NatPmpRoute): Promise<Gateway | null> => {
  const gateway = createNatPmpGateway(route);
  try {
    await gateway.readExternalAddress();
    return gateway;
  } catch (error) {
    if (error instanceof GatewayUnreachable) return null;
    throw error;
  }
};
