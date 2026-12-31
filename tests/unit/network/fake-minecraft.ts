import { once } from 'node:events';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

const varInt = (value: number): Buffer => {
  const bytes: number[] = [];
  do {
    bytes.push((value & 0x7f) | (value > 0x7f ? 0x80 : 0));
    value >>>= 7;
  } while (value > 0);
  return Buffer.from(bytes);
};

const packet = (id: number, body: Buffer): Buffer =>
  Buffer.concat([varInt(body.length + 1), Buffer.from([id]), body]);

export const statusPacket = (status: unknown): Buffer => {
  const json = Buffer.from(JSON.stringify(status));
  return packet(0, Buffer.concat([varInt(json.length), json]));
};

export const listen = async (
  onConnection: (socket: Socket) => void,
): Promise<{ port: number; close: () => void }> => {
  const sockets = new Set<Socket>();
  const server: Server = createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => sockets.delete(socket));
    onConnection(socket);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    port: (server.address() as AddressInfo).port,
    close: () => {
      sockets.forEach(socket => socket.destroy());
      server.close();
    },
  };
};

export const listenAsMinecraft = (status: unknown, answersPing = true, chunkSize = 7) =>
  listen(socket => {
    let answered = false;
    socket.on('data', () => {
      if (answered) {
        if (answersPing) socket.write(packet(1, Buffer.alloc(8)));
        else socket.destroy();
        return;
      }
      answered = true;
      const reply = statusPacket(status);
      for (let start = 0; start < reply.length; start += chunkSize)
        socket.write(reply.subarray(start, start + chunkSize));
    });
  });
