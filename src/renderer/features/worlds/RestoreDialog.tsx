import { useState } from 'react';
import type { BackupInfo, RestorePart, RestoreSelection, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useFormat } from '../../lib/format';
import { useText } from '../../lib/i18n';
import { attempt, dropDrafts, keepDraft, say } from '../../lib/store';
import { Button, Checkbox, Field, Select } from '../../ui/controls';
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
  const { worlds, parts, version } = backup;
  const isCurrent = (name: string): boolean =>
    name.toLowerCase() === server.worldName.toLowerCase();
  const [chosen, setChosen] = useState(worlds.find(isCurrent) ?? worlds[0] ?? null);
  const [selection, setSelection] = useState<RestoreSelection>({
    world: chosen,
    program: chosen !== null && parts.includes('program'),
    settings: false,
    playerLists: false,
    mods: false,
  });
  const time = format.full(backup.createdAt);
  const { world, program } = selection;

  const choose = (part: RestorePart, checked: boolean): void =>
    setSelection(current => ({ ...current, [part]: checked }));

  const chooseWorld = (name: string | null): void =>
    setSelection(current => ({
      ...current,
      world: name,
      program: name !== null && current.program,
    }));

  const restore = async (): Promise<void> => {
    onClose();
    if (await attempt(call('backups.restore', { id: server.id, backupId: backup.id, selection }))) {
      if (selection.settings) dropDrafts(server.id);
      else if (program) keepDraft(server.id, 'launch', undefined);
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
        {chosen !== null && (
          <Checkbox
            checked={world !== null}
            onChange={checked => chooseWorld(checked ? chosen : null)}
          >
            {t('backups.world')}
          </Checkbox>
        )}
        {world !== null && worlds.length > 1 && (
          <Field label={t('backups.whichWorld')}>
            {fieldId => (
              <Select
                id={fieldId}
                label={t('backups.whichWorld')}
                value={world}
                onChange={name => {
                  setChosen(name);
                  chooseWorld(name);
                }}
                options={worlds.map(name => ({ value: name, label: name }))}
              />
            )}
          </Field>
        )}
        {parts.map(part => (
          <Checkbox
            key={part}
            checked={selection[part]}
            disabled={part === 'program' && world === null}
            onChange={checked => choose(part, checked)}
          >
            {part === 'mods' && backup.withoutMods
              ? t('backups.withoutMods')
              : t(`backups.part.${part}`, { version })}
          </Checkbox>
        ))}
      </div>
      {world !== null && (
        <p className={css.program}>
          {t(isCurrent(world) ? 'backups.restoreTarget' : 'backups.restoreSwitch', {
            world,
            current: server.worldName,
          })}
        </p>
      )}
      {world !== null && !program && version !== '' && version !== server.version && (
        <p className={css.program}>
          {t('backups.restoreKeepsProgram', { current: server.version, version })}
        </p>
      )}
    </Dialog>
  );
};
