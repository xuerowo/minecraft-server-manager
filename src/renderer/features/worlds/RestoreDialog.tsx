import { useState } from 'react';
import type { BackupInfo, RestorePart, RestoreSelection, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useFormat } from '../../lib/format';
import { useText } from '../../lib/i18n';
import { attempt, say } from '../../lib/store';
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
  const has = (part: RestorePart): boolean => backup.parts.includes(part);
  const [selection, setSelection] = useState<RestoreSelection>({
    world: has('world'),
    program: has('world') && has('program'),
    settings: false,
    playerLists: false,
    mods: false,
  });
  const time = format.full(backup.createdAt);
  const { world, program } = selection;
  const sameWorld = backup.worldName.toLowerCase() === server.worldName.toLowerCase();
  const names = { world: backup.worldName, current: server.worldName };

  const choose = (part: RestorePart, checked: boolean): void =>
    setSelection(current => ({
      ...current,
      [part]: checked,
      ...(part === 'world' && !checked ? { program: false } : {}),
    }));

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
        {backup.parts.map(part => (
          <Checkbox
            key={part}
            checked={selection[part]}
            disabled={part === 'program' && !world}
            onChange={checked => choose(part, checked)}
          >
            {t(`backups.part.${part}`, { version: backup.version })}
          </Checkbox>
        ))}
      </div>
      {world && (
        <p className={css.program}>
          {t(sameWorld ? 'backups.restoreTarget' : 'backups.restoreSwitch', names)}
        </p>
      )}
      {world && !program && backup.version !== '' && backup.version !== server.version && (
        <p className={css.program}>
          {t('backups.restoreKeepsProgram', { current: server.version, version: backup.version })}
        </p>
      )}
    </Dialog>
  );
};
