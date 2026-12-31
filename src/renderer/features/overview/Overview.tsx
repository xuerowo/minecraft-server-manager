import {
  Copy,
  Ellipsis,
  FolderOpen,
  Play,
  RotateCw,
  ScrollText,
  Skull,
  Square,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { toErrorInfo, type ErrorInfo } from '@shared/errors';
import type { NetworkStatus, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { formatMemory, useFormat } from '../../lib/format';
import { useBusy, useCall, useNow, useStamp } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, openDialog, say, selectTab, useStore } from '../../lib/store';
import { Button, Menu, type MenuEntry } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import { Chart } from './Chart';
import { eventText } from './eventText';
import { FirewallNotice, LastExitNotice, StartProblem, TaskPanel } from './Notices';
import css from './Overview.module.css';

const LONG_NAME = 12;
const VISIBLE_EVENTS = 4;
const SMOOTH_TICK_MS = 50;
const NO_ITEMS: never[] = [];

export const bestAddress = (status: NetworkStatus | undefined): string | undefined => {
  if (!status) return undefined;
  if (status.tunnel.address) return status.tunnel.address;
  const wanted =
    status.reachability?.verdict === 'reachable' ? ['public', 'vpn', 'lan'] : ['vpn', 'lan'];
  const [found] = wanted.flatMap(kind => status.addresses.filter(address => address.kind === kind));
  return found && `${found.host}:${found.port}`;
};

export const copyText = async (text: string, message: string): Promise<void> => {
  if (await attempt(navigator.clipboard.writeText(text))) say(message);
};

const StatusLine = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  const now = useNow(1_000);
  const mode = t('overview.mode', {
    gamemode: t(`gamemode.${gamemodeOf(server.gamemode)}`),
    difficulty: t(`difficulty.${difficultyOf(server.difficulty)}`),
  });
  return (
    <p className={css.status}>
      {server.state === 'running' && server.readyAt ? (
        <b className="num">
          {t('overview.runningFor', { duration: format.duration(now - server.readyAt) })}
        </b>
      ) : server.state === 'stopped' ? (
        server.lastPlayed && (
          <span>{t('overview.lastPlayed', { time: format.ago(server.lastPlayed) })}</span>
        )
      ) : (
        <b>{t(`state.${server.state}`)}</b>
      )}
      <span>
        {t('overview.software', { kind: t(`kind.${server.kind}`), version: server.version })}
      </span>
      <span>{mode}</span>
    </p>
  );
};

const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'] as const;
const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'] as const;

const gamemodeOf = (value: string) =>
  GAMEMODES.find((name, index) => name === value || String(index) === value) ?? 'survival';
const difficultyOf = (value: string) =>
  DIFFICULTIES.find((name, index) => name === value || String(index) === value) ?? 'easy';

const Panels = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  const events = useStore(state => state.events[server.id]) ?? NO_ITEMS;
  const samples = useStore(state => state.samples[server.id]) ?? NO_ITEMS;
  const stamp = useStamp(server.id);
  const metrics = useCall('server.metrics', { id: server.id }, server.state);
  const backups = useCall('backups.list', { id: server.id }, stamp);
  const recent = events.slice(-VISIBLE_EVENTS).reverse();
  const running = server.state !== 'stopped';
  const newest = backups.data?.[0];
  const memoryLimit = metrics.data?.memoryLimit ?? 0;
  const ticks = samples.flatMap(({ at, tick }) =>
    tick === undefined ? [] : [{ at, value: tick }],
  );
  const tick = ticks.at(-1)?.value;

  return (
    <div className={css.panels}>
      <section>
        <h2>{t('overview.recent')}</h2>
        {recent.length === 0 ? (
          <p className={css.dim}>{t('overview.noEvents')}</p>
        ) : (
          <ul className={css.events}>
            {recent.map(event => (
              <li key={`${event.at}${event.kind}`}>
                <time className="num">{format.moment(event.at)}</time>
                <span title={eventText(t, event)}>{eventText(t, event)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {running ? (
        <>
          <Chart
            title={t('metric.memory')}
            points={samples.map(({ at, memory }) => ({ at, value: memory }))}
            ceiling={Math.max(memoryLimit * 1.15, ...samples.map(({ memory }) => memory))}
            show={formatMemory}
            note={t('metric.limit', { value: formatMemory(memoryLimit) })}
            waiting={t('metric.waiting')}
          />
          <Chart
            title={t('metric.cpu')}
            points={samples.map(({ at, cpu }) => ({ at, value: cpu * 100 }))}
            ceiling={Math.max(25, ...samples.map(({ cpu }) => cpu * 100))}
            show={value => `${value.toFixed(value < 10 ? 1 : 0)}%`}
            waiting={t('metric.waiting')}
          />
          {metrics.data?.tickSource === 'command' && (
            <Chart
              title={t('metric.tick')}
              points={ticks}
              ceiling={Math.max(SMOOTH_TICK_MS, ...ticks.map(({ value }) => value))}
              show={value => `${value.toFixed(1)} ms`}
              {...(tick === undefined
                ? {}
                : { note: t(tick <= SMOOTH_TICK_MS ? 'metric.smooth' : 'metric.lagging') })}
              waiting={t('metric.waiting')}
            />
          )}
        </>
      ) : (
        <section>
          <h2>{t('overview.latestBackup')}</h2>
          {newest ? (
            <p className={css.fact}>{format.moment(newest.createdAt)}</p>
          ) : (
            <p className={css.dim}>
              {backups.loading ? t('common.loading') : t('overview.noBackup')}
            </p>
          )}
          <Button tone="glass" onClick={() => selectTab('worlds')}>
            {t('overview.manageBackups')}
          </Button>
        </section>
      )}
    </div>
  );
};

const EulaDialog = ({
  server,
  onClose,
  onAccept,
}: {
  server: ServerSummary;
  onClose: () => void;
  onAccept: () => void;
}) => {
  const t = useText();
  return (
    <Dialog
      title={t('eula.title')}
      lead={t('eula.lead', { name: server.name })}
      onClose={onClose}
      actions={
        <>
          <Button tone="quiet" onClick={() => void attempt(call('app.open', { target: 'eula' }))}>
            {t('eula.read')}
          </Button>
          <Button tone="primary" onClick={onAccept}>
            {t('eula.accept')}
          </Button>
        </>
      }
    />
  );
};

export const Overview = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const [problem, setProblem] = useState<{ error: ErrorInfo; at: string } | null>(null);
  const [askEula, setAskEula] = useState(false);
  const [busy, run] = useBusy();
  const network = useCall('network.status', { id: server.id }, useStamp(server.id));
  const address = bestAddress(network.data);
  const { id, state, task } = server;

  const at = `${state}${task?.kind ?? ''}`;

  const start = (): Promise<void> =>
    run(async () => {
      setProblem(null);
      try {
        await call('server.start', { id });
      } catch (error) {
        const info = toErrorInfo(error);
        if (info.code === 'eula-required') setAskEula(true);
        else if (info.code !== 'cancelled') setProblem({ error: info, at });
      }
    });

  const acceptEula = async (): Promise<void> => {
    setAskEula(false);
    if (await attempt(call('server.accept-eula', { id }))) await start();
  };

  const more: MenuEntry[] = [
    {
      label: t('overview.folder'),
      icon: FolderOpen,
      onSelect: () => void attempt(call('server.reveal', { id })),
    },
    {
      label: t('overview.logFile'),
      icon: ScrollText,
      onSelect: () => void attempt(call('server.reveal', { id, file: 'log' })),
    },
    ...(state === 'stopped'
      ? []
      : ([
          'separator',
          {
            label: t('overview.force'),
            icon: Skull,
            danger: true,
            onSelect: () => openDialog({ kind: 'stop-slow', id }),
          },
        ] satisfies MenuEntry[])),
  ];

  return (
    <main className={css.overview}>
      {problem?.at === at ? (
        <StartProblem server={server} error={problem.error} />
      ) : (
        !task && <LastExitNotice server={server} />
      )}
      {state === 'running' && network.data?.firewallBlocked && <FirewallNotice />}
      <header>
        <h1 className={css.title} data-long={server.name.length > LONG_NAME}>
          {server.name}
        </h1>
        <StatusLine server={server} />
      </header>
      {task ? (
        <TaskPanel task={task} />
      ) : (
        <div className={css.actions}>
          {state === 'stopped' ? (
            <Button tone="primary" large icon={Play} busy={busy} onClick={() => void start()}>
              {t('overview.start')}
            </Button>
          ) : (
            <Button
              tone="primary"
              large
              icon={Square}
              busy={state === 'stopping'}
              onClick={() => void attempt(call('server.stop', { id }))}
            >
              {t(state === 'stopping' ? 'state.stopping' : 'overview.stop')}
            </Button>
          )}
          {state === 'running' && (
            <Button
              tone="glass"
              large
              icon={RotateCw}
              onClick={() => void attempt(call('server.restart', { id }))}
            >
              {t('overview.restart')}
            </Button>
          )}
          <Menu
            entries={more}
            trigger={
              <Button
                tone="glass"
                large
                icon={Ellipsis}
                aria-label={t('common.more')}
                title={t('common.more')}
              />
            }
          />
          {server.restartNeeded && <span className={css.dim}>{t('overview.restartNeeded')}</span>}
          <div className={css.address}>
            <button type="button" onClick={() => openDialog({ kind: 'connect', id })}>
              <Users size={17} />
              <span>{t('overview.invite')}</span>
              <span className="num" style={{ color: 'var(--text)', fontWeight: 600 }}>
                {address}
              </span>
            </button>
            {address && (
              <button
                type="button"
                aria-label={t('overview.copyAddress')}
                title={t('overview.copyAddress')}
                onClick={() => void copyText(address, t('overview.copied'))}
              >
                <Copy size={16} />
              </button>
            )}
          </div>
        </div>
      )}
      <Panels server={server} />
      {askEula && (
        <EulaDialog
          server={server}
          onClose={() => setAskEula(false)}
          onAccept={() => void acceptEula()}
        />
      )}
    </main>
  );
};
