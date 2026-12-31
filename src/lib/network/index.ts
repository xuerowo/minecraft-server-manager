import type { Reachability } from '@shared/types';
import { createPortMapper } from './port-mapper';
export type { MappingRecord } from './port-mapper';
import {
  checkReachability as evaluateReachability,
  createReachabilityProbes,
  type ReachabilityRequest,
} from './reachability';

export { listAddresses } from './interfaces';
export { parseJoinAddress, queryJoinAddress, type JoinAddress } from './join-address';
export { queryStatus, type ServerStatus } from './status';
export {
  detectTunnel,
  PLAYIT_DOWNLOAD_URL,
  PLAYIT_TUNNELS_URL,
  type TunnelPresence,
} from './tunnel';

export const {
  openPort,
  closePort,
  closeAllPorts,
  recordOf,
  readMapping,
  getExternalAddress,
  onMappingChange,
} = createPortMapper();

const probes = createReachabilityProbes(getExternalAddress);

export const isBlockedByFirewall = async (port: number): Promise<boolean> => {
  const outbound = await probes.readOutbound();
  const name = outbound !== null && outbound !== 'tunnelled' ? outbound.name : '';
  return (await probes.readFirewall(port, name)) === 'blocked';
};

export const checkReachability = (request: ReachabilityRequest): Promise<Reachability> =>
  evaluateReachability(request, probes);
