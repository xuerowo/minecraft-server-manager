import type { ErrorInfo } from './errors';
import type {
  AppSettings,
  AppStatus,
  BackupInfo,
  BackupUsage,
  ConsoleLine,
  CreatableKind,
  CreateRequest,
  Dimension,
  ImportPreview,
  ImportRequest,
  InstalledMod,
  LaunchInfo,
  LaunchChange,
  MapPlayer,
  MapView,
  MetricSample,
  MetricsSnapshot,
  ModPlanSummary,
  ModSearchHit,
  NetworkStatus,
  PlayerDirectory,
  PropertyValues,
  RestoreSelection,
  ServerEvent,
  ServerOptions,
  ServerSummary,
  TaskProgress,
  VersionOption,
  WorldInfo,
} from './types';

interface Command<Input, Output> {
  input: Input;
  output: Output;
}

interface ById {
  id: string;
}

export const LINK_TARGETS = [
  'playit-download',
  'playit-tunnels',
  'eula',
  'releases',
  'log-folder',
  'firewall',
] as const;

export type LinkTarget = (typeof LINK_TARGETS)[number];

export interface Commands {
  'app.status': Command<null, AppStatus>;
  'app.settings': Command<Partial<AppSettings>, AppStatus>;
  'app.pick-folder': Command<{ current: string }, string | null>;
  'app.pick-world': Command<{ kind: 'archive' | 'folder' }, string | null>;
  'app.pick-java': Command<null, string | null>;
  'app.open': Command<{ target: LinkTarget }, null>;
  'app.open-project': Command<{ slug: string; kind: 'mod' | 'plugin' }, null>;
  'app.hide': Command<{ remember: boolean }, null>;
  'app.quit': Command<null, null>;
  'app.check-update': Command<null, null>;
  'app.install-update': Command<null, null>;

  'servers.list': Command<null, ServerSummary[]>;
  'servers.rescan': Command<null, null>;
  'servers.versions': Command<{ kind: CreatableKind }, VersionOption[]>;
  'servers.suggest-port': Command<null, number>;
  'servers.create': Command<CreateRequest, string>;
  'servers.inspect-world': Command<{ path: string }, ImportPreview>;
  'servers.import': Command<ImportRequest, string>;
  'servers.remove': Command<ById, null>;

  'server.start': Command<ById, null>;
  'server.stop': Command<ById, null>;
  'server.restart': Command<ById, null>;
  'server.kill': Command<ById, null>;
  'server.accept-eula': Command<ById, null>;
  'server.dismiss-exit': Command<ById, null>;
  'server.rename': Command<ById & { name: string }, null>;
  'server.command': Command<ById & { command: string }, null>;
  'server.console': Command<ById, ConsoleLine[]>;
  'server.events': Command<ById, ServerEvent[]>;
  'server.metrics': Command<ById, MetricsSnapshot>;
  'server.watch': Command<{ id: string | null }, null>;
  'server.reveal': Command<ById & { file?: 'folder' | 'log' }, null>;
  'server.options': Command<ById, ServerOptions>;
  'server.set-options': Command<ById & { change: Partial<ServerOptions> }, ServerOptions>;
  'server.launch': Command<ById, LaunchInfo>;
  'server.set-launch': Command<ById & { change: LaunchChange }, null>;
  'server.properties': Command<ById, PropertyValues>;
  'server.set-properties': Command<ById & { changes: Record<string, string> }, null>;
  'server.upgrade-kinds': Command<ById, CreatableKind[]>;
  'server.upgrade': Command<ById & { kind: CreatableKind; version: string }, null>;

  'players.list': Command<ById, PlayerDirectory>;
  'players.op': Command<ById & { name: string; op: boolean }, null>;
  'players.whitelist': Command<ById & { name: string; listed: boolean }, null>;
  'players.ban': Command<ById & { name: string; reason: string | null }, null>;
  'players.ban-ip': Command<ById & { ip: string; reason: string }, null>;
  'players.pardon-ip': Command<ById & { ip: string }, null>;
  'players.kick': Command<ById & { name: string; reason: string }, null>;
  'players.whitelist-enabled': Command<ById & { enabled: boolean }, null>;
  'players.whitelist-everyone': Command<ById, number>;

  'worlds.list': Command<ById, WorldInfo[]>;
  'worlds.activate': Command<ById & { name: string }, null>;
  'worlds.fresh': Command<ById & { name: string; seed: string }, null>;
  'worlds.replace': Command<ById & { token: string; worldIndex: number }, null>;
  'worlds.remove': Command<ById & { name: string }, null>;

  'backups.list': Command<ById, BackupInfo[]>;
  'backups.create': Command<ById & { note: string }, null>;
  'backups.restore': Command<ById & { backupId: string; selection: RestoreSelection }, null>;
  'backups.remove': Command<{ backupId: string }, null>;
  'backups.usage': Command<null, BackupUsage>;
  'backups.reveal': Command<{ backupId: string }, null>;

  'map.view': Command<ById, MapView>;
  'map.players': Command<ById, MapPlayer[]>;
  'map.set-cover': Command<ById & { view: { x: number; z: number; scale: number } | null }, null>;
  'map.unveil': Command<ById, null>;

  'network.status': Command<ById, NetworkStatus>;
  'network.check': Command<ById, NetworkStatus>;
  'network.set-port': Command<ById & { open: boolean }, NetworkStatus>;
  'network.set-tunnel': Command<ById & { address: string }, { reachable: boolean }>;

  'mods.list': Command<ById & { lookUp: boolean }, { mods: InstalledMod[]; lookedUp: boolean }>;
  'mods.search': Command<
    ById & { query: string; offset: number },
    { hits: ModSearchHit[]; total: number }
  >;
  'mods.plan': Command<ById & { projectIds: string[] }, ModPlanSummary>;
  'mods.install': Command<ById & { projectIds: string[] }, null>;
  'mods.updates': Command<ById, InstalledMod[]>;
  'mods.update': Command<ById & { files: string[] }, null>;
  'mods.enable': Command<ById & { file: string; enabled: boolean; force: boolean }, null>;
  'mods.remove': Command<ById & { files: string[]; force: boolean }, null>;
  'mods.export': Command<
    ById & { format: 'text' | 'mrpack' },
    { saved: boolean; unresolved: string[] }
  >;

  'tasks.list': Command<null, TaskProgress[]>;
  'tasks.cancel': Command<ById, null>;
}

export type CommandName = keyof Commands;
export type CommandInput<Name extends CommandName> = Commands[Name]['input'];
export type CommandOutput<Name extends CommandName> = Commands[Name]['output'];

export interface AppEvents {
  'server.changed': ServerSummary;
  'server.removed': { id: string };
  'server.lines': { id: string; lines: ConsoleLine[] };
  'server.event': { id: string; event: ServerEvent };
  'server.metric': { id: string; sample: MetricSample };
  'server.stop-slow': { id: string };
  'task.changed': TaskProgress;
  'backups.changed': { id: string };
  'network.changed': { id: string };
  'map.changed': { id: string };
  'app.status': AppStatus;
  'app.select': { id: string };
  'app.close-hint': null;
  'app.quitting': null;
}

export type EventName = keyof AppEvents;

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

export interface WorldsteadBridge {
  call<Name extends CommandName>(
    name: Name,
    input: CommandInput<Name>,
  ): Promise<Result<CommandOutput<Name>>>;
  on: <Name extends EventName>(
    name: Name,
    listener: (payload: AppEvents[Name]) => void,
  ) => () => void;
  pathOf(file: File): string;
}

export const CALL_CHANNEL = 'worldstead:call';
export const EVENT_CHANNEL = 'worldstead:event';

export const coverUrl = (id: string, revision: string | number): string =>
  `worldstead://cover/${encodeURIComponent(id)}?v=${revision}`;

export const isAccountId = (uuid: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid);

export const FACE_RETRY_MS = 60_000;

export const faceUrl = (uuid: string, attempt: number): string =>
  `worldstead://face/${uuid.toLowerCase()}?attempt=${attempt}`;

export const tileUrl = (
  id: string,
  dimension: Dimension,
  level: number,
  x: number,
  z: number,
  revision: string | number,
): string =>
  `worldstead://tile/${encodeURIComponent(id)}/${dimension}/${level}/${x}/${z}?v=${revision}`;
