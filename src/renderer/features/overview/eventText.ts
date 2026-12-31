import type { Translate } from '@shared/i18n';
import type { ServerEvent } from '@shared/types';

export const eventText = (t: Translate, { kind, params }: ServerEvent): string => {
  if (kind === 'advancement' || kind === 'death') return String(params.text ?? '');
  if (kind === 'backup')
    return t(`event.backup-${params.reason === 'manual' ? 'manual' : 'automatic'}`);
  if (kind === 'restored' && params.interrupted) return t('event.recovered');
  return t(`event.${kind}`, params);
};
