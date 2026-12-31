import { BlockList, isIPv4 } from 'node:net';

const listOf = (...subnets: [network: string, prefix: number][]): BlockList => {
  const list = new BlockList();
  for (const [network, prefix] of subnets) list.addSubnet(network, prefix);
  return list;
};

const PRIVATE = listOf(['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]);
const SHARED = listOf(['100.64.0.0', 10]);
const RADMIN = listOf(['26.0.0.0', 8]);
const HAMACHI = listOf(['25.0.0.0', 8]);
const LINK_LOCAL = listOf(['169.254.0.0', 16]);
const RESERVED = listOf(
  ['0.0.0.0', 8],
  ['127.0.0.0', 8],
  ['192.0.0.0', 24],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
);

export const isPrivate = (address: string): boolean => PRIVATE.check(address);
export const isShared = (address: string): boolean => SHARED.check(address);
export const isRadmin = (address: string): boolean => RADMIN.check(address);
export const isHamachi = (address: string): boolean => HAMACHI.check(address);

export const isLinkLocal = (address: string): boolean => LINK_LOCAL.check(address);

export const isPublic = (address: string): boolean =>
  isIPv4(address) && ![PRIVATE, SHARED, LINK_LOCAL, RESERVED].some(list => list.check(address));
