import type { NetworkStatus } from '@shared/types';

export const bestAddress = (status: NetworkStatus | undefined): string | undefined => {
  if (!status) return undefined;
  const { tunnel, reachability } = status;
  const ofKind = (kind: 'lan' | 'vpn' | 'public'): string[] =>
    status.addresses
      .filter(address => address.kind === kind)
      .map(({ host, port }) => `${host}:${port}`);
  const usableTunnel = tunnel.running && tunnel.reachable !== false ? tunnel.address : undefined;
  return [
    ...(reachability?.verdict === 'reachable' ? ofKind('public') : []),
    ...(usableTunnel ? [usableTunnel] : []),
    ...ofKind('vpn'),
    ...ofKind('lan'),
  ][0];
};
