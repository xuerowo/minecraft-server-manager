import { Plus, Settings } from 'lucide-react';
import type { ServerSummary } from '@shared/types';
import { useFormat } from '../lib/format';
import { useText } from '../lib/i18n';
import { openDialog, selectServer, useStore } from '../lib/store';
import { classes, IconButton, ProgressBar } from '../ui/controls';
import { Mark } from '../ui/Mark';
import css from './Sidebar.module.css';

const ServerNote = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  if (server.state === 'running') {
    return (
      <span className={css.live}>{t('sidebar.running', { count: server.players.length })}</span>
    );
  }
  if (server.state !== 'stopped')
    return <span className={css.live}>{t(`state.${server.state}`)}</span>;
  if (server.lastExit?.outcome === 'crashed')
    return <span className={css.trouble}>{t('sidebar.crashed')}</span>;
  return (
    <>
      <span className="num">{server.version || t(`kind.${server.kind}`)}</span>
      {server.lastPlayed && <span>{format.ago(server.lastPlayed)}</span>}
    </>
  );
};

const ServerItem = ({ server, current }: { server: ServerSummary; current: boolean }) => {
  const t = useText();
  const { cover } = server;
  return (
    <button
      type="button"
      className={css.server}
      aria-current={current}
      title={server.name}
      onClick={() => selectServer(server.id)}
    >
      <span
        className={classes(
          css.thumb,
          server.state !== 'running' && css.asleep,
          cover.veiled && css.veiled,
        )}
      >
        {cover.url && <img src={`${cover.url}&small`} alt="" draggable={false} />}
        {server.task && (
          <span className={css.busy}>
            <ProgressBar fraction={server.task.fraction} label={t(`task.${server.task.kind}`)} />
          </span>
        )}
      </span>
      <span className={css.words}>
        <span className={css.name}>{server.name}</span>
        <span className={css.note}>
          {server.task ? (
            <span>{t(`task.${server.task.kind}`)}</span>
          ) : (
            <ServerNote server={server} />
          )}
        </span>
      </span>
    </button>
  );
};

export const Sidebar = () => {
  const t = useText();
  const order = useStore(state => state.order);
  const servers = useStore(state => state.servers);
  const selected = useStore(state => state.selected);
  return (
    <aside className={css.sidebar}>
      <div className={css.brand}>
        <Mark size={20} />
        <span className={css.words}>{t('app.name')}</span>
      </div>
      <nav className={css.list} aria-label={t('sidebar.label')}>
        {order.map(id => {
          const server = servers[id];
          return server && <ServerItem key={id} server={server} current={id === selected} />;
        })}
      </nav>
      <div className={css.foot}>
        <button
          type="button"
          className={css.add}
          title={t('sidebar.add')}
          onClick={() => openDialog({ kind: 'create' })}
        >
          <Plus size={18} />
          <span className={css.words}>{t('sidebar.add')}</span>
        </button>
        <IconButton
          icon={Settings}
          label={t('appSettings.title')}
          onClick={() => openDialog({ kind: 'app-settings' })}
        />
      </div>
    </aside>
  );
};
