import { createSocket } from 'node:dgram';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { NetworkAddress } from '@shared/types';
import { isHamachi, isLinkLocal, isPrivate, isPublic, isRadmin } from './ranges';
import { runSystemTool } from './system-tool';

export interface NetworkInterface {
  name: string;
  address: string;
  mac: string;
}

export interface DefaultRoute {
  gateway: string;
  localAddress: string;
  metric: number;
}

export interface ClassifiedInterface extends NetworkInterface {
  kind: NetworkAddress['kind'];
  label: string;
  route?: DefaultRoute;
}

const VIRTUAL_NAME = /vethernet|wsl|hyper-v|docker|virtualbox|vmware|vmnet|loopback|npcap/i;
const VIRTUAL_MAC = /^(00:15:5d|0a:00:27|08:00:27|00:50:56|00:0c:29)/i;
const FRIEND_VPNS: [pattern: RegExp, label: string][] = [
  [/radmin/i, 'Radmin VPN'],
  [/hamachi/i, 'Hamachi'],
  [/tailscale/i, 'Tailscale'],
  [/zerotier/i, 'ZeroTier'],
  [/netbird|^wt0$/i, 'NetBird'],
  [/easytier/i, 'EasyTier'],
];
const PRIVACY_VPN = /vpn|wireguard|openvpn|\bwarp\b|proton|mullvad|nordlynx|\b(tun|tap)\d*\b/i;
const PROBE_ADDRESS = '1.1.1.1';

export const parseDefaultRoutes = (output: string): DefaultRoute[] =>
  output
    .split(/\r?\n/)
    .map(line => line.trim().split(/\s+/))
    .filter(
      ([destination, mask, gateway, localAddress]) =>
        destination === '0.0.0.0' &&
        mask === '0.0.0.0' &&
        isIPv4(gateway ?? '') &&
        isIPv4(localAddress ?? ''),
    )
    .map(([, , gateway = '', localAddress = '', metric]) => ({
      gateway,
      localAddress,
      metric: Number(metric),
    }))
    .sort((a, b) => a.metric - b.metric);

export const readDefaultRoutes = async (): Promise<DefaultRoute[]> =>
  parseDefaultRoutes(await runSystemTool('route.exe', ['print', '-4', '0.0.0.0']));

const friendVpnLabel = ({ name, address }: NetworkInterface): string | undefined =>
  FRIEND_VPNS.find(([pattern]) => pattern.test(name))?.[1] ??
  (isRadmin(address) ? 'Radmin VPN' : isHamachi(address) ? 'Hamachi' : undefined);

const classify = (
  entry: NetworkInterface,
  route: DefaultRoute | undefined,
): ClassifiedInterface | null => {
  const base = { ...entry, ...(route ? { route } : {}) };
  const vpn = friendVpnLabel(entry);
  if (vpn) return isLinkLocal(entry.address) ? null : { ...base, kind: 'vpn', label: vpn };
  if (!route && (VIRTUAL_NAME.test(entry.name) || VIRTUAL_MAC.test(entry.mac))) return null;
  if (PRIVACY_VPN.test(entry.name)) return null;
  if (isPrivate(entry.address)) return { ...base, kind: 'lan', label: entry.name };
  if (isPublic(entry.address)) return { ...base, kind: 'public', label: entry.name };
  return null;
};

const KIND_ORDER = { lan: 0, vpn: 1, public: 2 };

export const classifyInterfaces = (
  interfaces: NetworkInterface[],
  routes: DefaultRoute[],
): ClassifiedInterface[] =>
  interfaces
    .flatMap(
      entry =>
        classify(
          entry,
          routes.find(route => route.localAddress === entry.address),
        ) ?? [],
    )
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        (a.route?.metric ?? Number.MAX_SAFE_INTEGER) - (b.route?.metric ?? Number.MAX_SAFE_INTEGER),
    );

const systemInterfaces = (): NetworkInterface[] =>
  Object.entries(networkInterfaces()).flatMap(([name, entries = []]) =>
    entries
      .filter(entry => entry.family === 'IPv4' && !entry.internal)
      .map(({ address, mac }) => ({ name, address, mac })),
  );

export const readInterfaces = async (): Promise<ClassifiedInterface[]> =>
  classifyInterfaces(systemInterfaces(), await readDefaultRoutes());

export const listAddresses = async (port: number): Promise<NetworkAddress[]> =>
  (await readInterfaces()).map(({ kind, label, address }) => ({
    kind,
    label,
    host: address,
    port,
  }));

export const readOutboundAddress = (): Promise<string | null> =>
  new Promise(resolve => {
    const socket = createSocket('udp4');
    socket.once('error', () => {
      socket.close();
      resolve(null);
    });
    socket.connect(53, PROBE_ADDRESS, () => {
      const { address } = socket.address();
      socket.close();
      resolve(address);
    });
  });
