import {
  Archive,
  Ellipsis,
  FileArchive,
  FolderOpen,
  FolderSearch,
  Plus,
  RotateCcw,
  Sprout,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type { BackupInfo, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { formatBytes, useFormat } from '../../lib/format';
import { useCall, useStamp } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, openDialog, say, useStore } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, Field, IconButton, Input, Menu, Switch } from '../../ui/controls';
import { Confirm } from '../../ui/Confirm';
import { Dialog } from '../../ui/Dialog';
import { Empty, Failed, Loading } from '../../ui/states';
import { RestoreDialog } from './RestoreDialog';
import css from './Worlds.module.css';

type Asking =
  | { kind: 'fresh' }
  | { kind: 'backup' }
  | { kind: 'remove-world'; name: string }
  | { kind: 'activate'; name: string }
  | { kind: 'restore'; backup: BackupInfo }
  | { kind: 'remove-backup'; backup: BackupInfo };

const FreshDialog = ({
  id,
  onClose,
  onDone,
}: {
  id: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) => {
  const t = useText();
  const [name, setName] = useState('world2');
  const [seed, setSeed] = useState('');
  const create = async (): Promise<void> => {
    if (!(await attempt(call('worlds.fresh', { id, name, seed: seed.trim() })))) return;
    say(t('worlds.freshReady'));
    onClose();
    await onDone();
  };
  return (
    <Dialog
      title={t('worlds.freshTitle')}
      lead={t('worlds.freshLead')}
      onClose={onClose}
      actions={
        <>
          <Button tone="quiet" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button tone="primary" disabled={!name.trim()} onClick={() => void create()}>
            {t('worlds.freshAction')}
          </Button>
        </>
      }
    >
      <Field label={t('worlds.folderName')}>
        {fieldId => (
          <Input id={fieldId} value={name} onChange={event => setName(event.target.value)} />
        )}
      </Field>
      <Field label={t('worlds.seed')} hint={t('worlds.seedHint')}>
        {fieldId => (
          <Input id={fieldId} value={seed} onChange={event => setSeed(event.target.value)} />
        )}
      </Field>
    </Dialog>
  );
};

const NoteDialog = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const t = useText();
  const [note, setNote] = useState('');
  const create = async (): Promise<void> => {
    onClose();
    if (await attempt(call('backups.create', { id, note: note.trim() }))) say(t('backups.created'));
  };
  return (
    <Dialog
      title={t('backups.createTitle')}
      lead={t('backups.createLead')}
      onClose={onClose}
      actions={
        <Button tone="primary" icon={Archive} onClick={() => void create()}>
          {t('backups.create')}
        </Button>
      }
    >
      <Field label={t('backups.note')} hint={t('backups.noteHint')}>
        {fieldId => (
          <Input
            id={fieldId}
            value={note}
            maxLength={80}
            onChange={event => setNote(event.target.value)}
          />
        )}
      </Field>
    </Dialog>
  );
};

const BackupRow = (props: {
  backup: BackupInfo;
  locked: boolean;
  onAsk: (asking: Asking) => void;
}) => {
  const { backup, locked, onAsk } = props;
  const t = useText();
  const format = useFormat();
  return (
    <li className={classes(page.row, css.backup)}>
      <div className={page.main}>
        <b className="num">{format.full(backup.createdAt)}</b>
        <span className={page.meta}>
          <span>{t(`backups.reason.${backup.legacy ? 'legacy' : backup.reason}`)}</span>
          {backup.version && <span className="num">{backup.version}</span>}
          <span className="num">{formatBytes(backup.size)}</span>
          {backup.note && !backup.legacy && <span className="selectable">{backup.note}</span>}
          {backup.damaged && <span className={page.bad}>{t('backups.damaged')}</span>}
        </span>
      </div>
      <Button
        icon={RotateCcw}
        disabled={locked || backup.damaged === true}
        onClick={() => onAsk({ kind: 'restore', backup })}
      >
        {t('backups.restore')}
      </Button>
      <Menu
        trigger={<IconButton icon={Ellipsis} label={t('common.more')} />}
        entries={[
          {
            label: t('backups.reveal'),
            icon: FolderSearch,
            onSelect: () => void attempt(call('backups.reveal', { backupId: backup.id })),
          },
          {
            label: t('backups.remove'),
            icon: Trash2,
            danger: true,
            onSelect: () => onAsk({ kind: 'remove-backup', backup }),
          },
        ]}
      />
    </li>
  );
};

export const Worlds = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  const { id } = server;
  const settings = useStore(state => state.status?.settings);
  const stamp = `${useStamp(id)}${server.worldName}${server.version}${settings?.backupsPath}${settings?.backupLimitGb}`;
  const worlds = useCall('worlds.list', { id }, stamp);
  const backups = useCall('backups.list', { id }, stamp);
  const usage = useCall('backups.usage', null, stamp);
  const options = useCall('server.options', { id });
  const [asking, setAsking] = useState<Asking | null>(null);
  const locked = server.state !== 'stopped' || server.task !== undefined;
  const busy =
    server.state === 'starting' || server.state === 'stopping' || server.task !== undefined;
  const close = (): void => setAsking(null);

  const replace = async (kind: 'archive' | 'folder'): Promise<void> => {
    try {
      const path = await call('app.pick-world', { kind });
      if (path) openDialog({ kind: 'replace-world', id, path });
    } catch (error) {
      await attempt(Promise.reject(error as Error));
    }
  };

  const setAuto = async (autoBackup: boolean): Promise<void> => {
    await attempt(call('server.set-options', { id, change: { autoBackup } }).then(options.replace));
  };

  return (
    <main className={page.page}>
      {server.state !== 'stopped' && (
        <p className={classes(page.section, page.dim)} style={{ marginBottom: 14 }}>
          {t('worlds.lockedWhileRunning')}
        </p>
      )}
      <section className={page.section}>
        <div className={page.head}>
          <h2>{t('worlds.title')}</h2>
          <Button icon={Sprout} disabled={locked} onClick={() => setAsking({ kind: 'fresh' })}>
            {t('worlds.fresh')}
          </Button>
          <Menu
            trigger={
              <Button icon={Plus} disabled={locked}>
                {t('worlds.replace')}
              </Button>
            }
            entries={[
              {
                label: t('create.fromZip'),
                icon: FileArchive,
                onSelect: () => void replace('archive'),
              },
              {
                label: t('create.fromFolder'),
                icon: FolderOpen,
                onSelect: () => void replace('folder'),
              },
            ]}
          />
        </div>
        {worlds.error && !worlds.data ? (
          <Failed error={worlds.error} onRetry={() => void worlds.reload()} />
        ) : !worlds.data ? (
          <Loading />
        ) : worlds.data.length === 0 ? (
          <Empty>{t('worlds.none')}</Empty>
        ) : (
          <ul className={page.rows}>
            {worlds.data.map(world => (
              <li
                key={world.name}
                className={classes(page.row, css.world, world.active && css.active)}
              >
                <div className={page.main}>
                  <b data-badge={t('worlds.active')}>{world.name}</b>
                  <span className={page.meta}>
                    {world.version && <span className="num">{world.version}</span>}
                    <span className="num">{formatBytes(world.size)}</span>
                    <span>{t('worlds.changed', { time: format.moment(world.modifiedAt) })}</span>
                    <span>
                      {world.dimensions
                        .map(dimension => t(`dimension.${dimension}`))
                        .join(t('common.listMark'))}
                    </span>
                  </span>
                </div>
                {!world.active && (
                  <div className={page.end}>
                    <Button
                      disabled={locked}
                      onClick={() => setAsking({ kind: 'activate', name: world.name })}
                    >
                      {t('worlds.use')}
                    </Button>
                    <IconButton
                      icon={Trash2}
                      label={t('worlds.remove')}
                      disabled={locked}
                      onClick={() => setAsking({ kind: 'remove-world', name: world.name })}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={page.section}>
        <div className={page.head}>
          <h2>{t('backups.title')}</h2>
          {options.data && (
            <label className={css.toggle}>
              {t('backups.auto')}
              <Switch
                label={t('backups.auto')}
                checked={options.data.autoBackup}
                onChange={value => void setAuto(value)}
              />
            </label>
          )}
          <Button
            tone="primary"
            icon={Archive}
            disabled={busy || !server.hasWorld}
            onClick={() => setAsking({ kind: 'backup' })}
          >
            {t('backups.create')}
          </Button>
          <p>{t('backups.schedule')}</p>
        </div>
        {backups.error && !backups.data ? (
          <Failed error={backups.error} onRetry={() => void backups.reload()} />
        ) : !backups.data ? (
          <Loading />
        ) : backups.data.length === 0 ? (
          <Empty>{t('backups.none')}</Empty>
        ) : (
          <ul className={page.rows}>
            {backups.data.map(backup => (
              <BackupRow key={backup.id} backup={backup} locked={locked} onAsk={setAsking} />
            ))}
          </ul>
        )}
        {usage.data && (
          <p className={classes(css.usage, 'num')}>
            {t('backups.usage', {
              total: formatBytes(usage.data.total),
              automatic: formatBytes(usage.data.automatic),
              limit: formatBytes(usage.data.limit),
              free: formatBytes(usage.data.free),
            })}
          </p>
        )}
      </section>
      {asking?.kind === 'fresh' && <FreshDialog id={id} onClose={close} onDone={worlds.reload} />}
      {asking?.kind === 'backup' && <NoteDialog id={id} onClose={close} />}
      {asking?.kind === 'restore' && (
        <RestoreDialog server={server} backup={asking.backup} onClose={close} />
      )}
      {asking?.kind === 'activate' && (
        <Confirm
          title={t('worlds.useTitle', { name: asking.name })}
          body={t('worlds.useLead')}
          action={t('worlds.use')}
          onClose={close}
          onConfirm={() => call('worlds.activate', { id, name: asking.name })}
        />
      )}
      {asking?.kind === 'remove-world' && (
        <Confirm
          danger
          title={t('worlds.removeTitle', { name: asking.name })}
          body={t('worlds.removeLead')}
          action={t('common.toTrash')}
          onClose={close}
          onConfirm={() => call('worlds.remove', { id, name: asking.name }).then(worlds.reload)}
        />
      )}
      {asking?.kind === 'remove-backup' && (
        <Confirm
          danger
          title={t('backups.removeTitle')}
          body={t('backups.removeLead', { time: format.full(asking.backup.createdAt) })}
          action={t('common.toTrash')}
          onClose={close}
          onConfirm={() => call('backups.remove', { backupId: asking.backup.id })}
        />
      )}
    </main>
  );
};
