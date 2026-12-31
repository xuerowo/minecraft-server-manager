export interface PortMapping {
  internalAddress: string;
  internalPort: number;
  description: string;
}

export type AddOutcome = 'open' | 'refused' | 'conflict';

export interface Gateway {
  readonly localAddress: string;
  readExternalAddress(): Promise<string | null>;
  findMapping(port: number): Promise<PortMapping | null | 'unreadable'>;
  addMapping(port: number): Promise<AddOutcome>;
  removeMapping(port: number): Promise<void>;
}

export interface RouterRoute {
  localAddress: string;
  gateway?: string;
}

export class GatewayUnreachable extends Error {
  constructor(options?: ErrorOptions) {
    super('gateway unreachable', options);
    this.name = 'GatewayUnreachable';
  }
}

export const MAPPING_DESCRIPTION = 'Worldstead';
export const LEASE_SECONDS = 3_600;
