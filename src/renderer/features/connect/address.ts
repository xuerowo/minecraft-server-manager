import type { NetworkStatus } from '@shared/types';

export const bestAddress = (status: NetworkStatus | undefined): string | undefined => {
  if (!status) return undefined;
  const { tunnel, reachability } = status;
  const ofKind = (kind: 'lan' | 'vpn' | 'public'): string[] =>
    status.addresses
      .filter(address => address.kind === kind)
      .map(({ host, port }) => `${host}:${port}`);
  const tunnelWhen = (reachable: boolean | undefined): string[] =>
    tunnel.address && tunnel.reachable === reachable ? [tunnel.address] : [];
  return [
    ...tunnelWhen(true),
    ...(reachability?.verdict === 'reachable' ? ofKind('public') : []),
    ...tunnelWhen(undefined),
    ...ofKind('vpn'),
    ...ofKind('lan'),
  ][0];
};
