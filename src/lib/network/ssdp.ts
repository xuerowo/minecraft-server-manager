import { createSocket } from 'node:dgram';

export interface SsdpEndpoint {
  address: string;
  port: number;
}

export interface SsdpSearch {
  localAddress: string;
  endpoints: SsdpEndpoint[];
  signal: AbortSignal;
  onLocation: (location: URL) => void;
}

const REPEAT_DELAYS_MS = [0, 400, 1_200];
const SEARCH_TARGETS = [
  'urn:schemas-upnp-org:device:InternetGatewayDevice:1',
  'urn:schemas-upnp-org:device:InternetGatewayDevice:2',
  'urn:schemas-upnp-org:service:WANIPConnection:1',
  'urn:schemas-upnp-org:service:WANPPPConnection:1',
  'upnp:rootdevice',
];

export const SSDP_MULTICAST: SsdpEndpoint = { address: '239.255.255.250', port: 1_900 };

const searchMessage = (target: string): string =>
  [
    'M-SEARCH * HTTP/1.1',
    `HOST: ${SSDP_MULTICAST.address}:${SSDP_MULTICAST.port}`,
    'MAN: "ssdp:discover"',
    'MX: 1',
    `ST: ${target}`,
    '',
    '',
  ].join('\r\n');

export const parseLocation = (message: string, sender: string): URL | null => {
  const value = /^location:[ \t]*(\S+)/im.exec(message)?.[1];
  if (!value || !URL.canParse(value)) return null;
  const location = new URL(value);
  return location.protocol === 'http:' && location.hostname === sender ? location : null;
};

export const searchSsdp = (search: SsdpSearch): Promise<void> =>
  new Promise(resolve => {
    const socket = createSocket('udp4');
    const seen = new Set<string>();
    const timers: NodeJS.Timeout[] = [];
    let finished = false;

    const finish = (): void => {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      socket.close();
      resolve();
    };

    const sendAll = (): void => {
      for (const { address, port } of search.endpoints)
        for (const target of SEARCH_TARGETS)
          socket.send(searchMessage(target), port, address, () => undefined);
    };

    socket.on('message', (message, sender) => {
      const location = parseLocation(message.toString('utf8'), sender.address);
      if (!location || seen.has(location.href)) return;
      seen.add(location.href);
      search.onLocation(location);
    });
    socket.once('error', finish);
    socket.bind(0, search.localAddress, () => {
      socket.setMulticastInterface(search.localAddress);
      timers.push(...REPEAT_DELAYS_MS.map(delay => setTimeout(sendAll, delay)));
    });
    if (search.signal.aborted) finish();
    else search.signal.addEventListener('abort', finish, { once: true });
  });
