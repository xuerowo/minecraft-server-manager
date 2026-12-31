import { useState } from 'react';
import type { CreatableKind, ImportPreview, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { formatBytes } from '../../lib/format';
import { useCall } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, closeDialog, say, selectServer } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, Field, Input, Select } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import { Failed, Loading } from '../../ui/states';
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

const Facts = ({ preview }: { preview: ImportPreview }) => {
  const t = useText();
  return (
    <div className={css.facts}>
      <b>{preview.worldName}</b>
      <span>
        {preview.version
          ? t('import.madeWith', { version: preview.version })
          : t('import.unknownVersion')}
      </span>
      <span className="num">{formatBytes(preview.size)}</span>
      {preview.hasDatapacks && <span>{t('import.datapacks')}</span>}
      {preview.hasResourcePack && <span>{t('import.resourcePack')}</span>}
    </div>
  );
};

const WorldChoice = (props: {
  preview: ImportPreview;
  value: number;
  onChange: (index: number) => void;
}) => {
  const t = useText();
  if (props.preview.candidates.length < 2) return null;
  return (
    <Field label={t('import.choose')}>
      {id => (
        <Select
          id={id}
          label={t('import.choose')}
          value={String(props.value)}
          onChange={value => props.onChange(Number(value))}
          options={props.preview.candidates.map((label, index) => ({
            value: String(index),
            label,
          }))}
        />
      )}
    </Field>
  );
};

const ImportForm = ({ preview }: { preview: ImportPreview }) => {
  const t = useText();
  const [name, setName] = useState(preview.suggestedName.slice(0, 60));
  const [kind, setKind] = useState<CreatableKind>('vanilla');
  const [version, setVersion] = useState('');
  const [worldIndex, setWorldIndex] = useState(0);
  const options = useNewServer();
  const ready = name.trim() !== '' && version !== '' && isPort(options.port) && options.acceptEula;
  const differs = preview.version !== undefined && version !== '' && version !== preview.version;

  const submit = (): void => {
    const { port, maxMemoryMb, acceptEula } = options;
    const { token } = preview;
    closeDialog();
    void finishCreating(
      call('servers.import', {
        token,
        worldIndex,
        name,
        kind,
        version,
        port: Number(port),
        maxMemoryMb,
        acceptEula,
      }),
      id => selectServer(id, 'overview'),
    );
  };

  return (
    <>
      <Facts preview={preview} />
      <WorldChoice preview={preview} value={worldIndex} onChange={setWorldIndex} />
      <Field label={t('create.name')}>
        {id => (
          <Input
            id={id}
            value={name}
            maxLength={60}
            onChange={event => setName(event.target.value)}
          />
        )}
      </Field>
      <KindField value={kind} onChange={setKind} />
      <div className={page.pair}>
        <VersionField
          kind={kind}
          value={version}
          preferred={preview.version}
          onChange={setVersion}
          hint={
            differs ? t('import.versionDiffers', { version: preview.version ?? '' }) : undefined
          }
        />
        <PortField value={options.port} onChange={options.setPort} />
      </div>
      <MemoryField value={options.maxMemoryMb} onChange={options.setMemory} />
      <EulaField checked={options.acceptEula} onChange={options.setEula} />
      <div className={page.end}>
        <Button tone="primary" large disabled={!ready} onClick={submit}>
          {t('import.submit')}
        </Button>
      </div>
    </>
  );
};

export const ImportDialog = ({ path }: { path: string }) => {
  const t = useText();
  const { data, error, reload } = useCall('servers.inspect-world', { path });
  return (
    <Dialog wide title={t('import.title')} onClose={closeDialog}>
      {error ? (
        <Failed error={error} onRetry={() => void reload()} />
      ) : data ? (
        <ImportForm preview={data} />
      ) : (
        <Loading />
      )}
    </Dialog>
  );
};

export const ReplaceWorldDialog = ({ server, path }: { server: ServerSummary; path: string }) => {
  const t = useText();
  const { data, error, reload } = useCall('servers.inspect-world', { path });
  const [worldIndex, setWorldIndex] = useState(0);

  const submit = async (): Promise<void> => {
    if (!data) return;
    closeDialog();
    if (await attempt(call('worlds.replace', { id: server.id, token: data.token, worldIndex }))) {
      say(t('worlds.replaced', { name: data.worldName }));
    }
  };

  return (
    <Dialog
      title={t('worlds.replaceTitle', { name: server.name })}
      lead={t('worlds.replaceLead', { name: server.worldName })}
      onClose={closeDialog}
      actions={
        <Button tone="primary" disabled={!data} onClick={() => void submit()}>
          {t('worlds.replaceAction')}
        </Button>
      }
    >
      {error ? (
        <Failed error={error} onRetry={() => void reload()} />
      ) : data ? (
        <>
          <Facts preview={data} />
          <WorldChoice preview={data} value={worldIndex} onChange={setWorldIndex} />
        </>
      ) : (
        <Loading />
      )}
    </Dialog>
  );
};
