import { expect, test } from 'vitest';
import { classifyInterfaces, parseDefaultRoutes } from '@lib/network/interfaces';

const MAC = 'c0:bf:be:00:00:01';
const entry = (name: string, address: string, mac = MAC) => ({ name, address, mac });
const summary = (...args: Parameters<typeof classifyInterfaces>) =>
  classifyInterfaces(...args).map(({ kind, label, address }) => `${kind} ${label} ${address}`);

test('讀出預設路由並依優先順序排列，忽略其他行', () => {
  const output = `
介面清單
IPv4 路由表
===========================================================================
使用中的路由:
網路目的地                 網路遮罩         閘道                 介面        計量
          0.0.0.0          0.0.0.0      192.168.1.1     192.168.1.50     55
          0.0.0.0          0.0.0.0      192.168.0.1     192.168.0.20     25
          0.0.0.0          0.0.0.0         On-link      26.1.2.3    9257
===========================================================================
持續路由:
  網路位址          網路遮罩         閘道位址             計量
          0.0.0.0          0.0.0.0         26.0.0.1    9256
`;
  expect(parseDefaultRoutes(output)).toEqual([
    { gateway: '192.168.0.1', localAddress: '192.168.0.20', metric: 25 },
    { gateway: '192.168.1.1', localAddress: '192.168.1.50', metric: 55 },
  ]);
});

test('有預設路由的網卡排前面', () => {
  const routes = [{ gateway: '192.168.0.1', localAddress: '192.168.0.20', metric: 25 }];
  expect(summary([entry('乙太網路', '10.0.0.5'), entry('Wi-Fi', '192.168.0.20')], routes)).toEqual([
    'lan Wi-Fi 192.168.0.20',
    'lan 乙太網路 10.0.0.5',
  ]);
});

test('排除虛擬網卡、自動私有位址與私人 VPN', () => {
  expect(
    summary(
      [
        entry('vEthernet (WSL (Hyper-V firewall))', '172.30.192.1'),
        entry('vEthernet (Default Switch)', '172.20.0.1', '00:15:5d:01:02:03'),
        entry('DockerNAT', '10.0.75.1'),
        entry('乙太網路 3', '192.168.56.1', '0a:00:27:00:00:05'),
        entry('VMware Network Adapter VMnet8', '192.168.80.1'),
        entry('乙太網路 4', '169.254.12.8'),
        entry('Tailscale', '169.254.83.107'),
        entry('NordVPN', '10.5.0.2'),
        entry('行動數據', '100.70.1.2'),
        entry('Wi-Fi', '192.168.0.20'),
      ],
      [],
    ),
  ).toEqual(['lan Wi-Fi 192.168.0.20']);
});

test('Hyper-V 外部交換器承載真正網路時要保留', () => {
  const routes = [{ gateway: '192.168.0.1', localAddress: '192.168.0.20', metric: 25 }];
  expect(summary([entry('vEthernet (External)', '192.168.0.20')], routes)).toEqual([
    'lan vEthernet (External) 192.168.0.20',
  ]);
});

test('辨識朋友常用的 VPN', () => {
  expect(
    summary(
      [
        entry('Radmin VPN', '26.10.20.30'),
        entry('乙太網路 5', '25.1.2.3'),
        entry('Tailscale', '100.101.102.103'),
        entry('ZeroTier One [8056c2e21c000001]', '10.147.17.5'),
      ],
      [],
    ),
  ).toEqual([
    'vpn Radmin VPN 26.10.20.30',
    'vpn Hamachi 25.1.2.3',
    'vpn Tailscale 100.101.102.103',
    'vpn ZeroTier 10.147.17.5',
  ]);
});

test('撥接後網卡直接拿到公開位址', () => {
  expect(summary([entry('寬頻連線', '1.34.5.6')], [])).toEqual(['public 寬頻連線 1.34.5.6']);
});
