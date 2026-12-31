import {
  ArrowUpCircle,
  Download,
  Ellipsis,
  ExternalLink,
  Package,
  Search,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppError, toErrorInfo, type ErrorInfo } from '@shared/errors';
import type { InstalledMod, ModPlanSummary, ModSearchHit, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { formatBytes, useFormat } from '../../lib/format';
import { useBusy, useCall } from '../../lib/hooks';
import { useErrorText, useText } from '../../lib/i18n';
import { attempt, say, showError } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, IconButton, Input, Menu, Segments, Switch } from '../../ui/controls';
import { Confirm } from '../../ui/Confirm';
import { Dialog } from '../../ui/Dialog';
import { Empty, Failed, Loading } from '../../ui/states';
import css from './Mods.module.css';

const SEARCH_DELAY_MS = 350;
const PAGE_SIZE = 20;

const Icon = ({ url }: { url: string | undefined }) =>
  url ? (
    <img className={css.icon} src={url} alt="" loading="lazy" />
  ) : (
    <span className={css.icon}>
      <Package size={20} />
    </span>
  );

const useProjectKind = (server: ServerSummary): 'mod' | 'plugin' =>
  server.kind === 'fabric' ? 'mod' : 'plugin';

const PlanDialog = (props: {
  server: ServerSummary;
  project: ModSearchHit;
  onClose: () => void;
}) => {
  const { server, project, onClose } = props;
  const t = useText();
  const errorText = useErrorText();
  const [plan, setPlan] = useState<ModPlanSummary | null>(null);
  const [error, setError] = useState<ErrorInfo | null>(null);

  useEffect(() => {
    let active = true;
    call('mods.plan', { id: server.id, projectIds: [project.projectId] }).then(
      value => active && setPlan(value),
      (failure: unknown) => active && setError(toErrorInfo(failure)),
    );
    return () => {
      active = false;
    };
  }, [server.id, project.projectId]);

  const install = async (): Promise<void> => {
    onClose();
    if (await attempt(call('mods.install', { id: server.id, projectIds: [project.projectId] })))
      say(t('modsPage.installed', { name: project.title }));
  };

  const blocked = plan !== null && (plan.blockers.length > 0 || plan.conflicts.length > 0);
  return (
    <Dialog
      title={t('modsPage.installTitle', { name: project.title })}
      lead={t('modsPage.installLead')}
      onClose={onClose}
      actions={
        <>
          <Button tone="quiet" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            tone="primary"
            icon={Download}
            disabled={plan === null || blocked || plan.install.length === 0}
            onClick={() => void install()}
          >
            {t('modsPage.install')}
          </Button>
        </>
      }
    >
      {error && <p className={page.bad}>{errorText(error)}</p>}
      {!plan && !error && <Loading />}
      {plan && (
        <ul className={css.plan}>
          {plan.install.map(item => (
            <li key={item.projectId}>
              <span>
                {item.title}
                <span className={page.meta}>
                  {item.dependency && <span>{t('modsPage.dependency')}</span>}
                  {item.clientNeeded && (
                    <span className={page.warn}>{t('modsPage.clientNeeded')}</span>
                  )}
                </span>
              </span>
              <span className={classes(page.dim, 'num')}>{formatBytes(item.size)}</span>
            </li>
          ))}
          {plan.blockers.map(blocker => (
            <li key={blocker.title} className={page.bad}>
              <b>{blocker.title}</b>{' '}
              {t(
                `mods.blocker.${blocker.with && blocker.reason === 'no-version' ? 'no-version-dependency' : blocker.reason}`,
                { with: blocker.with ?? '' },
              )}
            </li>
          ))}
          {plan.conflicts.map(conflict => (
            <li key={conflict} className={page.bad}>
              {conflict}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
};

const SearchTab = ({ server, locked }: { server: ServerSummary; locked: boolean }) => {
  const t = useText();
  const format = useFormat();
  const kind = useProjectKind(server);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{
    query: string;
    hits: ModSearchHit[];
    total: number;
    offset: number;
  } | null>(null);
  const [failure, setFailure] = useState<{ query: string; error: ErrorInfo } | null>(null);
  const state = found?.query === query ? found : null;
  const error = failure?.query === query ? failure.error : null;
  const [chosen, setChosen] = useState<ModSearchHit | null>(null);
  const [busy, run] = useBusy();
  const ticket = useRef(0);
  const working = server.task !== undefined;

  const load = useCallback(
    async (text: string, offset: number): Promise<void> => {
      const current = ++ticket.current;
      setFailure(null);
      try {
        const { hits, total } = await call('mods.search', { id: server.id, query: text, offset });
        if (current !== ticket.current) return;
        setFound(previous => ({
          query: text,
          total,
          offset,
          hits: offset > 0 && previous?.query === text ? [...previous.hits, ...hits] : hits,
        }));
      } catch (reason) {
        if (current === ticket.current) setFailure({ query: text, error: toErrorInfo(reason) });
      }
    },
    [server.id],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(query, 0), query ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [query, load, working]);

  return (
    <>
      <div className={page.head}>
        <div className={css.search}>
          <Search size={16} />
          <Input
            autoFocus
            value={query}
            placeholder={t(kind === 'mod' ? 'modsPage.searchMods' : 'modsPage.searchPlugins', {
              version: server.version,
            })}
            aria-label={t('modsPage.search')}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
      </div>
      {error ? (
        <Failed error={error} onRetry={() => void load(query, 0)} />
      ) : !state ? (
        <Loading />
      ) : state.hits.length === 0 ? (
        <Empty>{t('modsPage.noResult', { version: server.version })}</Empty>
      ) : (
        <ul className={page.rows}>
          {state.hits.map(hit => (
            <li key={hit.projectId} className={classes(page.row, css.item)}>
              <Icon url={hit.iconUrl} />
              <div className={page.main}>
                <b>{hit.title}</b>
                <span className={css.summary}>{hit.summary}</span>
                <span className={page.meta}>
                  <span>{hit.author}</span>
                  <span>{t('modsPage.downloads', { count: format.compact(hit.downloads) })}</span>
                  {hit.clientNeeded && (
                    <span className={page.warn}>{t('modsPage.clientNeeded')}</span>
                  )}
                </span>
              </div>
              <div className={page.end}>
                <IconButton
                  icon={ExternalLink}
                  label={t('modsPage.openPage')}
                  onClick={() => void attempt(call('app.open-project', { slug: hit.slug, kind }))}
                />
                <Button disabled={locked || hit.installed} onClick={() => setChosen(hit)}>
                  {t(hit.installed ? 'modsPage.alreadyInstalled' : 'modsPage.install')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {state && state.offset + PAGE_SIZE < state.total && !error && (
        <div className={css.more}>
          <Button busy={busy} onClick={() => void run(() => load(query, state.offset + PAGE_SIZE))}>
            {t('common.loadMore')}
          </Button>
        </div>
      )}
      {chosen && <PlanDialog server={server} project={chosen} onClose={() => setChosen(null)} />}
    </>
  );
};

const InstalledTab = (props: {
  server: ServerSummary;
  locked: boolean;
  mods: InstalledMod[];
  reload: () => Promise<void>;
  onFind: () => void;
}) => {
  const { server, locked, mods, reload, onFind } = props;
  const t = useText();
  const { id } = server;
  const kind = useProjectKind(server);
  const [updates, setUpdates] = useState<Map<string, string> | null>(null);
  const [unknown, setUnknown] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<{
    file: string;
    name: string;
    blocked?: ErrorInfo;
  } | null>(null);
  const [disabling, setDisabling] = useState<{ file: string; error: ErrorInfo } | null>(null);
  const [busy, run] = useBusy();
  const errorText = useErrorText();

  const check = (): Promise<void> =>
    run(async () => {
      try {
        const checked = await call('mods.updates', { id });
        const found = checked.flatMap(({ file, update }): [string, string][] =>
          update ? [[file, update.version]] : [],
        );
        const unchecked = checked.filter(mod => mod.updateUnknown);
        setUpdates(new Map(found));
        setUnknown(new Set(unchecked.map(mod => mod.file)));
        if (found.length > 0) return;
        say(
          unchecked.length === 0
            ? t('modsPage.upToDate')
            : t('modsPage.updatesUnknown', {
                count: unchecked.length,
                names: unchecked.map(mod => mod.name).join(t('common.listMark')),
              }),
        );
      } catch (error) {
        showError(error);
      }
    });

  const update = async (files: string[]): Promise<void> => {
    if (await attempt(call('mods.update', { id, files }))) say(t('modsPage.updated'));
    setUpdates(null);
    await reload();
  };

  const toggle = async (file: string, enabled: boolean, force = false): Promise<void> => {
    try {
      await call('mods.enable', { id, file, enabled, force });
      setDisabling(null);
    } catch (error) {
      const info = toErrorInfo(error);
      if (info.code === 'mod-needed-by' && !force) setDisabling({ file, error: info });
      else showError(error);
    }
    await reload();
  };

  const remove = async (): Promise<void> => {
    if (!removing) return;
    try {
      await call('mods.remove', {
        id,
        files: [removing.file],
        force: removing.blocked !== undefined,
      });
      setRemoving(null);
      setUpdates(null);
    } catch (error) {
      const info = toErrorInfo(error);
      if (info.code !== 'mod-needed-by') throw error;
      setRemoving({ ...removing, blocked: info });
      throw new AppError('cancelled');
    }
    await reload();
  };

  const share = async (format: 'text' | 'mrpack'): Promise<void> => {
    try {
      const { saved, unresolved } = await call('mods.export', { id, format });
      if (!saved) return;
      say(
        unresolved.length > 0
          ? t('modsPage.exportedPartly', { names: unresolved.join(', ') })
          : t('modsPage.exported'),
      );
    } catch (error) {
      const info = toErrorInfo(error);
      if (info.code === 'mod-client-none') say(errorText(info));
      else showError(error);
    }
  };

  if (mods.length === 0) {
    return (
      <Empty>
        <p>{t(kind === 'mod' ? 'modsPage.noMods' : 'modsPage.noPlugins')}</p>
        <Button tone="primary" icon={Search} onClick={onFind}>
          {t('modsPage.find')}
        </Button>
      </Empty>
    );
  }

  return (
    <>
      <div className={page.head}>
        <span className={page.dim} style={{ marginRight: 'auto' }}>
          {t('modsPage.count', { count: mods.length })}
        </span>
        <Menu
          trigger={<Button icon={Share2}>{t('modsPage.share')}</Button>}
          entries={[
            { label: t('modsPage.shareText'), icon: Users, onSelect: () => void share('text') },
            { label: t('modsPage.sharePack'), icon: Package, onSelect: () => void share('mrpack') },
          ]}
        />
        {updates && updates.size > 0 ? (
          <Button
            tone="primary"
            icon={ArrowUpCircle}
            disabled={locked}
            onClick={() => void update([...updates.keys()])}
          >
            {t('modsPage.updateAll', { count: updates.size })}
          </Button>
        ) : (
          <Button icon={ArrowUpCircle} busy={busy} onClick={() => void check()}>
            {t('modsPage.checkUpdates')}
          </Button>
        )}
      </div>
      <ul className={page.rows}>
        {mods.map(mod => (
          <li key={mod.file} className={classes(page.row, css.item, !mod.enabled && css.off)}>
            <Icon url={mod.iconUrl} />
            <div className={page.main}>
              <b>{mod.name}</b>
              <span className={page.meta}>
                <span className="num">{mod.version}</span>
                {!mod.enabled && <span>{t('modsPage.disabled')}</span>}
                {mod.clientNeeded && (
                  <span className={page.warn}>{t('modsPage.clientNeeded')}</span>
                )}
                {mod.problem && (
                  <span className={page.bad}>
                    {t(`mods.problem.${mod.problem}`, { missing: mod.missing?.join(', ') ?? '' })}
                  </span>
                )}
                {unknown.has(mod.file) && <span>{t('modsPage.updateUnknown')}</span>}
                {updates?.has(mod.file) && (
                  <span className={page.good}>
                    {t('modsPage.newVersion', { version: updates.get(mod.file) ?? '' })}
                  </span>
                )}
              </span>
            </div>
            <div className={page.end}>
              {updates?.has(mod.file) && (
                <Button disabled={locked} onClick={() => void update([mod.file])}>
                  {t('modsPage.update')}
                </Button>
              )}
              <Switch
                label={t('modsPage.enable', { name: mod.name })}
                checked={mod.enabled}
                disabled={locked}
                onChange={enabled => void toggle(mod.file, enabled)}
              />
              <Menu
                trigger={<IconButton icon={Ellipsis} label={t('common.more')} />}
                entries={[
                  ...(mod.slug
                    ? [
                        {
                          label: t('modsPage.openPage'),
                          icon: ExternalLink,
                          onSelect: () =>
                            void attempt(call('app.open-project', { slug: mod.slug ?? '', kind })),
                        },
                      ]
                    : []),
                  {
                    label: t('common.toTrash'),
                    icon: Trash2,
                    danger: true,
                    disabled: locked,
                    onSelect: () => setRemoving({ file: mod.file, name: mod.name }),
                  },
                ]}
              />
            </div>
          </li>
        ))}
      </ul>
      {disabling && (
        <Confirm
          danger
          title={t('modsPage.disableAnyway')}
          body={errorText(disabling.error)}
          action={t('modsPage.disable')}
          onClose={() => setDisabling(null)}
          onConfirm={() => toggle(disabling.file, false, true)}
        />
      )}
      {removing && (
        <Confirm
          key={String(removing.blocked !== undefined)}
          danger
          title={t('modsPage.removeTitle', { name: removing.name })}
          body={removing.blocked ? errorText(removing.blocked) : t('modsPage.removeLead')}
          action={t(removing.blocked ? 'modsPage.removeAnyway' : 'common.toTrash')}
          onClose={() => setRemoving(null)}
          onConfirm={remove}
        />
      )}
    </>
  );
};

export const Mods = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const { id } = server;
  const errorText = useErrorText();
  const quick = useCall('mods.list', { id, lookUp: false });
  const full = useCall('mods.list', { id, lookUp: true }, String(server.task !== undefined));
  const [view, setView] = useState<'installed' | 'search'>('installed');
  const data = full.data ?? quick.data;
  const locked = server.state !== 'stopped' || server.task !== undefined;
  const reload = async (): Promise<void> => {
    await full.reload();
  };

  return (
    <main className={page.page}>
      <section className={page.section}>
        <div className={page.head}>
          <h2>{t(server.kind === 'fabric' ? 'tab.mods' : 'tab.plugins')}</h2>
          <Segments
            label={t('modsPage.view')}
            value={view}
            onChange={setView}
            options={[
              { value: 'installed', label: t('modsPage.installedTab') },
              { value: 'search', label: t('modsPage.find') },
            ]}
          />
          {view === 'installed' && full.error && quick.data && (
            <p className={page.warn}>{errorText(full.error)}</p>
          )}
          {server.state !== 'stopped' && <p>{t('modsPage.lockedWhileRunning')}</p>}
        </div>
        {view === 'search' ? (
          <SearchTab server={server} locked={locked} />
        ) : full.error && !quick.data ? (
          <Failed error={full.error} onRetry={() => void full.reload()} />
        ) : data ? (
          <InstalledTab
            server={server}
            locked={locked}
            mods={data.mods}
            reload={reload}
            onFind={() => setView('search')}
          />
        ) : quick.error ? (
          <Failed error={quick.error} onRetry={() => void quick.reload()} />
        ) : (
          <Loading />
        )}
      </section>
    </main>
  );
};
