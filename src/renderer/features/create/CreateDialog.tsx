import { FileArchive, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import type { CreatableKind } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { closeDialog, openDialog, selectServer, showError } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, Field, Input } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import css from './Create.module.css';
import {
  EulaField,
  isPort,
  KindField,
  MemoryField,
  PortField,
  useNewServer,
  VersionField,
} from './fields';
import { finishCreating } from './finish';
import { useVersionChoice } from './versions';

const pickWorld = async (kind: 'archive' | 'folder'): Promise<void> => {
  try {
    const path = await call('app.pick-world', { kind });
    if (path) openDialog({ kind: 'import', path });
  } catch (error) {
    showError(error);
  }
};

export const CreateDialog = () => {
  const t = useText();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CreatableKind>('vanilla');
  const choice = useVersionChoice(kind);
  const { version } = choice;
  const options = useNewServer();
  const ready = name.trim() !== '' && version !== '' && isPort(options.port) && options.acceptEula;

  const create = (): void => {
    const { port, maxMemoryMb, acceptEula } = options;
    closeDialog();
    void finishCreating(
      call('servers.create', { name, kind, version, port: Number(port), maxMemoryMb, acceptEula }),
      id => selectServer(id, 'overview'),
    );
  };

  return (
    <Dialog
      wide
      title={t('create.title')}
      onClose={closeDialog}
      actions={
        <Button tone="primary" large disabled={!ready} onClick={create}>
          {t('create.submit')}
        </Button>
      }
    >
      <div className={css.drop}>
        <p>{t('create.importHint')}</p>
        <Button icon={FileArchive} onClick={() => void pickWorld('archive')}>
          {t('create.fromZip')}
        </Button>
        <Button icon={FolderOpen} onClick={() => void pickWorld('folder')}>
          {t('create.fromFolder')}
        </Button>
      </div>
      <Field label={t('create.name')}>
        {id => (
          <Input
            id={id}
            autoFocus
            value={name}
            maxLength={60}
            placeholder={t('create.namePlaceholder')}
            onChange={event => setName(event.target.value)}
          />
        )}
      </Field>
      <KindField value={kind} onChange={setKind} />
      <div className={page.pair}>
        <VersionField choice={choice} />
        <PortField value={options.port} onChange={options.setPort} />
      </div>
      <MemoryField value={options.maxMemoryMb} onChange={options.setMemory} />
      <EulaField checked={options.acceptEula} onChange={options.setEula} />
    </Dialog>
  );
};
