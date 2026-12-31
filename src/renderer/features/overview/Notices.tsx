import { CircleAlert, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ErrorInfo } from '@shared/errors';
import type { ServerSummary, TaskProgress } from '@shared/types';
import { call } from '../../lib/api';
import { formatBytes, useFormat } from '../../lib/format';
import { useErrorText, useText } from '../../lib/i18n';
import { attempt, openDialog, selectTab } from '../../lib/store';
import { Button, classes, ProgressBar } from '../../ui/controls';
import css from './Overview.module.css';

const Notice = (props: { title: string; body: ReactNode; bad?: boolean; children?: ReactNode }) => {
  const Icon = props.bad ? CircleAlert : TriangleAlert;
  return (
    <section className={classes(css.notice, props.bad && css.bad)} role="alert">
      <Icon size={19} />
      <h2>{props.title}</h2>
      <div>{props.body}</div>
      {props.children && <div className={css.noticeActions}>{props.children}</div>}
    </section>
  );
};

export const StartProblem = ({ server, error }: { server: ServerSummary; error: ErrorInfo }) => {
  const t = useText();
  const errorText = useErrorText();
  return (
    <Notice bad title={t('overview.cannotStart')} body={<p>{errorText(error)}</p>}>
      {error.code === 'world-newer-than-server' && (
        <Button onClick={() => openDialog({ kind: 'upgrade', id: server.id })}>
          {t('overview.matchVersion')}
        </Button>
      )}
      {[
        'port-in-use',
        'port-shared',
        'java-unavailable',
        'memory-invalid',
        'launch-script-invalid',
      ].includes(error.code) && (
        <Button onClick={() => selectTab('settings')}>{t('overview.openSettings')}</Button>
      )}
    </Notice>
  );
};

export const LastExitNotice = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  const [showExcerpt, setShowExcerpt] = useState(false);
  const { lastExit } = server;
  if (!lastExit) return null;
  const dismiss = (
    <Button
      tone="quiet"
      onClick={() => void attempt(call('server.dismiss-exit', { id: server.id }))}
    >
      {t('common.gotIt')}
    </Button>
  );
  if (lastExit.outcome === 'manager-lost') {
    return (
      <Notice
        title={t('overview.managerLost')}
        body={<p>{t('overview.managerLostBody', { time: format.moment(lastExit.at) })}</p>}
      >
        {dismiss}
      </Notice>
    );
  }
  if (lastExit.outcome === 'interrupted') {
    return (
      <Notice title={t('overview.interrupted')} body={<p>{t('overview.interruptedBody')}</p>}>
        <Button onClick={() => selectTab('worlds')}>{t('overview.manageBackups')}</Button>
        {dismiss}
      </Notice>
    );
  }
  if (server.state !== 'stopped' || lastExit.outcome !== 'crashed' || !lastExit.diagnosis)
    return null;
  const { cause, params, excerpt } = lastExit.diagnosis;
  return (
    <Notice
      bad
      title={t(`diagnosis.${cause}.title`, params)}
      body={
        <>
          <p>{t(`diagnosis.${cause}.what`, params)}</p>
          <p>{t(`diagnosis.${cause}.next`, params)}</p>
          {lastExit.restartsExhausted && <p>{t('overview.restartsExhausted')}</p>}
          {showExcerpt && (
            <pre className={classes(css.excerpt, 'selectable')}>{excerpt.join('\n')}</pre>
          )}
        </>
      }
    >
      {excerpt.length > 0 && !showExcerpt && (
        <Button onClick={() => setShowExcerpt(true)}>{t('overview.showExcerpt')}</Button>
      )}
      <Button onClick={() => selectTab('console')}>{t('overview.openConsole')}</Button>
      {dismiss}
    </Notice>
  );
};

export const BackupProblem = ({ error }: { error: ErrorInfo }) => {
  const t = useText();
  const errorText = useErrorText();
  return (
    <Notice title={t('overview.backupFailed')} body={<p>{errorText(error)}</p>}>
      <Button onClick={() => selectTab('worlds')}>{t('overview.manageBackups')}</Button>
    </Notice>
  );
};

export const FirewallNotice = () => {
  const t = useText();
  return (
    <Notice title={t('network.blocked.title')} body={<p>{t('network.blocked.body')}</p>}>
      <Button onClick={() => void attempt(call('app.open', { target: 'firewall' }))}>
        {t('network.blocked.action')}
      </Button>
    </Notice>
  );
};

export const TaskPanel = ({ task }: { task: TaskProgress }) => {
  const t = useText();
  const stage = t(`stage.${task.stage}`);
  const { name } = task;
  return (
    <div className={css.task} role="status">
      <p>
        <b>{name ?? stage}</b>
        {name && <span>{stage}</span>}
        {task.bytes?.total !== undefined && task.bytes.total > 0 && (
          <span className="num">
            {formatBytes(task.bytes.done)} / {formatBytes(task.bytes.total)}
          </span>
        )}
      </p>
      {task.cancellable ? (
        <Button
          tone="glass"
          aria-label={name && t('common.cancelNamed', { name })}
          onClick={() => void attempt(call('tasks.cancel', { id: task.id }))}
        >
          {t('common.cancel')}
        </Button>
      ) : (
        <span />
      )}
      <ProgressBar fraction={task.fraction} label={name ? `${name} ${stage}` : stage} />
    </div>
  );
};
