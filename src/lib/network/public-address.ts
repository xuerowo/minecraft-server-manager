import { request } from '@lib/http';
import { AppError } from '@shared/errors';
import { isPublic } from './ranges';

const SERVICES = [
  'https://ipv4.icanhazip.com',
  'https://api.ipify.org',
  'https://checkip.amazonaws.com',
];
const SERVICE_TIMEOUT_MS = 6_000;

export const readPublicAddress = async (
  signal?: AbortSignal,
  services = SERVICES,
): Promise<string | null> => {
  for (const service of services) {
    const timeout = AbortSignal.timeout(SERVICE_TIMEOUT_MS);
    try {
      const response = await request(service, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const address = (await response.text()).trim();
      if (isPublic(address)) return address;
    } catch (error) {
      if (signal?.aborted) throw new AppError('cancelled', {}, { cause: error });
    }
  }
  return null;
};
