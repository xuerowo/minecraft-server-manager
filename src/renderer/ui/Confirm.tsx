import type { ReactNode } from 'react';
import { useBusy } from '../lib/hooks';
import { useText } from '../lib/i18n';
import { attempt } from '../lib/store';
import { Button } from './controls';
import { Dialog } from './Dialog';

export const Confirm = (props: {
  title: string;
  body: ReactNode;
  action: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<unknown>;
}) => {
  const t = useText();
  const [busy, run] = useBusy();
  const confirm = (): Promise<void> =>
    run(async () => {
      if (await attempt(props.onConfirm())) props.onClose();
    });
  return (
    <Dialog
      title={props.title}
      lead={props.body}
      onClose={props.onClose}
      actions={
        <>
          <Button tone="quiet" onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            tone={props.danger ? 'danger' : 'primary'}
            busy={busy}
            onClick={() => void confirm()}
          >
            {props.action}
          </Button>
        </>
      }
    />
  );
};
