import { FolderOpen, FolderSearch, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { LANGUAGE_NAMES } from '@shared/i18n';
import type { AppSettings, AppStatus, BackupInfo, Language } from '@shared/types';
import { call } from '../../lib/api';
import { formatBytes, useFormat } from '../../lib/format';
import { useCall } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import {
  attempt,
  closeDialog,
  openDialog,
  refreshOrder,
  saveSettings,
  showError,
  useStore,
} from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, Field, IconButton, Input, Select, Switch } from '../../ui/controls';
import { Confirm } from '../../ui/Confirm';
import { Dialog } from '../../ui/Dialog';
import css from './App.module.css';

const PathField = ({
  settings,
  name,
}: {
  settings: AppSettings;
  name: 'serversPath' | 'backupsPath';
}) => {
  const t = useText();
  const change = async (): Promise<void> => {
    try {
      const picked = await call('app.pick-folder', { current: settings[name] });
      if (picked && (await saveSettings({ [name]: picked })) && name === 'serversPath')
        await refreshOrder();
    } catch (error) {
      showError(error);
    }
  };
  return (
    <Field label={t(`appSettings.${name}`)} hint={t(`appSettings.${name}Hint`)}>
      {id => (
        <div className={css.path}>
          <output id={id} title={settings[name]}>
            {settings[name]}
          </output>
          <Button icon={FolderOpen} onClick={() => void change()}>
            {t('common.change')}
          </Button>
        </div>
      )}
    </Field>
  );
};

const LimitField = ({ settings }: { settings: AppSettings }) => {
  const t = useText();
  const [text, setText] = useState(String(settings.backupLimitGb));
  const value = Number(text);
  const valid = Number.isFinite(value) && value >= 1 && value <= 100_000;
  return (
    <Field
      label={t('appSettings.backupLimit')}
      hint={t('appSettings.backupLimitHint')}
      error={valid ? undefined : t('appSettings.backupLimitInvalid')}
    >
      {id => (
        <Input
          id={id}
          className="num"
          style={{ maxWidth: 130 }}
          inputMode="numeric"
          value={text}
          invalid={!valid}
          onChange={event => setText(event.target.value.replace(/[^\d.]/g, ''))}
          onBlur={() =>
            valid && value !== settings.backupLimitGb && void saveSettings({ backupLimitGb: value })
          }
        />
      )}
    </Field>
  );
};

const Orphans = () => {
  const t = useText();
  const format = useFormat();
  const directory = useStore(state => state.status?.settings.backupsPath);
  const usage = useCall('backups.usage', null, directory);
  const [removing, setRemoving] = useState<BackupInfo | null>(null);
  const orphans = usage.data?.orphans ?? [];
  if (orphans.length === 0) return null;
  return (
    <div className={css.group}>
      <h3>{t('appSettings.orphans')}</h3>
      <ul className={page.rows}>
        {orphans.map(backup => (
          <li key={backup.id} className={classes(page.row, css.orphan)}>
            <div className={page.main}>
              <b>{backup.serverName}</b>
              <span className={classes(page.meta, 'num')}>
                <span>{format.full(backup.createdAt)}</span>
                <span>{formatBytes(backup.size)}</span>
              </span>
            </div>
            <Button
              icon={RotateCcw}
              onClick={() => openDialog({ kind: 'import', path: backup.id })}
            >
              {t('appSettings.rebuild')}
            </Button>
            <IconButton
              icon={Trash2}
              label={t('backups.remove')}
              onClick={() => setRemoving(backup)}
            />
          </li>
        ))}
      </ul>
      {removing && (
        <Confirm
          danger
          title={t('backups.removeTitle')}
          body={t('backups.removeLead', { time: format.full(removing.createdAt) })}
          action={t('common.toTrash')}
          onClose={() => setRemoving(null)}
          onConfirm={() => call('backups.remove', { backupId: removing.id }).then(usage.reload)}
        />
      )}
    </div>
  );
};

const About = ({ status }: { status: AppStatus }) => {
  const t = useText();
  const { update } = status;
  const busy = update.state === 'checking' || update.state === 'downloading';
  const params = {
    version: 'version' in update ? update.version : '',
    percent: update.state === 'downloading' ? Math.round(update.fraction * 100) : 0,
  };
  return (
    <div className={css.about}>
      <span className="num">
        {t('app.name')} {status.version}　{t(`update.${update.state}`, params)}
      </span>
      <Button
        tone="quiet"
        icon={FolderSearch}
        onClick={() => void attempt(call('app.open', { target: 'log-folder' }))}
      >
        {t('appSettings.logs')}
      </Button>
      {update.state === 'ready' ? (
        <Button tone="primary" onClick={() => void attempt(call('app.install-update', null))}>
          {t('update.install')}
        </Button>
      ) : (
        <Button
          tone="quiet"
          icon={RefreshCw}
          busy={busy}
          onClick={() => void attempt(call('app.check-update', null))}
        >
          {t('update.check')}
        </Button>
      )}
    </div>
  );
};

export const AppSettingsDialog = () => {
  const t = useText();
  const status = useStore(state => state.status);
  if (!status) return null;
  const { settings } = status;
  return (
    <Dialog wide title={t('appSettings.title')} onClose={closeDialog}>
      <Field label={t('appSettings.language')}>
        {id => (
          <Select
            id={id}
            label={t('appSettings.language')}
            value={settings.language}
            options={Object.entries(LANGUAGE_NAMES).map(([value, label]) => ({ value, label }))}
            onChange={value => void saveSettings({ language: value as Language })}
          />
        )}
      </Field>
      <PathField settings={settings} name="serversPath" />
      <PathField settings={settings} name="backupsPath" />
      <LimitField settings={settings} />
      <Orphans />
      <div className={css.group}>
        <h3>{t('appSettings.notifications')}</h3>
        <p className={page.dim}>{t('appSettings.notificationsHint')}</p>
        {(['crash', 'join', 'backupFailed'] as const).map(kind => (
          <label key={kind} className={css.setting}>
            {t(`appSettings.notify.${kind}`)}
            <Switch
              label={t(`appSettings.notify.${kind}`)}
              checked={settings.notifications[kind]}
              onChange={checked =>
                void saveSettings({ notifications: { ...settings.notifications, [kind]: checked } })
              }
            />
          </label>
        ))}
      </div>
      <label className={css.setting}>
        <span>
          {t('appSettings.launchAtLogin')}
          <p className={page.dim}>{t('appSettings.launchAtLoginHint')}</p>
        </span>
        <Switch
          label={t('appSettings.launchAtLogin')}
          checked={settings.launchAtLogin}
          onChange={launchAtLogin => void saveSettings({ launchAtLogin })}
        />
      </label>
      <About status={status} />
      <p className={page.dim}>{t('appSettings.disclaimer')}</p>
    </Dialog>
  );
};
