import { create } from 'zustand';
import { toErrorInfo, type ErrorInfo } from '@shared/errors';
import type {
  AppStatus,
  ConsoleLine,
  MetricSample,
  ServerEvent,
  ServerSummary,
  TaskProgress,
} from '@shared/types';
import { call, forgetAnswers, keepAnswer } from './api';

const LINE_LIMIT = 5_000;
const SAMPLE_LIMIT = 720;
const EVENT_LIMIT = 200;
const COMMAND_LIMIT = 100;
const TOAST_MS = 7_000;

export type Tab = 'overview' | 'console' | 'players' | 'worlds' | 'mods' | 'settings';

export type Dialog =
  | { kind: 'create' }
  | { kind: 'import'; path: string }
  | { kind: 'replace-world'; id: string; path: string }
  | { kind: 'connect'; id: string }
  | { kind: 'upgrade'; id: string }
  | { kind: 'app-settings' }
  | { kind: 'close-hint' }
  | { kind: 'force-stop'; id: string };

export type Toast = { key: number; tone: 'info' | 'error' } & (
  { error: ErrorInfo } | { text: string }
);

interface State {
  ready: boolean;
  status: AppStatus | null;
  servers: Record<string, ServerSummary>;
  order: string[];
  selected: string | null;
  tab: Tab;
  dialog: Dialog | null;
  tasks: Record<string, TaskProgress>;
  lines: Record<string, ConsoleLine[]>;
  samples: Record<string, MetricSample[]>;
  events: Record<string, ServerEvent[]>;
  stamps: Record<string, number>;
  drafts: Record<string, Record<string, unknown>>;
  commands: Record<string, string[]>;
  backupChanges: number;
  slowStops: string[];
  toasts: Toast[];
  problem: ErrorInfo | null;
  quitting: boolean;
}

export const useStore = create<State>()(() => ({
  ready: false,
  status: null,
  servers: {},
  order: [],
  selected: null,
  tab: 'overview',
  dialog: null,
  tasks: {},
  lines: {},
  samples: {},
  events: {},
  stamps: {},
  drafts: {},
  commands: {},
  backupChanges: 0,
  slowStops: [],
  toasts: [],
  problem: null,
  quitting: false,
}));

const { setState: set, getState: get } = useStore;

let toastKey = 0;

const addToast = (
  toast:
    | Omit<Extract<Toast, { error: ErrorInfo }>, 'key'>
    | Omit<Extract<Toast, { text: string }>, 'key'>,
): void => {
  const key = ++toastKey;
  set(state => ({ toasts: [...state.toasts.slice(-3), { ...toast, key }] }));
  setTimeout(() => dismissToast(key), TOAST_MS);
};

export const dismissToast = (key: number): void =>
  set(state => ({ toasts: state.toasts.filter(toast => toast.key !== key) }));

export const say = (text: string): void => addToast({ tone: 'info', text });

export const showError = (error: unknown): void => {
  const info = toErrorInfo(error);
  if (info.code !== 'cancelled') addToast({ tone: 'error', error: info });
};

export const attempt = async (work: Promise<unknown>): Promise<boolean> => {
  try {
    await work;
    return true;
  } catch (error) {
    showError(error);
    return false;
  }
};

export const openDialog = (dialog: Dialog): void => set({ dialog });
export const closeDialog = (): void => set({ dialog: null });
export const settleSlowStop = (id: string): void =>
  set(state =>
    state.slowStops.includes(id)
      ? { slowStops: state.slowStops.filter(other => other !== id) }
      : state,
  );

export const draftOf = (id: string, part: string): unknown => get().drafts[id]?.[part];

export const dropDrafts = (id: string): void =>
  set(state => {
    const { [id]: _dropped, ...rest } = state.drafts;
    return { drafts: rest };
  });

export const keepDraft = (id: string, part: string, draft: unknown): void =>
  set(state => {
    const { [part]: _previous, ...rest } = state.drafts[id] ?? {};
    return {
      drafts: { ...state.drafts, [id]: draft === undefined ? rest : { ...rest, [part]: draft } },
    };
  });

export const rememberCommand = (id: string, command: string): void =>
  set(state => ({
    commands: {
      ...state.commands,
      [id]: push(
        state.commands[id]?.filter(known => known !== command),
        [command],
        COMMAND_LIMIT,
      ),
    },
  }));

export const selectTab = (tab: Tab): void => set({ tab });

const push = <T>(list: T[] | undefined, items: T[], limit: number): T[] =>
  [...(list ?? []), ...items].slice(-limit);

const loaded = new Map<string, symbol>();

const loadServer = async (id: string): Promise<void> => {
  if (loaded.has(id)) return;
  const visit = Symbol(id);
  loaded.set(id, visit);
  for (const name of ['server.launch', 'server.options', 'server.properties'] as const)
    void call(name, { id }).then(
      answer => {
        if (loaded.get(id) === visit) keepAnswer(name, { id }, answer);
      },
      () => undefined,
    );
  try {
    const [lines, events, metrics] = await Promise.all([
      call('server.console', { id }),
      call('server.events', { id }),
      call('server.metrics', { id }),
    ]);
    if (loaded.get(id) !== visit) return;
    set(state => ({
      lines: { ...state.lines, [id]: lines },
      events: { ...state.events, [id]: events },
      samples: { ...state.samples, [id]: metrics.samples },
    }));
  } catch (error) {
    if (loaded.get(id) !== visit) return;
    loaded.delete(id);
    showError(error);
  }
};

export const selectServer = (id: string, tab?: Tab): void => {
  set(state => ({
    selected: id,
    tab: tab ?? (state.tab === 'mods' && !hasMods(state.servers[id]) ? 'overview' : state.tab),
  }));
  void loadServer(id);
  void call('server.watch', { id });
};

export const hasMods = (server: ServerSummary | undefined): boolean =>
  server?.kind === 'fabric' || server?.kind === 'paper';

const bump = (id: string): void =>
  set(state => ({ stamps: { ...state.stamps, [id]: (state.stamps[id] ?? 0) + 1 } }));

export const refreshOrder = async (): Promise<void> => {
  const list = await call('servers.list', null);
  set({
    servers: Object.fromEntries(list.map(server => [server.id, server])),
    order: list.map(server => server.id),
    problem: null,
  });
  const [first] = get().order;
  if (first && get().selected === null) selectServer(first);
};

const receiveServer = (server: ServerSummary): void => {
  if (!get().ready) return;
  const known = get().servers[server.id];
  if (server.state === 'starting' && known?.state === 'stopped') {
    set(state => ({
      lines: { ...state.lines, [server.id]: [] },
      samples: { ...state.samples, [server.id]: [] },
    }));
  }
  set(state => ({
    servers: { ...state.servers, [server.id]: server },
    order: state.order.includes(server.id) ? state.order : [server.id, ...state.order],
  }));
  if (server.state !== 'stopping') settleSlowStop(server.id);
  const { dialog } = get();
  if (server.state === 'stopped' && dialog?.kind === 'force-stop' && dialog.id === server.id)
    closeDialog();
  if (known?.state !== server.state) bump(server.id);
  if (get().selected === null) selectServer(server.id);
};

const PER_SERVER = [
  'servers',
  'lines',
  'samples',
  'events',
  'stamps',
  'drafts',
  'commands',
] as const;

const forgetServer = (id: string): void => {
  loaded.delete(id);
  forgetAnswers(id);
  settleSlowStop(id);
  set(state => ({
    ...Object.fromEntries(
      PER_SERVER.map(name => {
        const { [id]: _removed, ...rest } = state[name] as Record<string, unknown>;
        return [name, rest];
      }),
    ),
    order: state.order.filter(other => other !== id),
  }));
  if (get().selected !== id) return;
  const [next] = get().order;
  if (next) selectServer(next, 'overview');
  else set({ selected: null, tab: 'overview' });
};

const REWRITING = ['restore', 'import', 'upgrade'];
const REPLACING_SETTINGS = ['import', 'upgrade'];

const receiveTask = (task: TaskProgress): void => {
  set(state => {
    const { [task.id]: _previous, ...rest } = state.tasks;
    return { tasks: task.state === 'active' ? { ...rest, [task.id]: task } : rest };
  });
  if (task.state !== 'done' || !task.serverId) return;
  if (REPLACING_SETTINGS.includes(task.kind)) dropDrafts(task.serverId);
  if (!REWRITING.includes(task.kind)) return;
  forgetAnswers(task.serverId);
  bump(task.serverId);
};

export const connectStore = (): void => {
  const { on } = window.worldstead;
  on('server.changed', receiveServer);
  on('server.removed', ({ id }) => forgetServer(id));
  on('server.lines', ({ id, lines }) => {
    if (loaded.has(id))
      set(state => ({ lines: { ...state.lines, [id]: push(state.lines[id], lines, LINE_LIMIT) } }));
  });
  on('server.event', ({ id, event }) => {
    if (loaded.has(id))
      set(state => ({
        events: { ...state.events, [id]: push(state.events[id], [event], EVENT_LIMIT) },
      }));
  });
  on('server.metric', ({ id, sample }) => {
    if (loaded.has(id)) {
      set(state => ({
        samples: { ...state.samples, [id]: push(state.samples[id], [sample], SAMPLE_LIMIT) },
      }));
    }
  });
  on('server.stop-slow', ({ id }) => {
    settleSlowStop(id);
    set(state => ({ slowStops: [...state.slowStops, id] }));
  });
  on('task.changed', receiveTask);
  on('backups.changed', ({ id }) => {
    set(state => ({ backupChanges: state.backupChanges + 1 }));
    bump(id);
  });
  on('network.changed', ({ id }) => bump(id));
  on('map.changed', ({ id }) => bump(id));
  on('app.status', status => set({ status }));
  on('app.select', ({ id }) => {
    if (get().servers[id]) selectServer(id, 'overview');
  });
  on('app.close-hint', () => openDialog({ kind: 'close-hint' }));
  on('app.quitting', () => set({ quitting: true, dialog: null }));

  void (async () => {
    try {
      const [status, tasks] = await Promise.all([
        call('app.status', null),
        call('tasks.list', null),
      ]);
      set({ status, tasks: Object.fromEntries(tasks.map(task => [task.id, task])) });
      await refreshOrder();
    } catch (error) {
      set({ problem: toErrorInfo(error) });
    }
    set({ ready: true });
  })();
};

export const rescan = async (): Promise<void> => {
  try {
    await call('servers.rescan', null);
    await refreshOrder();
  } catch (error) {
    set({ problem: toErrorInfo(error) });
  }
};

export const saveSettings = async (
  change: Parameters<typeof call<'app.settings'>>[1],
): Promise<boolean> => {
  try {
    set({ status: await call('app.settings', change) });
    return true;
  } catch (error) {
    showError(error);
    return false;
  }
};
