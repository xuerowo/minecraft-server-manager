import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { describe, expect, test } from 'vitest';
import { checkFromOutside, mcsrvstat, mcstatus } from '@lib/network/external-check';
import { evaluateFirewall, readFirewall } from '@lib/network/firewall';
import { listAddresses, readDefaultRoutes, readOutboundAddress } from '@lib/network/interfaces';
import { queryJoinAddress } from '@lib/network/join-address';
import { readPublicAddress } from '@lib/network/public-address';
import { isPublic } from '@lib/network/ranges';
import { queryStatus } from '@lib/network/status';
import { detectTunnel } from '@lib/network/tunnel';

const DEMO_HOST = 'demo.mcstatus.io';
const DEMO_PORT = 25_565;
const CLOSED_HOST = '1.1.1.1';

describe.concurrent('外部服務', () => {
  test('直接查詢與兩家外部服務看到的是同一台伺服器', async () => {
    const status = await queryStatus(DEMO_HOST, DEMO_PORT);
    expect(status?.latency).toBeGreaterThan(0);
    if (!status) return;
    for (const providers of [
      [mcstatus, mcsrvstat],
      [mcsrvstat, mcstatus],
    ] as const) {
      const [first] = providers;
      const verdict = await checkFromOutside({
        host: DEMO_HOST,
        port: DEMO_PORT,
        expected: status,
        providers: [first, first],
      });
      expect(verdict).toBe('online');
    }
  });

  test('連不到的位址得到連不到的結論', async () => {
    const port = 30_000 + Math.floor(Math.random() * 20_000);
    const verdict = await checkFromOutside({
      host: CLOSED_HOST,
      port,
      expected: { max: 20, version: 'x', motd: 'x' },
    });
    expect(verdict).toBe('offline');
  });

  test('沒寫連接埠的位址也連得到', async () => {
    expect(await queryJoinAddress({ host: DEMO_HOST })).not.toBeNull();
  });

  test.each([
    'https://ipv4.icanhazip.com',
    'https://api.ipify.org',
    'https://checkip.amazonaws.com',
  ])('%s 回傳公開位址', async service => {
    expect(isPublic((await readPublicAddress(undefined, [service])) ?? '')).toBe(true);
  });
});

describe('這台電腦', () => {
  test('對外的網卡列在第一個區網位址', async () => {
    const [outbound, routes, addresses] = await Promise.all([
      readOutboundAddress(),
      readDefaultRoutes(),
      listAddresses(DEMO_PORT),
    ]);
    expect(routes.map(route => route.localAddress)).toContain(outbound);
    expect(addresses.map(({ host }) => host)).toContain(outbound);
    expect(addresses.some(({ label }) => label.startsWith('vEthernet (WSL'))).toBe(false);
  });

  test('不需要系統管理員權限就能讀出防火牆與監聽中的程式', async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const snapshot = await readFirewall(port);
    server.close();
    expect(snapshot.programs).toEqual([process.execPath]);
    expect(snapshot.rules.length).toBeGreaterThan(50);
    expect(snapshot.connections.length).toBeGreaterThan(0);
    expect(evaluateFirewall(snapshot, port)).not.toBe('unknown');
  });

  test('偵測 playit 不會出錯', async () => {
    const { installed, running } = await detectTunnel();
    expect(installed || !running).toBe(true);
  });
});
