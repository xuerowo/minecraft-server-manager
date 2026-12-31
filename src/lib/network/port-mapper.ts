import type { PortMappingState } from '@shared/types';
import { AppError } from '@shared/errors';
import { discoverGateway } from './discovery';
import { GatewayUnreachable, MAPPING_DESCRIPTION, type Gateway, type PortMapping } from './gateway';

export interface PortMapper {
  openPort: (port: number) => Promise<PortMappingState>;
  closePort: (port: number) => Promise<PortMappingState>;
  closeAllPorts: () => Promise<void>;
  readMapping: (port: number) => Promise<PortMappingState>;
  getExternalAddress: () => Promise<string | null>;
  onMappingChange: (listener: MappingListener) => () => void;
}

export type MappingListener = (port: number, state: PortMappingState) => void;

export interface PortMapperOptions {
  discover?: () => Promise<Gateway | null>;
  renewIntervalMs?: number;
  retryIntervalMs?: number;
}

interface HeldPort {
  state: PortMappingState;
  timer?: NodeJS.Timeout;
}

const RENEW_INTERVAL_MS = 10 * 60_000;
const RETRY_INTERVAL_MS = 60_000;

const pointsTo = (mapping: PortMapping, gateway: Gateway, port: number): boolean =>
  mapping.internalAddress === gateway.localAddress && mapping.internalPort === port;

export const createPortMapper = (options: PortMapperOptions = {}): PortMapper => {
  const {
    discover = discoverGateway,
    renewIntervalMs = RENEW_INTERVAL_MS,
    retryIntervalMs = RETRY_INTERVAL_MS,
  } = options;
  const held = new Map<number, HeldPort>();
  const queues = new Map<number, Promise<unknown>>();
  const listeners = new Set<MappingListener>();
  let gatewayPromise: Promise<Gateway | null> | null = null;

  const findGateway = async (): Promise<Gateway | null> => {
    const pending = (gatewayPromise ??= discover());
    try {
      const gateway = await pending;
      if (!gateway && gatewayPromise === pending) gatewayPromise = null;
      return gateway;
    } catch (error) {
      if (gatewayPromise === pending) gatewayPromise = null;
      throw error;
    }
  };

  const withGateway = async <T>(
    use: (gateway: Gateway) => Promise<T>,
  ): Promise<T | 'no-router'> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const gateway = await findGateway();
      if (!gateway) return 'no-router';
      try {
        return await use(gateway);
      } catch (error) {
        if (!(error instanceof GatewayUnreachable)) throw error;
        gatewayPromise = null;
      }
    }
    return 'no-router';
  };

  const enqueue = <T>(port: number, task: () => Promise<T>): Promise<T> => {
    const run = (queues.get(port) ?? Promise.resolve()).then(task, task);
    queues.set(port, run);
    return run;
  };

  const isOurs = (mapping: PortMapping, gateway: Gateway, port: number): boolean =>
    mapping.internalAddress === gateway.localAddress &&
    (mapping.description === MAPPING_DESCRIPTION || held.has(port));

  const establish = async (
    gateway: Gateway,
    port: number,
  ): Promise<{ state: PortMappingState; ours: boolean }> => {
    const existing = await gateway.findMapping(port);
    if (existing && existing !== 'unreadable' && !isOurs(existing, gateway, port))
      return { state: pointsTo(existing, gateway, port) ? 'open' : 'conflict', ours: false };

    const state = await gateway.addMapping(port);
    if (state !== 'open') return { state, ours: false };
    const created = await gateway.findMapping(port);
    const effective =
      created === 'unreadable' || (created !== null && pointsTo(created, gateway, port));
    return { state: effective ? 'open' : 'refused', ours: effective };
  };

  const setHeldState = (port: number, entry: HeldPort, state: PortMappingState): void => {
    if (entry.state === state) return;
    entry.state = state;
    listeners.forEach(listener => listener(port, state));
  };

  const scheduleRenewal = (port: number, entry: HeldPort): void => {
    const delay = entry.state === 'open' ? renewIntervalMs : retryIntervalMs;
    entry.timer = setTimeout(() => {
      void enqueue(port, async () => {
        if (held.get(port) !== entry) return;
        const outcome = await withGateway(gateway => establish(gateway, port)).catch(
          () => 'no-router' as const,
        );
        setHeldState(port, entry, outcome === 'no-router' ? outcome : outcome.state);
        scheduleRenewal(port, entry);
      });
    }, delay);
    entry.timer.unref();
  };

  const release = (port: number): void => {
    clearTimeout(held.get(port)?.timer);
    held.delete(port);
  };

  const openPort = (port: number): Promise<PortMappingState> =>
    enqueue(port, async () => {
      const outcome = await withGateway(gateway => establish(gateway, port));
      if (outcome === 'no-router') return outcome;
      if (outcome.ours) {
        clearTimeout(held.get(port)?.timer);
        const entry: HeldPort = { state: outcome.state };
        held.set(port, entry);
        scheduleRenewal(port, entry);
      }
      return outcome.state;
    });

  const removeOwnMapping = async (gateway: Gateway, port: number): Promise<PortMappingState> => {
    const mapping = await gateway.findMapping(port);
    if (mapping === null) return 'off';
    if (mapping === 'unreadable') {
      if (held.has(port)) await gateway.removeMapping(port);
      return 'off';
    }
    if (isOurs(mapping, gateway, port)) {
      await gateway.removeMapping(port);
      return 'off';
    }
    return pointsTo(mapping, gateway, port) ? 'open' : 'off';
  };

  const closePort = (port: number): Promise<PortMappingState> =>
    enqueue(port, async () => {
      clearTimeout(held.get(port)?.timer);
      const state = await withGateway(gateway => removeOwnMapping(gateway, port)).catch(
        (error: unknown) => {
          throw new AppError('port-not-closed', { port }, { cause: error });
        },
      );
      if (state === 'no-router' && held.has(port)) throw new AppError('port-not-closed', { port });
      release(port);
      return state === 'no-router' ? 'off' : state;
    });

  return {
    openPort,
    closePort,

    async closeAllPorts(): Promise<void> {
      await Promise.all([...held.keys()].map(closePort));
    },

    async readMapping(port): Promise<PortMappingState> {
      return withGateway(async gateway => {
        const mapping = await gateway.findMapping(port);
        if (mapping === null) return 'off';
        if (mapping === 'unreadable') return held.get(port)?.state ?? 'off';
        return pointsTo(mapping, gateway, port) ? 'open' : 'conflict';
      });
    },

    async getExternalAddress(): Promise<string | null> {
      const address = await withGateway(gateway => gateway.readExternalAddress());
      return address === 'no-router' ? null : address;
    },

    onMappingChange(listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
