import { useState } from 'react';
import type { BackupInfo, RestoreSelection, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useFormat } from '../../lib/format';
import { useText } from '../../lib/i18n';
import { attempt, hasMods, say } from '../../lib/store';
import { Button, Checkbox } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import css from './Worlds.module.css';

export const RestoreDialog = (props: {
  server: ServerSummary;
  backup: BackupInfo;
  onClose: () => void;
}) => {
  const { server, backup, onClose } = props;
  const t = useText();
  const format = useFormat();
  const [selection, setSelection] = useState<RestoreSelection>({
    world: true,
    settings: false,
    playerLists: false,
    mods: false,
  });
  const choices = (['world', 'settings', 'playerLists', 'mods'] as const).filter(
    key => key === 'world' || (key === 'mods' ? hasMods(server) : backup.includesConfig),
  );
  const time = format.full(backup.createdAt);

  const restore = async (): Promise<void> => {
    onClose();
    if (await attempt(call('backups.restore', { id: server.id, backupId: backup.id, selection }))) {
      say(t('backups.restored', { time }));
    }
  };

  return (
    <Dialog
      title={t('backups.restoreTitle')}
      lead={t('backups.restoreLead', { time })}
      onClose={onClose}
      actions={
        <>
          <Button tone="quiet" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            tone="primary"
            disabled={!Object.values(selection).some(Boolean)}
            onClick={() => void restore()}
          >
            {t('backups.restore')}
          </Button>
        </>
      }
    >
      <div className={css.options}>
        {choices.map(key => (
          <Checkbox
            key={key}
            checked={selection[key]}
            onChange={checked => setSelection(current => ({ ...current, [key]: checked }))}
          >
            {t(`backups.part.${key}`)}
          </Checkbox>
        ))}
      </div>
      {backup.reason === 'before-upgrade' && selection.world && (
        <p className={css.program}>{t('backups.restoreProgram', { version: backup.version })}</p>
      )}
    </Dialog>
  );
};
