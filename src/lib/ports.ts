import { createServer } from 'node:net';
import koffi from 'koffi';

const LISTENERS_WITH_OWNER = 3;
const TABLES = [
  { family: 2, rowSize: 24, portAt: 8 },
  { family: 23, rowSize: 56, portAt: 20 },
];
const TOO_SMALL = 122;

const readTcpTable = koffi
  .load('iphlpapi.dll')
  .func(
    'uint32 GetExtendedTcpTable(_Out_ uint8 *table, _Inout_ uint32 *size, bool order, uint32 family, int kind, uint32 reserved)',
  );

const readTable = (family: number): Buffer | null => {
  const size = [16_384];
  for (;;) {
    const table = Buffer.alloc(Number(size[0]));
    const status = Number(readTcpTable(table, size, false, family, LISTENERS_WITH_OWNER, 0));
    if (status === 0) return table;
    if (status !== TOO_SMALL) return null;
  }
};

const listeningPorts = (): Set<number> =>
  new Set(
    TABLES.flatMap(({ family, rowSize, portAt }) => {
      const table = readTable(family);
      if (!table) return [];
      return Array.from({ length: table.readUInt32LE(0) }, (_, row) =>
        table.readUInt16BE(4 + row * rowSize + portAt),
      );
    }),
  );

const canListen = (port: number): Promise<boolean> =>
  new Promise(resolve => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen({ port, host: '127.0.0.1', exclusive: true }, () =>
      probe.close(() => resolve(true)),
    );
  });

export const isPortFree = async (port: number): Promise<boolean> =>
  !listeningPorts().has(port) && (await canListen(port));

export const suggestPort = async (taken: ReadonlySet<number>, from = 25565): Promise<number> => {
  const used = listeningPorts();
  for (let port = from; port < 65535; port++) {
    if (!taken.has(port) && !used.has(port) && (await canListen(port))) return port;
  }
  return from;
};
