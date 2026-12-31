import { expect, test, vi } from 'vitest';
import type { PortMappingState } from '@shared/types';
import {
  checkReachability,
  type Outbound,
  type ReachabilityProbes,
} from '@lib/network/reachability';
import type { ServerStatus } from '@lib/network/status';

const PUBLIC = '8.8.4.4';
const status: ServerStatus = {
  online: 0,
  max: 20,
  sample: [],
  version: '1.21.8',
  protocol: 772,
  motd: 'hi',
  latency: 1,
};
const wifi: Outbound = {
  kind: 'lan',
  label: 'Wi-Fi',
  name: 'Wi-Fi',
  address: '192.168.0.20',
  mac: '',
};

const check = async (
  changes: Partial<ReachabilityProbes> = {},
  { running = true, mapping = 'open' }: { running?: boolean; mapping?: PortMappingState } = {},
) => {
  const probes: ReachabilityProbes = {
    readOutbound: () => Promise.resolve(wifi),
    readStatus: () => Promise.resolve(status),
    isListening: () => Promise.resolve(true),
    readPublicAddress: () => Promise.resolve(PUBLIC),
    checkFromOutside: () => Promise.resolve('offline'),
    readRouterAddress: () => Promise.resolve(PUBLIC),
    readFirewall: () => Promise.resolve('allowed'),
    ...changes,
  };
  return (await checkReachability({ port: 25_565, running, mapping }, probes)).verdict;
};
const router = (address: string | null) => ({ readRouterAddress: () => Promise.resolve(address) });

test('連得到', async () => {
  expect(await check({ checkFromOutside: () => Promise.resolve('online') })).toBe('reachable');
});

test('沒在執行時不對外送出任何資料', async () => {
  const readPublicAddress = vi.fn(() => Promise.resolve(PUBLIC));
  expect(await check({ readPublicAddress }, { running: false })).toBe('not-running');
  const silent = {
    readPublicAddress,
    readStatus: () => Promise.resolve(null),
    isListening: () => Promise.resolve(false),
  };
  expect(await check(silent)).toBe('not-running');
  expect(readPublicAddress).not.toHaveBeenCalled();
});

test('測不了時不亂下結論', async () => {
  expect(await check({ readStatus: () => Promise.resolve(null) })).toBe('check-unavailable');
  expect(await check({ readOutbound: () => Promise.resolve(null) })).toBe('check-unavailable');
  expect(await check({ readOutbound: () => Promise.resolve('tunnelled') })).toBe(
    'check-unavailable',
  );
  expect(await check({ readPublicAddress: () => Promise.resolve(null) })).toBe('check-unavailable');
  expect(await check({ checkFromOutside: () => Promise.resolve('unavailable') })).toBe(
    'check-unavailable',
  );
});

test.each(['100.64.3.4', '8.8.8.8'])('路由器外部位址是 %s 時判斷為業者共用位址', async address => {
  expect(await check(router(address))).toBe('cgnat');
});

test.each(['192.168.1.5', '10.0.0.7', '172.16.4.4'])(
  '路由器外部位址是 %s 時判斷為兩層路由器',
  async address => {
    expect(await check(router(address))).toBe('double-nat');
  },
);

test('防火牆擋下', async () => {
  expect(await check({ readFirewall: () => Promise.resolve('blocked') })).toBe('firewall');
});

test('連接埠沒開與原因不明要分開', async () => {
  expect(await check(router(null), { mapping: 'no-router' })).toBe('port-closed');
  expect(await check({}, { mapping: 'off' })).toBe('port-closed');
  expect(await check({}, { mapping: 'open' })).toBe('unknown');
});

test('電腦直接拿到公開位址時不怪路由器', async () => {
  const readRouterAddress = vi.fn(() => Promise.resolve(null));
  const direct: Outbound = { ...wifi, kind: 'public', address: PUBLIC };
  const probes = { readOutbound: () => Promise.resolve(direct), readRouterAddress };
  expect(await check(probes, { mapping: 'no-router' })).toBe('unknown');
  expect(readRouterAddress).not.toHaveBeenCalled();
});
