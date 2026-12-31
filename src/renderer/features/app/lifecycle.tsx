import type { ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { attempt, closeDialog, useStore } from '../../lib/store';
import { Button, Spinner } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import css from './App.module.css';

export const CloseHintDialog = () => {
  const t = useText();
  const hide = async (): Promise<void> => {
    closeDialog();
    await attempt(call('app.hide', { remember: true }));
  };
  return (
    <Dialog
      title={t('closeHint.title')}
      lead={t('closeHint.lead')}
      onClose={closeDialog}
      actions={
        <>
          <Button onClick={() => void attempt(call('app.quit', null))}>
            {t('closeHint.quit')}
          </Button>
          <Button tone="primary" onClick={() => void hide()}>
            {t('closeHint.hide')}
          </Button>
        </>
      }
    />
  );
};

export const StopDialog = (props: {
  server: ServerSummary;
  overdue: boolean;
  onClose: () => void;
}) => {
  const { server, overdue, onClose } = props;
  const t = useText();
  const force = async (): Promise<void> => {
    onClose();
    await attempt(call('server.kill', { id: server.id }));
  };
  if (server.state === 'stopped') return null;
  return (
    <Dialog
      title={t(overdue ? 'stopSlow.title' : 'stopSlow.forceTitle', { name: server.name })}
      lead={t(overdue ? 'stopSlow.lead' : 'stopSlow.forceLead')}
      onClose={onClose}
      actions={
        <>
          <Button tone="danger" onClick={() => void force()}>
            {t('stopSlow.force')}
          </Button>
          <Button tone="primary" onClick={onClose}>
            {t(overdue ? 'stopSlow.wait' : 'common.cancel')}
          </Button>
        </>
      }
    />
  );
};

export const QuittingCurtain = () => {
  const t = useText();
  const servers = useStore(state => state.servers);
  const active = Object.values(servers).filter(server => server.state !== 'stopped');
  return (
    <div className={css.curtain} role="status">
      <Spinner size={30} />
      <h2>{t('quitting.title')}</h2>
      <p>{t('quitting.lead')}</p>
      <ul>
        {active.map(server => (
          <li key={server.id}>{t('quitting.saving', { name: server.name })}</li>
        ))}
      </ul>
    </div>
  );
};
