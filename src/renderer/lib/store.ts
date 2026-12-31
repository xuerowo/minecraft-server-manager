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
import { call } from './api';

const LINE_LIMIT = 5_000;
const SAMPLE_LIMIT = 720;
const EVENT_LIMIT = 200;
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
  | { kind: 'stop-slow'; id: string };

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
  toasts: Toast[];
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
  toasts: [],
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
export const selectTab = (tab: Tab): void => set({ tab });

const push = <T>(list: T[] | undefined, items: T[], limit: number): T[] =>
  [...(list ?? []), ...items].slice(-limit);

const loaded = new Set<string>();

const loadServer = async (id: string): Promise<void> => {
  if (loaded.has(id)) return;
  loaded.add(id);
  try {
    const [lines, events, metrics] = await Promise.all([
      call('server.console', { id }),
      call('server.events', { id }),
      call('server.metrics', { id }),
    ]);
    set(state => ({
      lines: { ...state.lines, [id]: lines },
      events: { ...state.events, [id]: events },
      samples: { ...state.samples, [id]: metrics.samples },
    }));
  } catch (error) {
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

const refreshOrder = async (): Promise<void> => {
  const list = await call('servers.list', null);
  set({
    servers: Object.fromEntries(list.map(server => [server.id, server])),
    order: list.map(server => server.id),
  });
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
  if (known?.state !== server.state) bump(server.id);
  if (get().selected === null) selectServer(server.id);
};

const forgetServer = (id: string): void => {
  loaded.delete(id);
  set(state => {
    const { [id]: _removed, ...servers } = state.servers;
    return { servers, order: state.order.filter(other => other !== id) };
  });
  if (get().selected !== id) return;
  const [next] = get().order;
  if (next) selectServer(next, 'overview');
  else set({ selected: null, tab: 'overview' });
};

const receiveTask = (task: TaskProgress): void =>
  set(state => {
    const { [task.id]: _previous, ...rest } = state.tasks;
    return { tasks: task.state === 'active' ? { ...rest, [task.id]: task } : rest };
  });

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
  on('server.stop-slow', ({ id }) => openDialog({ kind: 'stop-slow', id }));
  on('task.changed', receiveTask);
  on('backups.changed', ({ id }) => bump(id));
  on('network.changed', ({ id }) => bump(id));
  on('map.changed', ({ id }) => bump(id));
  on('app.status', status => set({ status }));
  on('app.close-hint', () => openDialog({ kind: 'close-hint' }));
  on('app.quitting', () => set({ quitting: true, dialog: null }));

  void (async () => {
    try {
      const [status, tasks] = await Promise.all([
        call('app.status', null),
        call('tasks.list', null),
      ]);
      await refreshOrder();
      set({ ready: true, status, tasks: Object.fromEntries(tasks.map(task => [task.id, task])) });
      const [first] = get().order;
      if (first && get().selected === null) selectServer(first);
    } catch (error) {
      showError(error);
      set({ ready: true });
    }
  })();
};

export const rescan = async (): Promise<void> => {
  if (await attempt(call('servers.rescan', null))) await refreshOrder();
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
