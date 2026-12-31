import { expect, test } from 'vitest';
import type { NetworkStatus } from '@shared/types';
import { bestAddress } from '../../../src/renderer/features/connect/address';

const status = (
  reachable: boolean | undefined,
  verdict?: 'reachable' | 'cgnat',
  running = true,
): NetworkStatus => ({
  addresses: [
    { kind: 'lan', label: 'Wi-Fi', host: '192.168.0.2', port: 25565 },
    ...(verdict ? [{ kind: 'public' as const, label: '', host: '8.8.4.4', port: 25565 }] : []),
  ],
  autoOpen: false,
  mapping: 'off',
  firewallBlocked: false,
  whitelistEnabled: true,
  onlineMode: true,
  allowCheck: true,
  tunnel: {
    installed: true,
    running,
    address: 'a.joinmc.link',
    ...(reachable === undefined ? {} : { reachable }),
  },
  ...(verdict ? { reachability: { verdict, checkedAt: 0, publicAddress: '8.8.4.4' } } : {}),
});

test.each([
  ['外網直連優先於測試成功的隧道', status(true, 'reachable'), '8.8.4.4:25565'],
  ['外網不通時用測試成功的隧道', status(true, 'cgnat'), 'a.joinmc.link'],
  ['隧道程式沒在執行時不用隧道', status(true, 'cgnat', false), '192.168.0.2:25565'],
  ['已驗證的外網直連優先於測試失敗的隧道', status(false, 'reachable'), '8.8.4.4:25565'],
  ['已驗證的外網直連優先於沒測過的隧道', status(undefined, 'reachable'), '8.8.4.4:25565'],
  ['沒測過的隧道', status(undefined, 'cgnat'), 'a.joinmc.link'],
  ['隧道測試失敗、外網也不通時用區網', status(false, 'cgnat'), '192.168.0.2:25565'],
])('%s', (_name, input, expected) => {
  expect(bestAddress(input)?.text).toBe(expected);
});
