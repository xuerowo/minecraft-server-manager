import type { ErrorInfo } from '@shared/errors';
import type { Dimension, MapView } from '@shared/types';
import type { Framing } from './shade';

export const TILE_SIZE = 512;
export const MIN_ZOOM = -4;
export const MAX_ZOOM = 0;

export interface CoverOptions {
  file: string;
  width: number;
  height: number;
  framing?: Framing;
}

export interface CoverResult extends Framing {
  file: string;
  accent: string;
}

export interface TileAddress {
  dimension: Dimension;
  zoom: number;
  x: number;
  z: number;
}

export interface TileResult {
  file: string | null;
  stale: TileAddress[];
}

export type MapJob =
  | ({ kind: 'cover'; worldDir: string } & CoverOptions)
  | { kind: 'view'; worldDir: string }
  | ({ kind: 'tile'; worldDir: string; settled: boolean } & TileAddress);

export interface MapResults {
  cover: CoverResult;
  view: MapView;
  tile: TileResult;
}

export type MapResult<Job extends MapJob> = MapResults[Job['kind']];

export interface WorkerRequest {
  id: number;
  job: MapJob;
}

export type WorkerResponse =
  | { id: number; ok: true; result: MapResults[MapJob['kind']] }
  | { id: number; ok: false; error: ErrorInfo };
