import type { Translate } from '@shared/i18n';
import type { ErrorCode, ErrorInfo } from '@shared/errors';
import type { ServerEvent } from '@shared/types';

const LIFECYCLE = ['ready', 'stopped', 'crashed', 'start-failed'];
const BACKUPS = ['backup', 'backup-failed'];

const reasonOf = ({ params }: ServerEvent): ErrorInfo => ({
  code: params.code as ErrorCode,
  params,
});

export const latestFailure = (
  events: ServerEvent[],
  about: 'start' | 'backup',
): ErrorInfo | undefined => {
  const kinds = about === 'start' ? LIFECYCLE : BACKUPS;
  const latest = events.findLast(({ kind }) => kinds.includes(kind));
  return latest?.kind === `${about}-failed` ? reasonOf(latest) : undefined;
};

export const eventText = (
  t: Translate,
  errorText: (error: ErrorInfo) => string,
  event: ServerEvent,
): string => {
  const { kind, params } = event;
  if (kind === 'start-failed' || kind === 'backup-failed')
    return t(`event.${kind}`, { reason: errorText(reasonOf(event)) });
  if (kind === 'advancement' || kind === 'death') return String(params.text ?? '');
  if (kind === 'backup')
    return t(`event.backup-${params.reason === 'manual' ? 'manual' : 'automatic'}`);
  if (kind === 'restored' && params.interrupted) return t('event.recovered');
  return t(`event.${kind}`, params);
};
