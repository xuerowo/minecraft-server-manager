import { createServer } from 'node:net';

export const isPortFree = (port: number): Promise<boolean> =>
  new Promise(resolve => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen({ port, exclusive: true }, () => probe.close(() => resolve(true)));
  });

export const suggestPort = async (taken: ReadonlySet<number>, from = 25565): Promise<number> => {
  for (let port = from; port < 65535; port++) {
    if (!taken.has(port) && (await isPortFree(port))) return port;
  }
  return from;
};
