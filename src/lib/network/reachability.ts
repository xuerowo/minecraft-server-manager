import type { PortMappingState, Reachability, ReachabilityVerdict } from '@shared/types';
import {
  checkFromOutside,
  type ExternalCheckRequest,
  type ExternalVerdict,
} from './external-check';
import { evaluateFirewall, readFirewall, type FirewallVerdict } from './firewall';
import { readInterfaces, readOutboundAddress, type ClassifiedInterface } from './interfaces';
import { readPublicAddress } from './public-address';
import { isPrivate, isShared } from './ranges';
import { acceptsConnections, queryStatus, type ServerStatus } from './status';

export interface ReachabilityRequest {
  port: number;
  running: boolean;
  mapping: PortMappingState;
  changedAt?: number;
  signal?: AbortSignal;
}

export type Outbound = ClassifiedInterface | 'tunnelled' | null;

export interface ReachabilityProbes {
  readOutbound(): Promise<Outbound>;
  readStatus(hosts: string[], port: number): Promise<ServerStatus | null>;
  isListening(hosts: string[], port: number): Promise<boolean>;
  readPublicAddress(signal?: AbortSignal): Promise<string | null>;
  checkFromOutside(query: ExternalCheckRequest): Promise<ExternalVerdict>;
  readRouterAddress(): Promise<string | null>;
  readFirewall(port: number, interfaceName: string): Promise<FirewallVerdict>;
}

const LOOPBACK = '127.0.0.1';

const readOutbound = async (): Promise<Outbound> => {
  const address = await readOutboundAddress();
  if (!address) return null;
  const match = (await readInterfaces()).find(entry => entry.address === address);
  return match && match.kind !== 'vpn' ? match : 'tunnelled';
};

const readStatus = async (hosts: string[], port: number): Promise<ServerStatus | null> => {
  const answers = await Promise.all(hosts.map(host => queryStatus(host, port)));
  return answers.find(answer => answer !== null) ?? null;
};

const isListening = async (hosts: string[], port: number): Promise<boolean> =>
  (await Promise.all(hosts.map(host => acceptsConnections(host, port)))).includes(true);

export const createReachabilityProbes = (
  readRouterAddress: () => Promise<string | null>,
): ReachabilityProbes => ({
  readOutbound,
  readStatus,
  isListening,
  readPublicAddress,
  checkFromOutside,
  readRouterAddress,
  readFirewall: async (port, interfaceName) =>
    readFirewall(port).then(
      snapshot => evaluateFirewall(snapshot, port, interfaceName),
      () => 'unknown',
    ),
});

const explainBlocked = async (
  { port, mapping }: ReachabilityRequest,
  outbound: ClassifiedInterface,
  publicAddress: string,
  probes: ReachabilityProbes,
): Promise<ReachabilityVerdict> => {
  const direct = outbound.kind === 'public';
  const [routerAddress, firewall] = await Promise.all([
    direct ? publicAddress : probes.readRouterAddress(),
    probes.readFirewall(port, outbound.name),
  ]);
  if (routerAddress && isPrivate(routerAddress)) return 'double-nat';
  if (routerAddress && (isShared(routerAddress) || routerAddress !== publicAddress)) return 'cgnat';
  if (firewall === 'blocked') return 'firewall';
  return direct || mapping === 'open' ? 'unknown' : 'port-closed';
};

export const checkReachability = async (
  query: ReachabilityRequest,
  probes: ReachabilityProbes,
): Promise<Reachability> => {
  const { port, running, signal, changedAt } = query;
  const conclude = (verdict: ReachabilityVerdict, publicAddress?: string): Reachability => ({
    verdict,
    checkedAt: Date.now(),
    ...(publicAddress ? { publicAddress } : {}),
  });
  if (!running) return conclude('not-running');

  const outbound = await probes.readOutbound();
  const online = outbound !== null && outbound !== 'tunnelled';
  const hosts = online ? [LOOPBACK, outbound.address] : [LOOPBACK];
  const status = await probes.readStatus(hosts, port);
  if (!status && !(await probes.isListening(hosts, port))) return conclude('not-running');
  if (!status || !online) return conclude('check-unavailable');

  const publicAddress = await probes.readPublicAddress(signal);
  if (!publicAddress) return conclude('check-unavailable');

  const outside = await probes.checkFromOutside({
    host: publicAddress,
    port,
    expected: status,
    ...(changedAt === undefined ? {} : { changedAt }),
    ...(signal ? { signal } : {}),
  });
  if (outside === 'unavailable') return conclude('check-unavailable', publicAddress);
  if (outside === 'online') return conclude('reachable', publicAddress);
  return conclude(await explainBlocked(query, outbound, publicAddress, probes), publicAddress);
};
