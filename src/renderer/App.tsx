import { RotateCw } from 'lucide-react';
import { Tabs } from 'radix-ui';
import { useEffect, useState } from 'react';
import type { ServerSummary } from '@shared/types';
import { AppSettingsDialog } from './features/app/AppSettingsDialog';
import css from './features/app/App.module.css';
import { CloseHintDialog, QuittingCurtain, StopDialog } from './features/app/lifecycle';
import { ConnectDialog } from './features/connect/ConnectDialog';
import { Console } from './features/console/Console';
import { CreateDialog } from './features/create/CreateDialog';
import { DropZone } from './features/create/DropZone';
import { ImportDialog, ReplaceWorldDialog } from './features/create/ImportDialog';
import { Mods } from './features/mods/Mods';
import { Overview } from './features/overview/Overview';
import { TaskPanel } from './features/overview/Notices';
import { Players } from './features/players/Players';
import { ServerSettings } from './features/settings/ServerSettings';
import { UpgradeDialog } from './features/settings/UpgradeDialog';
import { Sidebar } from './features/Sidebar';
import { Stage } from './features/stage/Stage';
import { Worlds } from './features/worlds/Worlds';
import { useSelected } from './lib/hooks';
import { applyLanguage, useErrorText, useLanguage, useText } from './lib/i18n';
import {
  closeDialog,
  hasMods,
  openDialog,
  rescan,
  selectTab,
  settleSlowStop,
  useStore,
  type Tab,
} from './lib/store';
import { Button, classes } from './ui/controls';
import { Toasts } from './ui/Toasts';

const Pages = ({ tab, server }: { tab: Tab; server: ServerSummary }) => {
  switch (tab) {
    case 'overview':
      return <Overview key={server.id} server={server} />;
    case 'console':
      return <Console key={server.id} server={server} />;
    case 'players':
      return <Players key={server.id} server={server} />;
    case 'worlds':
      return <Worlds key={server.id} server={server} />;
    case 'mods':
      return <Mods key={server.id} server={server} />;
    case 'settings':
      return <ServerSettings key={server.id} server={server} />;
  }
};

const TabBar = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const unsaved = useStore(state => Object.keys(state.drafts[server.id] ?? {}).length > 0);
  const tabs: Tab[] = [
    'overview',
    'console',
    'players',
    'worlds',
    ...(hasMods(server) ? (['mods'] as const) : []),
    'settings',
  ];
  return (
    <Tabs.List className={css.tabs} aria-label={server.name}>
      {tabs.map(value => (
        <Tabs.Trigger key={value} value={value}>
          {t(value === 'mods' && server.kind === 'paper' ? 'tab.plugins' : `tab.${value}`)}
          {value === 'settings' && unsaved && (
            <i className={css.unsaved} role="img" aria-label={t('settings.hasDraft')} />
          )}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  );
};

const Dialogs = () => {
  const dialog = useStore(state => state.dialog);
  const servers = useStore(state => state.servers);
  const slow = useStore(state => state.servers[state.slowStops[0] ?? '']);
  if (slow) return <StopDialog overdue server={slow} onClose={() => settleSlowStop(slow.id)} />;
  if (!dialog) return null;
  const server = 'id' in dialog ? servers[dialog.id] : undefined;
  switch (dialog.kind) {
    case 'create':
      return <CreateDialog />;
    case 'import':
      return <ImportDialog key={dialog.path} path={dialog.path} />;
    case 'replace-world':
      return server ? (
        <ReplaceWorldDialog key={dialog.path} server={server} path={dialog.path} />
      ) : null;
    case 'connect':
      return server ? <ConnectDialog server={server} /> : null;
    case 'upgrade':
      return server ? <UpgradeDialog server={server} /> : null;
    case 'app-settings':
      return <AppSettingsDialog />;
    case 'close-hint':
      return <CloseHintDialog />;
    case 'force-stop':
      return server ? <StopDialog overdue={false} server={server} onClose={closeDialog} /> : null;
  }
};

const Creating = () => {
  const tasks = useStore(state => state.tasks);
  const pending = Object.values(tasks).filter(
    task => task.serverId === undefined && (task.kind === 'create' || task.kind === 'import'),
  );
  if (pending.length === 0) return null;
  return (
    <div className={css.creating}>
      {pending.map(task => (
        <TaskPanel key={task.id} task={task} />
      ))}
    </div>
  );
};

const Welcome = () => {
  const t = useText();
  const errorText = useErrorText();
  const problem = useStore(state => state.problem);
  if (problem) {
    return (
      <main className={css.welcome} role="alert">
        <h1>{t('welcome.unreadable')}</h1>
        <p>{errorText(problem)}</p>
        <Button tone="primary" large icon={RotateCw} onClick={() => void rescan()}>
          {t('common.retry')}
        </Button>
        <Button tone="glass" onClick={() => openDialog({ kind: 'app-settings' })}>
          {t('appSettings.title')}
        </Button>
      </main>
    );
  }
  return (
    <main className={css.welcome}>
      <span>{t('app.tagline')}</span>
      <h1>{t('welcome.title')}</h1>
      <p>{t('welcome.lead')}</p>
      <Button tone="primary" large onClick={() => openDialog({ kind: 'create' })}>
        {t('create.title')}
      </Button>
      <Button tone="glass" onClick={() => openDialog({ kind: 'app-settings' })}>
        {t('welcome.existing')}
      </Button>
    </main>
  );
};

export const App = () => {
  const ready = useStore(state => state.ready);
  const quitting = useStore(state => state.quitting);
  const tab = useStore(state => state.tab);
  const server = useSelected();
  const language = useLanguage();
  const [exploredId, setExploredId] = useState<string | null>(null);
  const exploring = server !== undefined && tab === 'overview' && exploredId === server.id;
  const solid = tab !== 'overview' && server !== undefined;

  useEffect(() => applyLanguage(language), [language]);
  useEffect(() => {
    document.body.style.setProperty('--accent', server?.cover.accent ?? '#a9d36b');
  }, [server?.cover.accent]);

  return (
    <div className={classes(css.shell, solid && css.solid)}>
      <Stage
        server={server}
        solid={solid}
        exploring={exploring}
        onExplore={active => setExploredId(active && server ? server.id : null)}
      />
      <div className={css.dragbar} />
      <Sidebar />
      {server && !exploring && (
        <Tabs.Root value={tab} onValueChange={value => selectTab(value as Tab)}>
          <TabBar server={server} />
          <Tabs.Content value={tab} tabIndex={-1} className={css.page}>
            <Pages tab={tab} server={server} />
          </Tabs.Content>
        </Tabs.Root>
      )}
      {ready && !server && <Welcome />}
      <Creating />
      <Dialogs />
      <DropZone />
      <Toasts />
      {quitting && <QuittingCurtain />}
    </div>
  );
};
