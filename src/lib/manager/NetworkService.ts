import { EventEmitter } from 'node:events';
import type { NetworkAddress, NetworkStatus, PortMappingState, Reachability } from '@shared/types';
import * as systemNetwork from '../network';
import { MAPPING_DESCRIPTION } from '../network/gateway';
import { parseJoinAddress } from '../network/join-address';
import { NetworkMemory } from '../network/memory';
import { readProperties } from '../propertiesFile';
import type { ManagedServer } from './ManagedServer';
import type { ServerManager } from './ServerManager';

export type NetworkTools = Pick<
  typeof systemNetwork,
  | 'checkReachability'
  | 'closeAllPorts'
  | 'closePort'
  | 'detectTunnel'
  | 'isBlockedByFirewall'
  | 'listAddresses'
  | 'onMappingChange'
  | 'openPort'
  | 'queryJoinAddress'
  | 'recordOf'
>;

interface Connection {
  readonly port: number;
  mapping: PortMappingState;
  reachability?: { result: Reachability; route: string } | undefined;
  changedAt: number;
  firewallBlocked: boolean;
}

const FIREWALL_RECHECK_MS = 10_000;
const LOCAL_ONLY = /^(127\.|localhost$|::1$)/;

const routeOf = (addresses: NetworkAddress[]): string =>
  addresses
    .filter(({ kind }) => kind !== 'vpn')
    .map(({ host }) => host)
    .sort()
    .join();

export class NetworkService extends EventEmitter<{ changed: [string] }> {
  private readonly connections = new Map<string, Connection>();
  private readonly memories = new Map<string, Promise<NetworkMemory>>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly active = new Set<string>();

  constructor(
    private readonly manager: ServerManager,
    private readonly tools: NetworkTools = systemNetwork,
  ) {
    super();
    manager.on('changed', ({ id, state }) => {
      if (state !== 'stopped') this.active.add(id);
      if (state === 'running' && !this.connections.has(id)) this.connect(manager.get(id));
      if (state === 'stopped' && this.active.delete(id)) this.disconnect(manager.get(id));
    });
    manager.on('removed', id => this.memories.delete(id));
    tools.onMappingChange((port, mapping) => {
      for (const [id, connection] of this.connections)
        if (connection.port === port) this.changeMapping(id, connection, mapping);
    });
  }

  async releaseLeftovers(): Promise<void> {
    const stopped = this.manager.all().filter(server => server.state === 'stopped');
    await Promise.all(stopped.map(server => this.releaseQuietly(server)));
  }

  private enqueue<T>(id: string, task: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(id) ?? Promise.resolve()).then(task, task);
    this.queues.set(id, run);
    return run;
  }

  private memoryOf(server: ManagedServer): Promise<NetworkMemory> {
    const known = this.memories.get(server.id);
    if (known) return known;
    const memory = NetworkMemory.load(server.directory, this.manager.dependencies.machine);
    this.memories.set(server.id, memory);
    memory.catch(() => this.memories.delete(server.id));
    return memory;
  }

  private update(id: string, connection: Connection, change: Partial<Connection>): void {
    Object.assign(connection, change);
    if (this.connections.get(id) === connection) this.emit('changed', id);
  }

  private changeMapping(id: string, connection: Connection, mapping: PortMappingState): void {
    if (connection.mapping === mapping) return;
    this.update(id, connection, { mapping, changedAt: Date.now(), reachability: undefined });
  }

  private connect(server: ManagedServer): void {
    const connection: Connection = {
      port: server.facts.port,
      mapping: 'off',
      changedAt: Date.now(),
      firewallBlocked: false,
    };
    this.connections.set(server.id, connection);
    void this.watchFirewall(server, connection);
    if (server.meta.options.openPort)
      void this.enqueue(server.id, () => this.open(server, connection)).catch(() =>
        this.changeMapping(server.id, connection, 'refused'),
      );
    else void this.releaseQuietly(server);
  }

  private disconnect(server: ManagedServer): void {
    this.connections.delete(server.id);
    this.emit('changed', server.id);
    void this.releaseQuietly(server);
  }

  private async releaseQuietly(server: ManagedServer): Promise<void> {
    await this.enqueue(server.id, () => this.release(server)).catch(() =>
      this.emit('changed', server.id),
    );
  }

  private async watchFirewall(server: ManagedServer, connection: Connection): Promise<void> {
    const properties = await readProperties(server.directory);
    if (LOCAL_ONLY.test(properties.get('server-ip') ?? '')) return;
    while (this.connections.get(server.id) === connection) {
      const firewallBlocked = await this.tools
        .isBlockedByFirewall(connection.port)
        .catch(() => false);
      if (connection.firewallBlocked !== firewallBlocked)
        this.update(server.id, connection, { firewallBlocked, reachability: undefined });
      if (!firewallBlocked) return;
      await new Promise(resolve => setTimeout(resolve, FIREWALL_RECHECK_MS).unref());
    }
  }

  private async open(server: ManagedServer, connection: Connection): Promise<void> {
    const { id } = server;
    if (this.connections.get(id) !== connection) return;
    const { port } = connection;
    this.changeMapping(id, connection, 'opening');
    await this.release(server).catch(() => undefined);
    const memory = await this.memoryOf(server);
    await memory.remember({ port, description: MAPPING_DESCRIPTION });
    const mapping = await this.tools.openPort(port).catch((): PortMappingState => 'refused');
    const record = this.tools.recordOf(port);
    await (record ? memory.remember(record) : memory.forget(port));
    this.changeMapping(id, connection, mapping);
  }

  private async release(server: ManagedServer): Promise<void> {
    const memory = await this.memoryOf(server);
    const failures: unknown[] = [];
    for (const record of [...memory.mappings]) {
      const usedByOther = [...this.connections].some(
        ([id, { port, mapping }]) => id !== server.id && port === record.port && mapping !== 'off',
      );
      try {
        if (!usedByOther) await this.tools.closePort(record.port, record);
        await memory.forget(record.port);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
  }

  private async close(server: ManagedServer): Promise<void> {
    await this.release(server);
    const connection = this.connections.get(server.id);
    if (!connection) return;
    const { port, mapping } = connection;
    const remaining = mapping === 'open' ? await this.tools.closePort(port) : 'off';
    this.changeMapping(server.id, connection, remaining);
  }

  async status(id: string): Promise<NetworkStatus> {
    const server = this.manager.get(id);
    const port = this.connections.get(id)?.port ?? server.facts.port;
    const [addresses, tunnel, memory] = await Promise.all([
      this.tools.listAddresses(port),
      this.tools.detectTunnel(),
      this.memoryOf(server),
    ]);
    const connection = this.connections.get(id);
    const checked = connection?.reachability;
    const reachability = checked?.route === routeOf(addresses) ? checked.result : undefined;
    const { tunnelAddress } = server.meta.data;
    const tunnelReachable = tunnelAddress ? memory.tunnelReachable(tunnelAddress, port) : undefined;
    const leftover = connection ? undefined : memory.mappings[0];
    return {
      addresses: reachability?.publicAddress
        ? [...addresses, { kind: 'public', label: '', host: reachability.publicAddress, port }]
        : addresses,
      autoOpen: server.meta.options.openPort === true,
      mapping: connection?.mapping ?? 'off',
      firewallBlocked: connection?.firewallBlocked ?? false,
      whitelistEnabled: server.facts.whitelist,
      onlineMode: server.facts.onlineMode,
      allowCheck: server.meta.options.allowReachabilityCheck,
      tunnel: {
        ...tunnel,
        ...(tunnelAddress ? { address: tunnelAddress } : {}),
        ...(tunnelReachable === undefined ? {} : { reachable: tunnelReachable }),
      },
      ...(reachability ? { reachability } : {}),
      ...(leftover ? { leftoverPort: leftover.port } : {}),
    };
  }

  async check(id: string): Promise<NetworkStatus> {
    const server = this.manager.get(id);
    await this.manager.setOptions(id, { allowReachabilityCheck: true });
    await this.queues.get(id)?.catch(() => undefined);
    const connection = this.connections.get(id);
    const { tunnelAddress } = server.meta.data;
    const { port, mapping, changedAt } = connection ?? {
      port: server.facts.port,
      mapping: 'off' as const,
      changedAt: undefined,
    };
    const route = routeOf(await this.tools.listAddresses(port));
    const [result] = await Promise.all([
      this.tools.checkReachability({
        port,
        running: server.state === 'running',
        mapping,
        ...(changedAt === undefined ? {} : { changedAt }),
      }),
      tunnelAddress && connection ? this.testTunnel(server, tunnelAddress) : undefined,
    ]);
    if (!connection) return { ...(await this.status(id)), reachability: result };
    if (connection.changedAt === changedAt)
      this.update(id, connection, { reachability: { result, route } });
    return this.status(id);
  }

  async setPort(id: string, open: boolean): Promise<NetworkStatus> {
    const server = this.manager.get(id);
    await this.manager.setOptions(id, { openPort: open });
    try {
      await this.enqueue(id, async () => {
        const connection = this.connections.get(id);
        if (!open) await this.close(server);
        else if (connection) await this.open(server, connection);
      });
    } finally {
      this.emit('changed', id);
    }
    return this.status(id);
  }

  private async testTunnel(server: ManagedServer, address: string): Promise<boolean> {
    const port = this.connections.get(server.id)?.port ?? server.facts.port;
    const reachable = (await this.tools.queryJoinAddress(parseJoinAddress(address))) !== null;
    if (server.meta.data.tunnelAddress === address)
      await (await this.memoryOf(server)).rememberTunnel({ address, port, reachable });
    return reachable;
  }

  async setTunnel(id: string, text: string): Promise<{ reachable: boolean }> {
    const server = this.manager.get(id);
    const parsed = text.trim() ? parseJoinAddress(text) : undefined;
    const address = parsed && (parsed.port ? `${parsed.host}:${parsed.port}` : parsed.host);
    await server.meta.update({ tunnelAddress: address });
    try {
      if (address) return { reachable: await this.testTunnel(server, address) };
      await (await this.memoryOf(server)).rememberTunnel(undefined);
      return { reachable: false };
    } finally {
      this.emit('changed', id);
    }
  }

  async dispose(): Promise<void> {
    await Promise.allSettled(this.queues.values());
    await this.releaseLeftovers();
    await this.tools.closeAllPorts();
  }
}
