import { EventEmitter } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { exists } from '@lib/files';
import { NetworkService, type NetworkTools } from '@lib/manager/NetworkService';
import type { ServerManager } from '@lib/manager/ServerManager';
import { discoverGateway } from '@lib/network/discovery';
import { createPortMapper } from '@lib/network/port-mapper';
import type { ServerState } from '@shared/types';
import { temporaryDirectory, writeTree } from '../../helpers/temp';
import { FakeRouter, type FakeRouterBehaviour } from './fake-router';

const PORT = 25_565;
const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const startRouter = async (behaviour: FakeRouterBehaviour = {}): Promise<FakeRouter> => {
  const router = await FakeRouter.start(behaviour);
  cleanups.push(() => router.stop());
  return router;
};

const createServer = (directory: string, id = 'test') => {
  const meta = {
    data: { tunnelAddress: undefined as string | undefined },
    options: { openPort: null as boolean | null, allowReachabilityCheck: false },
    update: (change: object) => Promise.resolve(void Object.assign(meta.data, change)),
  };
  return {
    id,
    directory,
    state: 'stopped' as ServerState,
    facts: { port: PORT, whitelist: true, onlineMode: true },
    meta,
  };
};

type FakeServer = ReturnType<typeof createServer>;

const open = (router: FakeRouter, servers: FakeServer[], changes: Partial<NetworkTools> = {}) => {
  const manager = Object.assign(new EventEmitter(), {
    dependencies: { machine: 'this-computer' },
    all: () => servers,
    get: (id: string) => servers.find(server => server.id === id),
    setOptions: (id: string, change: object) =>
      Promise.resolve(Object.assign(manager.get(id)!.meta.options, change)),
  });
  const mapper = createPortMapper({ discover: () => discoverGateway(router.discovery) });
  const tools = {
    ...mapper,
    listAddresses: (port: number) =>
      Promise.resolve([{ kind: 'lan' as const, label: '', host: '192.168.0.2', port }]),
    detectTunnel: () => Promise.resolve({ installed: true, running: true }),
    isBlockedByFirewall: () => Promise.resolve(false),
    queryJoinAddress: () => Promise.resolve(null),
    checkReachability: () =>
      Promise.resolve({ verdict: 'reachable' as const, checkedAt: 1, publicAddress: '8.8.4.4' }),
    ...changes,
  };
  const network = new NetworkService(manager as unknown as ServerManager, tools);
  const turn = (server: FakeServer, state: ServerState): void => {
    server.state = state;
    manager.emit('changed', { id: server.id, state });
  };
  return { network, turn, mapper };
};

const remembered = (server: FakeServer) =>
  exists(join(server.directory, '.worldstead', 'network.json'));

test('開關反映保存的設定，停止時也能改', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  const { network, turn } = open(router, [server]);
  expect(await network.setPort('test', true)).toMatchObject({ autoOpen: true, mapping: 'off' });
  turn(server, 'running');
  await vi.waitFor(() => expect(router.mappings.has(PORT)).toBe(true));
  turn(server, 'stopped');
  await vi.waitFor(() => expect(router.mappings.size).toBe(0));
  await vi.waitFor(async () => expect(await remembered(server)).toBe(false));
  expect(await network.setPort('test', false)).toMatchObject({ autoOpen: false, mapping: 'off' });
  turn(server, 'running');
  await network.dispose();
  expect(router.mappings.size).toBe(0);
});

test('找不到路由器時，開關仍顯示已開啟的設定', async () => {
  const router = await startRouter({ answersSearch: false });
  const server = createServer(await temporaryDirectory());
  const { network, turn } = open(router, [server]);
  turn(server, 'running');
  expect(await network.setPort('test', true)).toMatchObject({
    autoOpen: true,
    mapping: 'no-router',
  });
  expect(await remembered(server)).toBe(false);
});

test('還在開埠就停止並結束程式，最後仍會收回', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  server.meta.options.openPort = true;
  const { network, turn } = open(router, [server]);
  turn(server, 'running');
  await vi.waitFor(() => expect(router.actions).toContain('/ctl AddPortMapping'));
  turn(server, 'stopped');
  await network.dispose();
  expect(router.mappings.size).toBe(0);
  expect(await remembered(server)).toBe(false);
});

test('收不回時留下紀錄並說出來，下次啟動再收回', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  server.meta.options.openPort = true;
  const first = open(router, [server]);
  first.turn(server, 'running');
  await vi.waitFor(() => expect(router.mappings.has(PORT)).toBe(true));
  await vi.waitFor(async () =>
    expect(await first.network.status('test')).toMatchObject({ mapping: 'open' }),
  );
  router.behaviour.removeFault = 606;
  first.turn(server, 'stopped');
  await vi.waitFor(() => expect(router.actions).toContain('/ctl DeletePortMapping'));
  await expect(first.network.dispose()).rejects.toMatchObject({ code: 'port-not-closed' });
  expect(await first.network.status('test')).toMatchObject({ leftoverPort: PORT });

  delete router.behaviour.removeFault;
  const second = open(router, [server]);
  await second.network.releaseLeftovers();
  expect(router.mappings.size).toBe(0);
  expect((await second.network.status('test')).leftoverPort).toBeUndefined();
});

test('程式當掉後，等孤兒伺服器停止才收回；不保存描述的路由器也收得回', async () => {
  const router = await startRouter({ dropsDescription: true, permanentLeasesOnly: true });
  const server = createServer(await temporaryDirectory());
  server.meta.options.openPort = true;
  const crashed = open(router, [server]);
  crashed.turn(server, 'running');
  await vi.waitFor(async () =>
    expect(await crashed.network.status('test')).toMatchObject({ mapping: 'open' }),
  );

  const { network, turn } = open(router, [server]);
  turn(server, 'stopping');
  await network.releaseLeftovers();
  expect(router.mappings.has(PORT)).toBe(true);
  turn(server, 'stopped');
  await vi.waitFor(() => expect(router.mappings.size).toBe(0));
});

test('另一台伺服器正在用同一個連接埠時，不替它關掉', async () => {
  const router = await startRouter();
  const old = createServer(await temporaryDirectory(), 'old');
  const other = createServer(await temporaryDirectory(), 'other');
  old.meta.options.openPort = other.meta.options.openPort = true;
  const crashed = open(router, [old]);
  crashed.turn(old, 'running');
  await vi.waitFor(async () =>
    expect(await crashed.network.status('old')).toMatchObject({ mapping: 'open' }),
  );
  old.state = 'stopped';
  const { network, turn } = open(router, [old, other]);
  turn(other, 'running');
  await network.releaseLeftovers();
  await vi.waitFor(async () =>
    expect(await network.status('other')).toMatchObject({ mapping: 'open' }),
  );
  expect(router.mappings.has(PORT)).toBe(true);
  expect(await remembered(old)).toBe(false);
});

test('開關連接埠或路由狀態改變後，先前的檢查結論失效', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  const hosts = ['192.168.0.2'];
  const { network, turn } = open(router, [server], {
    listAddresses: port =>
      Promise.resolve(hosts.map(host => ({ kind: 'lan' as const, label: '', host, port }))),
  });
  turn(server, 'running');
  await network.setPort('test', true);
  const checked = await network.check('test');
  expect(checked.reachability?.verdict).toBe('reachable');
  expect(checked.addresses.map(address => address.kind)).toContain('public');
  const closed = await network.setPort('test', false);
  expect(closed.reachability).toBeUndefined();
  expect(closed.addresses.map(address => address.kind)).toEqual(['lan']);

  expect((await network.check('test')).reachability).toBeDefined();
  hosts[0] = '10.0.0.5';
  expect((await network.status('test')).reachability).toBeUndefined();

  await network.check('test');
  turn(server, 'stopped');
  server.facts.port = PORT + 1;
  turn(server, 'running');
  expect((await network.status('test')).reachability).toBeUndefined();
});

test('檢查途中條件改變時，不保存舊條件下的結論', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  let finish = (): void => undefined;
  const { network, turn } = open(router, [server], {
    checkReachability: () =>
      new Promise(resolve => {
        finish = () => resolve({ verdict: 'reachable', checkedAt: 1 });
      }),
  });
  turn(server, 'running');
  const pending = network.check('test');
  await delay(50);
  await network.setPort('test', true);
  finish();
  expect((await pending).reachability).toBeUndefined();
});

test('隧道位址記住測試結果，清空時通知介面', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  let answers = false;
  const { network } = open(router, [server], {
    queryJoinAddress: () => Promise.resolve(answers ? ({} as never) : null),
  });
  const changes: string[] = [];
  network.on('changed', id => changes.push(id));
  expect(await network.setTunnel('test', 'a.joinmc.link')).toEqual({ reachable: false });
  const reopened = open(router, [server]).network;
  expect((await reopened.status('test')).tunnel.reachable).toBe(false);
  answers = true;
  expect(await network.setTunnel('test', 'a.joinmc.link')).toEqual({ reachable: true });
  expect((await network.status('test')).tunnel.reachable).toBe(true);
  server.facts.port = PORT + 1;
  expect((await network.status('test')).tunnel.reachable).toBeUndefined();
  changes.length = 0;
  await network.setTunnel('test', ' ');
  expect(changes).toEqual(['test']);
  expect((await network.status('test')).tunnel.address).toBeUndefined();
});

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('2.0.0 沒有記下電腦的開埠紀錄，更新後仍會收回', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  server.meta.options.openPort = true;
  const crashed = open(router, [server]);
  crashed.turn(server, 'running');
  await vi.waitFor(async () =>
    expect(await crashed.network.status('test')).toMatchObject({ mapping: 'open' }),
  );
  const path = join(server.directory, '.worldstead/network.json');
  const { mappings } = JSON.parse(await readFile(path, 'utf8')) as { mappings: unknown };
  await writeFile(path, JSON.stringify({ mappings }));

  server.state = 'stopped';
  const { network } = open(router, [server]);
  expect((await network.status('test')).leftoverPort).toBe(PORT);
  await network.releaseLeftovers();
  expect(router.mappings.size).toBe(0);
  expect((await network.status('test')).leftoverPort).toBeUndefined();
});

test('從別台電腦搬來的開埠紀錄不採用，不會收回別人的轉發', async () => {
  const router = await startRouter();
  const server = createServer(await temporaryDirectory());
  await writeTree(server.directory, {
    '.worldstead/network.json': JSON.stringify({
      machine: 'another-computer',
      mappings: [{ port: PORT, description: null }],
    }),
  });
  const { network } = open(router, [server]);
  await network.releaseLeftovers();
  expect(router.actions.filter(action => /DeletePortMapping/.test(action))).toEqual([]);
  expect((await network.status('test')).leftoverPort).toBeUndefined();
});
