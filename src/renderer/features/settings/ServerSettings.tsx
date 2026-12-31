import { ArrowUpCircle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { LaunchInfo, LaunchSettings, ServerOptions, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useBusy, useCall, useDraft, useStamp, type Loaded } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, draftOf, openDialog, say, showError } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, Field, Input, Select, Switch } from '../../ui/controls';
import { Confirm } from '../../ui/Confirm';
import { Failed, Loading } from '../../ui/states';
import { MemoryField } from '../create/fields';
import { GameSettings } from './GameSettings';
import css from './Settings.module.css';

const IDLE_CHOICES = [5, 15, 30, 60];

const General = ({
  server,
  options: { data, error, reload, replace },
}: {
  server: ServerSummary;
  options: Loaded<ServerOptions>;
}) => {
  const t = useText();
  const { id } = server;
  const [name, setName] = useState(server.name);

  const rename = async (): Promise<void> => {
    const wanted = name.trim();
    if (!wanted) setName(server.name);
    else if (wanted !== server.name) await attempt(call('server.rename', { id, name: wanted }));
  };
  const change = async (values: Partial<ServerOptions>): Promise<void> => {
    await attempt(call('server.set-options', { id, change: values }).then(replace));
  };

  if (error) return <Failed error={error} onRetry={() => void reload()} />;
  if (!data) return null;
  return (
    <div className={css.form}>
      <Field label={t('settings.name')} hint={t('settings.nameHint')}>
        {fieldId => (
          <Input
            id={fieldId}
            value={name}
            maxLength={60}
            onChange={event => setName(event.target.value)}
            onBlur={() => void rename()}
            onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
          />
        )}
      </Field>
      {(['autoRestart', 'startWithApp'] as const).map(key => (
        <label key={key} className={css.toggleRow}>
          <span>
            {t(`settings.${key}`)}
            <p>{t(`settings.${key}Hint`)}</p>
          </span>
          <Switch
            label={t(`settings.${key}`)}
            checked={data[key]}
            onChange={checked => void change({ [key]: checked })}
          />
        </label>
      ))}
      <Field label={t('settings.idleStop')} hint={t('settings.idleStopHint')}>
        {fieldId => (
          <Select
            id={fieldId}
            label={t('settings.idleStop')}
            value={String(data.idleStopMinutes ?? 0)}
            onChange={value => void change({ idleStopMinutes: Number(value) || null })}
            options={[
              { value: '0', label: t('settings.idleNever') },
              ...IDLE_CHOICES.map(minutes => ({
                value: String(minutes),
                label: t('settings.idleMinutes', { minutes }),
              })),
            ]}
          />
        )}
      </Field>
    </div>
  );
};

type LaunchChange = { [Key in keyof LaunchSettings]?: LaunchSettings[Key] | undefined };

const LaunchForm = ({
  id,
  info,
  onSaved,
}: {
  id: string;
  info: LaunchInfo;
  onSaved: () => Promise<void>;
}) => {
  const t = useText();
  const [kept, keep] = useDraft<LaunchChange>(id, 'launch');
  const [busy, run] = useBusy();
  const { java, unreadable, settings } = info;
  const { javaPath, ...basics } = { ...settings, ...kept };
  const draft: LaunchSettings = { ...basics, ...(javaPath ? { javaPath } : {}) };
  const change = (next: LaunchChange): void => {
    const changes = Object.entries({ ...kept, ...next }).filter(
      ([key, value]) => value !== settings[key as keyof LaunchSettings],
    );
    keep(changes.length > 0 ? Object.fromEntries(changes) : undefined);
  };

  const chooseJava = async (mode: string): Promise<void> => {
    if (mode === 'auto') {
      change({ javaPath: undefined });
      return;
    }
    try {
      const picked = await call('app.pick-java', null);
      if (picked) change({ javaPath: picked });
    } catch (error) {
      showError(error);
    }
  };

  const save = (): Promise<void> =>
    run(async () => {
      if (!(await attempt(call('server.set-launch', { id, settings: draft })))) return;
      say(t('settings.launchSaved'));
      if (draftOf(id, 'launch') === kept) keep(undefined);
      await onSaved();
    });

  return (
    <div className={css.form}>
      {unreadable && (
        <p className={page.warn} role="alert">
          {t('settings.launchUnreadable')}
        </p>
      )}
      <MemoryField
        value={draft.maxMemoryMb}
        onChange={maxMemoryMb =>
          change({ maxMemoryMb, minMemoryMb: Math.min(settings.minMemoryMb, maxMemoryMb) })
        }
      />
      <Field
        label={t('settings.java')}
        hint={
          draft.javaPath ??
          (java.inUse
            ? t('settings.javaInUse', { major: java.inUse.major })
            : t('settings.javaWillDownload', { major: java.recommended }))
        }
      >
        {fieldId => (
          <div className={page.inline}>
            <Select
              id={fieldId}
              label={t('settings.java')}
              value={draft.javaPath ? 'custom' : 'auto'}
              onChange={mode => void chooseJava(mode)}
              options={[
                { value: 'auto', label: t('settings.javaAuto') },
                { value: 'custom', label: t('settings.javaCustom') },
              ]}
            />
            {draft.javaPath && (
              <Button onClick={() => void chooseJava('custom')}>{t('settings.javaPick')}</Button>
            )}
          </div>
        )}
      </Field>
      <Field label={t('settings.javaArgs')} hint={t('settings.javaArgsHint')}>
        {fieldId => (
          <Input
            id={fieldId}
            value={draft.javaArgs}
            onChange={event => change({ javaArgs: event.target.value })}
          />
        )}
      </Field>
      {(kept ?? unreadable) && (
        <div className={css.actions}>
          {kept && (
            <Button tone="quiet" onClick={() => keep(undefined)}>
              {t('common.discard')}
            </Button>
          )}
          <Button tone="primary" busy={busy} onClick={() => void save()}>
            {t(unreadable ? 'settings.launchRebuild' : 'common.save')}
          </Button>
        </div>
      )}
    </div>
  );
};

const Launch = ({
  id,
  launch: { data, error, reload },
}: {
  id: string;
  launch: Loaded<LaunchInfo>;
}) => {
  if (error) return <Failed error={error} onRetry={() => void reload()} />;
  if (!data) return null;
  return <LaunchForm key={JSON.stringify(data)} id={id} info={data} onSaved={reload} />;
};

const Maintenance = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const [removing, setRemoving] = useState(false);
  const locked = server.state !== 'stopped' || server.task !== undefined;
  return (
    <div className={css.form}>
      <div className={css.toggleRow}>
        <span>
          {t('settings.versionNow', { kind: t(`kind.${server.kind}`), version: server.version })}
        </span>
        <Button
          icon={ArrowUpCircle}
          disabled={locked}
          onClick={() => openDialog({ kind: 'upgrade', id: server.id })}
        >
          {t('settings.changeVersion')}
        </Button>
      </div>
      <div className={css.toggleRow}>
        <span>
          {t('settings.remove')}
          <p>{t('settings.removeHint')}</p>
        </span>
        <Button tone="danger" icon={Trash2} disabled={locked} onClick={() => setRemoving(true)}>
          {t('settings.remove')}
        </Button>
      </div>
      {removing && (
        <Confirm
          danger
          title={t('settings.removeTitle', { name: server.name })}
          body={t('settings.removeLead', { path: server.path })}
          action={t('common.toTrash')}
          onClose={() => setRemoving(false)}
          onConfirm={() => call('servers.remove', { id: server.id })}
        />
      )}
    </div>
  );
};

export const ServerSettings = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const { id, version, kind } = server;
  const stamp = `${useStamp(id)}${version}${kind}`;
  const options = useCall('server.options', { id });
  const launch = useCall('server.launch', { id }, stamp);
  const properties = useCall('server.properties', { id }, stamp);
  if ([options, launch, properties].some(({ data, error }) => !data && !error))
    return (
      <main className={page.page}>
        <Loading />
      </main>
    );
  return (
    <main className={page.page}>
      <section className={page.section}>
        <div className={page.head}>
          <h2>{t('settings.general')}</h2>
        </div>
        <General server={server} options={options} />
      </section>
      <section className={page.section}>
        <div className={page.head}>
          <h2>{t('settings.launch')}</h2>
          <p>{t('settings.launchHint')}</p>
        </div>
        <Launch id={id} launch={launch} />
      </section>
      <GameSettings server={server} properties={properties} />
      <section className={classes(page.section)}>
        <div className={page.head}>
          <h2>{t('settings.maintenance')}</h2>
        </div>
        <Maintenance server={server} />
      </section>
    </main>
  );
};
