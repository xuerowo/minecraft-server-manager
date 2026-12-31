import type { NetworkStatus } from '@shared/types';

export type Reach = 'public' | 'tunnel' | 'vpn' | 'lan';

export interface BestAddress {
  text: string;
  reach: Reach;
}

export const bestAddress = (status: NetworkStatus | undefined): BestAddress | undefined => {
  if (!status) return undefined;
  const { tunnel, reachability } = status;
  const ofKind = (kind: 'lan' | 'vpn' | 'public'): BestAddress[] =>
    status.addresses
      .filter(address => address.kind === kind)
      .map(({ host, port }) => ({ text: `${host}:${port}`, reach: kind }));
  return [
    ...(reachability?.verdict === 'reachable' ? ofKind('public') : []),
    ...(tunnel.address && tunnel.running && tunnel.reachable !== false
      ? [{ text: tunnel.address, reach: 'tunnel' as const }]
      : []),
    ...ofKind('vpn'),
    ...ofKind('lan'),
  ][0];
};
