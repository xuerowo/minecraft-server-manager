import type { CoreErrorCode } from './errors/core';
import type { MapErrorCode } from './errors/map';
import type { ModErrorCode } from './errors/mods';
import type { NetworkErrorCode } from './errors/network';

export type ErrorCode = CoreErrorCode | MapErrorCode | ModErrorCode | NetworkErrorCode;
export type ErrorParams = Record<string, string | number>;

export interface ErrorInfo {
  code: ErrorCode;
  params: ErrorParams;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly params: ErrorParams;

  constructor(code: ErrorCode, params: ErrorParams = {}, options?: ErrorOptions) {
    super(`${code} ${JSON.stringify(params)}`, options);
    this.name = 'AppError';
    this.code = code;
    this.params = params;
  }
}

export const toErrorInfo = (error: unknown): ErrorInfo =>
  error instanceof AppError
    ? { code: error.code, params: error.params }
    : {
        code: 'unexpected',
        params: { detail: error instanceof Error ? error.message : String(error) },
      };
