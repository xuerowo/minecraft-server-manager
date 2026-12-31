import { ToggleGroup } from 'radix-ui';
import { useEffect, useMemo, useState } from 'react';
import type { CreatableKind, VersionOption } from '@shared/types';
import { formatMemory } from '../../lib/format';
import { useCall } from '../../lib/hooks';
import { useErrorText, useText } from '../../lib/i18n';
import { useStore } from '../../lib/store';
import { Button, Checkbox, Field, Input, Select } from '../../ui/controls';
import { attempt } from '../../lib/store';
import { call } from '../../lib/api';
import page from '../../styles/page.module.css';
import css from './Create.module.css';

const KINDS: CreatableKind[] = ['vanilla', 'paper', 'fabric'];
const MEMORY_STEP = 512;
const NO_VERSIONS: VersionOption[] = [];

export const KindField = (props: {
  value: CreatableKind;
  onChange: (kind: CreatableKind) => void;
  allowed?: CreatableKind[];
}) => {
  const t = useText();
  return (
    <ToggleGroup.Root
      type="single"
      className={css.kinds}
      value={props.value}
      aria-label={t('create.kind')}
      onValueChange={value => value && props.onChange(value as CreatableKind)}
    >
      {KINDS.map(kind => (
        <ToggleGroup.Item
          key={kind}
          value={kind}
          disabled={props.allowed ? !props.allowed.includes(kind) : false}
        >
          <b>{t(`kind.${kind}`)}</b>
          <span>{t(`create.about.${kind}`)}</span>
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
};

export const VersionField = (props: {
  kind: CreatableKind;
  value: string;
  onChange: (version: string) => void;
  preferred?: string | undefined;
  hint?: string | undefined;
  accept?: (version: string) => boolean;
}) => {
  const { kind, value, onChange, preferred, hint, accept } = props;
  const t = useText();
  const errorText = useErrorText();
  const { data, error, loading, reload } = useCall('servers.versions', { kind });
  const versions = useMemo(
    () => (data ?? NO_VERSIONS).filter(({ id }) => !accept || accept(id)),
    [data, accept],
  );
  const known = versions.some(version => version.id === value);

  useEffect(() => {
    if (loading || known) return;
    const match =
      versions.find(({ id }) => id === preferred) ??
      versions.find(({ channel }) => channel === 'stable') ??
      versions[0];
    onChange(match?.id ?? '');
  }, [loading, known, versions, preferred, onChange]);

  return (
    <Field
      label={t('create.version')}
      error={
        error
          ? errorText(error)
          : !loading && versions.length === 0
            ? t('create.noVersion')
            : undefined
      }
      hint={hint}
    >
      {id => (
        <div className={page.inline}>
          <Select
            id={id}
            label={t('create.version')}
            value={known ? value : ''}
            disabled={versions.length === 0}
            placeholder={t(loading ? 'common.loading' : 'create.version')}
            onChange={onChange}
            options={versions.map((version, index) => ({
              value: version.id,
              label: version.id,
              ...(version.channel === 'beta'
                ? { note: t('create.beta') }
                : index === versions.findIndex(({ channel }) => channel === 'stable')
                  ? { note: t('create.newest') }
                  : {}),
            }))}
          />
          {error && <Button onClick={() => void reload()}>{t('common.retry')}</Button>}
        </div>
      )}
    </Field>
  );
};

export const MemoryField = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (megabytes: number) => void;
}) => {
  const t = useText();
  const status = useStore(state => state.status);
  const total = status?.totalMemoryMb ?? 16_384;
  const limit = Math.max(1024, Math.floor((total * 0.75) / MEMORY_STEP) * MEMORY_STEP);
  return (
    <Field
      label={t('memory.limit')}
      hint={t(value > total * 0.5 ? 'memory.high' : 'memory.hint', { total: formatMemory(total) })}
    >
      {id => (
        <div className={css.memory}>
          <input
            id={id}
            type="range"
            min={1024}
            max={Math.max(limit, value)}
            step={MEMORY_STEP}
            value={value}
            onChange={event => onChange(Number(event.target.value))}
          />
          <b className="num">{formatMemory(value)}</b>
        </div>
      )}
    </Field>
  );
};

export const PortField = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (port: string) => void;
}) => {
  const t = useText();
  const valid = isPort(value);
  const owner = useStore(
    state => Object.values(state.servers).find(server => String(server.port) === value)?.name,
  );
  return (
    <Field
      label={t('create.port')}
      hint={owner ? t('create.portShared', { name: owner }) : t('create.portHint')}
      error={valid ? undefined : t('create.portInvalid')}
    >
      {id => (
        <Input
          id={id}
          className="num"
          inputMode="numeric"
          value={value}
          invalid={!valid}
          onChange={event => onChange(event.target.value.replace(/\D/g, '').slice(0, 5))}
        />
      )}
    </Field>
  );
};

export const isPort = (text: string): boolean => Number(text) >= 1 && Number(text) <= 65_535;

export const EulaField = ({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => {
  const t = useText();
  return (
    <div className={page.inline} style={{ alignItems: 'center' }}>
      <Checkbox checked={checked} onChange={onChange}>
        {t('eula.agree')}
      </Checkbox>
      <Button tone="quiet" onClick={() => void attempt(call('app.open', { target: 'eula' }))}>
        {t('eula.read')}
      </Button>
    </div>
  );
};

export const useNewServer = () => {
  const suggested = useCall('servers.suggest-port', null);
  const [port, setPort] = useState<string | null>(null);
  const [maxMemoryMb, setMemory] = useState(2048);
  const [acceptEula, setEula] = useState(false);
  return {
    port: port ?? String(suggested.data ?? 25565),
    setPort,
    maxMemoryMb,
    setMemory,
    acceptEula,
    setEula,
  };
};
