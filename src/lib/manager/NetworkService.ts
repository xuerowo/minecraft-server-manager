import { EventEmitter } from 'node:events';
import type { NetworkStatus, PortMappingState, Reachability } from '@shared/types';
import {
  checkReachability,
  closeAllPorts,
  closePort,
  detectTunnel,
  isBlockedByFirewall,
  listAddresses,
  onMappingChange,
  openPort,
  parseJoinAddress,
  queryJoinAddress,
} from '../network';
import { readProperties } from '../propertiesFile';
import type { ManagedServer } from './ManagedServer';
import type { ServerManager } from './ServerManager';

interface Connection {
  port: number;
  mapping: PortMappingState;
  reachability?: Reachability;
  changedAt: number;
  firewallBlocked: boolean;
}

const FIREWALL_RECHECK_MS = 10_000;
const LOCAL_ONLY = /^(127\.|localhost$|::1$)/;

export class NetworkService extends EventEmitter<{ changed: [string] }> {
  private readonly connections = new Map<string, Connection>();

  constructor(private readonly manager: ServerManager) {
    super();
    manager.on('changed', summary => {
      const server = manager.get(summary.id);
      if (summary.state === 'running' && !this.connections.has(summary.id))
        void this.connect(server);
    });
    manager.on('exit', server => void this.disconnect(server));
    onMappingChange((port, mapping) => {
      for (const [id, connection] of this.connections) {
        if (connection.port === port) this.update(id, { mapping });
      }
    });
  }

  async releaseLeftovers(): Promise<void> {
    const leftover = this.manager
      .all()
      .filter(server => server.state === 'stopped' && server.meta.options.openPort);
    await Promise.allSettled(leftover.map(server => closePort(server.facts.port)));
  }

  private update(id: string, change: Partial<Connection>): void {
    const connection = this.connections.get(id);
    if (!connection) return;
    this.connections.set(id, { ...connection, ...change });
    this.emit('changed', id);
  }

  private async connect(server: ManagedServer): Promise<void> {
    this.connections.set(server.id, {
      port: server.facts.port,
      mapping: 'off',
      changedAt: Date.now(),
      firewallBlocked: false,
    });
    void this.watchFirewall(server);
    if (server.meta.options.openPort) await this.open(server);
  }

  private async watchFirewall(server: ManagedServer): Promise<void> {
    const connection = this.connections.get(server.id);
    const properties = await readProperties(server.directory);
    if (!connection || LOCAL_ONLY.test(properties.get('server-ip') ?? '')) return;
    const { port } = connection;
    while (this.connections.has(server.id)) {
      const firewallBlocked = await isBlockedByFirewall(port).catch(() => false);
      if (this.connections.get(server.id)?.firewallBlocked !== firewallBlocked)
        this.update(server.id, { firewallBlocked });
      if (!firewallBlocked) return;
      await new Promise(resolve => setTimeout(resolve, FIREWALL_RECHECK_MS).unref());
    }
  }

  private async open(server: ManagedServer): Promise<void> {
    const connection = this.connections.get(server.id);
    if (!connection) return;
    this.update(server.id, { mapping: 'opening' });
    const mapping = await openPort(connection.port).catch((): PortMappingState => 'refused');
    this.update(server.id, { mapping, changedAt: Date.now() });
  }

  private async disconnect(server: ManagedServer): Promise<void> {
    const connection = this.connections.get(server.id);
    this.connections.delete(server.id);
    this.emit('changed', server.id);
    if (connection && connection.mapping !== 'off')
      await closePort(connection.port).catch(() => undefined);
  }

  async status(id: string): Promise<NetworkStatus> {
    const server = this.manager.get(id);
    const connection = this.connections.get(id);
    const [addresses, tunnel] = await Promise.all([
      listAddresses(server.facts.port),
      detectTunnel(),
    ]);
    const { reachability } = connection ?? {};
    const publicAddress = reachability?.publicAddress;
    const { tunnelAddress } = server.meta.data;
    return {
      addresses: publicAddress
        ? [
            ...addresses,
            { kind: 'public', label: '', host: publicAddress, port: server.facts.port },
          ]
        : addresses,
      mapping: connection?.mapping ?? 'off',
      firewallBlocked: connection?.firewallBlocked ?? false,
      whitelistEnabled: server.facts.whitelist,
      onlineMode: server.facts.onlineMode,
      allowCheck: server.meta.options.allowReachabilityCheck,
      tunnel: { ...tunnel, ...(tunnelAddress ? { address: tunnelAddress } : {}) },
      ...(reachability ? { reachability } : {}),
    };
  }

  async check(id: string): Promise<NetworkStatus> {
    const server = this.manager.get(id);
    await this.manager.setOptions(id, { allowReachabilityCheck: true });
    const connection = this.connections.get(id);
    const reachability = await checkReachability({
      port: server.facts.port,
      running: server.state === 'running',
      mapping: connection?.mapping ?? 'off',
      ...(connection ? { changedAt: connection.changedAt } : {}),
    });
    this.update(id, { reachability });
    return { ...(await this.status(id)), reachability };
  }

  async setPort(id: string, open: boolean): Promise<NetworkStatus> {
    const server = this.manager.get(id);
    await this.manager.setOptions(id, { openPort: open });
    const connection = this.connections.get(id);
    if (connection && open) await this.open(server);
    if (connection && !open)
      this.update(id, { mapping: await closePort(connection.port), changedAt: Date.now() });
    return this.status(id);
  }

  async setTunnel(id: string, text: string): Promise<{ reachable: boolean }> {
    const server = this.manager.get(id);
    if (!text.trim()) {
      await server.meta.update({ tunnelAddress: undefined });
      return { reachable: false };
    }
    const address = parseJoinAddress(text);
    const reachable = (await queryJoinAddress(address)) !== null;
    await server.meta.update({
      tunnelAddress: address.port ? `${address.host}:${address.port}` : address.host,
    });
    this.emit('changed', id);
    return { reachable };
  }

  dispose(): Promise<void> {
    return closeAllPorts();
  }
}
