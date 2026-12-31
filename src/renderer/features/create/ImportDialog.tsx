import { useState } from 'react';
import type { CreatableKind, ImportPreview, ServerSummary, WorldPreview } from '@shared/types';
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
import { isRelease, useVersionChoice } from './versions';

const Facts = ({ world }: { world: WorldPreview }) => {
  const t = useText();
  return (
    <div className={css.facts}>
      <b>{world.worldName}</b>
      <span>
        {world.version
          ? t('import.madeWith', { version: world.version })
          : t('import.unknownVersion')}
      </span>
      <span className="num">{formatBytes(world.size)}</span>
      {world.hasDatapacks && <span>{t('import.datapacks')}</span>}
      {world.hasResourcePack && <span>{t('import.resourcePack')}</span>}
    </div>
  );
};

const WorldChoice = (props: {
  worlds: WorldPreview[];
  value: number;
  onChange: (index: number) => void;
}) => {
  const t = useText();
  if (props.worlds.length < 2) return null;
  return (
    <Field label={t('import.choose')}>
      {id => (
        <Select
          id={id}
          label={t('import.choose')}
          value={String(props.value)}
          onChange={value => props.onChange(Number(value))}
          options={props.worlds.map(({ label, version, size }, index) => ({
            value: String(index),
            label,
            note: [version, formatBytes(size)].filter(Boolean).join(t('common.listMark')),
          }))}
        />
      )}
    </Field>
  );
};

const ImportForm = (props: {
  preview: ImportPreview;
  world: WorldPreview;
  worldIndex: number;
  onChoose: (index: number) => void;
}) => {
  const { preview, world, worldIndex, onChoose } = props;
  const t = useText();
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? world.suggestedName.slice(0, 60);
  const [kind, setKind] = useState<CreatableKind>('vanilla');
  const choice = useVersionChoice(kind, {
    preferred: world.version,
    minimum: world.version && isRelease(world.version) ? world.version : undefined,
  });
  const { version } = choice;
  const options = useNewServer();
  const ready = name.trim() !== '' && version !== '' && isPort(options.port) && options.acceptEula;
  const differs = world.version !== undefined && version !== '' && version !== world.version;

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
      <Facts world={world} />
      <WorldChoice worlds={preview.worlds} value={worldIndex} onChange={onChoose} />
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
          choice={choice}
          hint={differs ? t('import.versionDiffers', { version: world.version ?? '' }) : undefined}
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
  const [worldIndex, setWorldIndex] = useState(0);
  const world = data?.worlds[worldIndex];
  return (
    <Dialog wide title={t('import.title')} onClose={closeDialog}>
      {error ? (
        <Failed error={error} onRetry={() => void reload()} />
      ) : data && world ? (
        <ImportForm preview={data} world={world} worldIndex={worldIndex} onChoose={setWorldIndex} />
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
  const world = data?.worlds[worldIndex];

  const submit = async (): Promise<void> => {
    if (!data || !world) return;
    closeDialog();
    if (await attempt(call('worlds.replace', { id: server.id, token: data.token, worldIndex }))) {
      say(t('worlds.replaced', { name: world.worldName }));
    }
  };

  return (
    <Dialog
      title={t('worlds.replaceTitle', { name: server.name })}
      lead={t('worlds.replaceLead', { name: server.worldName })}
      onClose={closeDialog}
      actions={
        <Button tone="primary" disabled={!world} onClick={() => void submit()}>
          {t('worlds.replaceAction')}
        </Button>
      }
    >
      {error ? (
        <Failed error={error} onRetry={() => void reload()} />
      ) : data && world ? (
        <>
          <Facts world={world} />
          <WorldChoice worlds={data.worlds} value={worldIndex} onChange={setWorldIndex} />
        </>
      ) : (
        <Loading />
      )}
    </Dialog>
  );
};
