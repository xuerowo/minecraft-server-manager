import { GatewayUnreachable, type Gateway, type RouterRoute } from './gateway';
import { readInterfaces } from './interfaces';
import { openNatPmpGateway } from './nat-pmp';
import { searchSsdp, SSDP_MULTICAST, type SsdpEndpoint } from './ssdp';
import { openUpnpGateway } from './upnp';

const SEARCH_WINDOW_MS = 3_500;

export interface DiscoveryOptions {
  routes?: RouterRoute[];
  ssdpEndpoints?: SsdpEndpoint[];
  natPmpPort?: number;
  windowMs?: number;
}

const readRouterRoutes = async (): Promise<RouterRoute[]> => {
  const lan = (await readInterfaces()).filter(({ kind }) => kind === 'lan');
  const routed = lan.filter(({ route }) => route);
  return (routed.length > 0 ? routed : lan).map(({ address, route }) => ({
    localAddress: address,
    ...(route ? { gateway: route.gateway } : {}),
  }));
};

const findUpnpGateway = async (
  route: RouterRoute,
  options: DiscoveryOptions,
): Promise<Gateway | null> => {
  const stop = new AbortController();
  const opened: Promise<void>[] = [];
  let found: Gateway | null = null;

  const open = async (location: URL): Promise<void> => {
    try {
      const gateway = await openUpnpGateway(location, route.localAddress);
      if (!gateway || found) return;
      found = gateway;
      stop.abort();
    } catch (error) {
      if (!(error instanceof GatewayUnreachable)) throw error;
    }
  };

  const gatewayEndpoint = route.gateway ? [{ address: route.gateway, port: 1_900 }] : [];
  await searchSsdp({
    localAddress: route.localAddress,
    endpoints: options.ssdpEndpoints ?? [SSDP_MULTICAST, ...gatewayEndpoint],
    signal: AbortSignal.any([
      stop.signal,
      AbortSignal.timeout(options.windowMs ?? SEARCH_WINDOW_MS),
    ]),
    onLocation: location => opened.push(open(location)),
  });
  if (!found) await Promise.all(opened);
  return found;
};

const findOnRoute = async (
  route: RouterRoute,
  options: DiscoveryOptions,
): Promise<Gateway | null> => {
  const { localAddress, gateway } = route;
  const [upnp, natPmp] = await Promise.all([
    findUpnpGateway(route, options),
    gateway
      ? openNatPmpGateway({
          gateway,
          localAddress,
          ...(options.natPmpPort ? { port: options.natPmpPort } : {}),
        })
      : null,
  ]);
  return upnp ?? natPmp;
};

export const discoverGateway = async (options: DiscoveryOptions = {}): Promise<Gateway | null> => {
  const routes = options.routes ?? (await readRouterRoutes());
  const gateways = await Promise.all(routes.map(route => findOnRoute(route, options)));
  return gateways.find(gateway => gateway !== null) ?? null;
};
