import type { ErrorInfo } from './errors';

export type Language = 'zh-TW' | 'zh-CN' | 'en-US';
export type ServerKind =
  'vanilla' | 'paper' | 'fabric' | 'spigot' | 'forge' | 'neoforge' | 'unknown';
export type CreatableKind = Extract<ServerKind, 'vanilla' | 'paper' | 'fabric'>;
export type ServerState = 'stopped' | 'starting' | 'running' | 'stopping';
export type Dimension = 'overworld' | 'nether' | 'end';

export interface Diagnosis {
  cause: DiagnosisCause;
  params: Record<string, string | number>;
  excerpt: string[];
}

export type DiagnosisCause =
  | 'out-of-memory'
  | 'not-enough-system-memory'
  | 'port-in-use'
  | 'java-too-old'
  | 'java-too-new'
  | 'java-args-invalid'
  | 'java-missing'
  | 'world-newer'
  | 'world-locked'
  | 'world-corrupt'
  | 'mod-dependency-missing'
  | 'mod-incompatible'
  | 'mod-duplicate'
  | 'mod-crash'
  | 'plugin-failed'
  | 'config-invalid'
  | 'jar-corrupt'
  | 'eula-not-accepted'
  | 'disk-full'
  | 'watchdog'
  | 'unknown';

export interface LastExit {
  at: number;
  outcome: 'clean' | 'crashed' | 'forced' | 'manager-lost' | 'interrupted';
  diagnosis?: Diagnosis;
  restartsExhausted?: boolean;
}

export type ModTaskKind = `${'mod' | 'plugin'}-${'install' | 'update' | 'remove'}`;

export type TaskKind =
  'create' | 'import' | 'backup' | 'restore' | 'upgrade' | 'java' | 'delete' | ModTaskKind;

export type TaskStage =
  | 'queued'
  | 'resolving'
  | 'downloading'
  | 'downloading-java'
  | 'extracting'
  | 'saving-world'
  | 'compressing'
  | 'verifying'
  | 'safety-backup'
  | 'copying'
  | 'replacing'
  | 'first-run'
  | 'finishing';

export interface TaskProgress {
  id: string;
  kind: TaskKind;
  stage: TaskStage;
  name?: string;
  serverId?: string;
  fraction?: number;
  bytes?: { done: number; total?: number };
  cancellable: boolean;
  state: 'active' | 'done' | 'failed' | 'cancelled';
  error?: ErrorInfo;
}

export interface CoverInfo {
  url?: string;
  accent: string;
  origin: 'map' | 'icon' | 'none';
  veiled: boolean;
}

export interface OnlinePlayer {
  name: string;
  uuid?: string;
  since: number;
}

export interface ServerSummary {
  id: string;
  name: string;
  kind: ServerKind;
  version: string;
  path: string;
  state: ServerState;
  startedAt?: number;
  readyAt?: number;
  players: OnlinePlayer[];
  maxPlayers: number;
  port: number;
  worldName: string;
  hasWorld: boolean;
  lastPlayed?: number;
  gamemode: string;
  difficulty: string;
  cover: CoverInfo;
  lastExit?: LastExit;
  task?: TaskProgress;
  restartNeeded: boolean;
  eulaAccepted: boolean;
}

export type LineLevel = 'info' | 'warn' | 'error';
export type LineKind =
  | 'system'
  | 'chat'
  | 'join'
  | 'leave'
  | 'advancement'
  | 'death'
  | 'command'
  | 'command-result'
  | 'ready'
  | 'stopping'
  | 'trace';

export interface ConsoleLine {
  seq: number;
  at: number;
  level: LineLevel;
  kind: LineKind;
  raw: string;
  text: string;
  player?: string;
  thread?: string;
}

export type ServerEventKind =
  | 'ready'
  | 'stopped'
  | 'crashed'
  | 'start-failed'
  | 'restarted'
  | 'join'
  | 'leave'
  | 'advancement'
  | 'death'
  | 'backup'
  | 'backup-failed'
  | 'upgraded'
  | 'restored';

export interface ServerEvent {
  at: number;
  kind: ServerEventKind;
  params: Record<string, string | number>;
}

export interface MetricSample {
  at: number;
  memory: number;
  cpu: number;
  tick?: number;
}

export interface MetricsSnapshot {
  samples: MetricSample[];
  memoryLimit: number;
  tickSource: 'command' | 'unavailable';
}

export interface LaunchSettings {
  minMemoryMb: number;
  maxMemoryMb: number;
  javaArgs: string;
  javaPath?: string;
}

export interface LaunchChange {
  maxMemoryMb?: number | undefined;
  javaArgs?: string | undefined;
  javaPath?: string | null | undefined;
}

export interface JavaStatus {
  required: number;
  recommended: number;
  inUse?: { major: number; path: string; managed: boolean };
  downloadable: boolean;
}

export interface ServerOptions {
  autoRestart: boolean;
  startWithApp: boolean;
  idleStopMinutes: number | null;
  autoBackup: boolean;
  openPort: boolean | null;
  allowReachabilityCheck: boolean;
}

export type BackupReason =
  | 'manual'
  | 'hourly'
  | 'after-stop'
  | 'before-restore'
  | 'before-upgrade'
  | 'before-replace'
  | 'before-mods';

export interface BackupInfo {
  id: string;
  serverId: string;
  serverName: string;
  reason: BackupReason;
  createdAt: number;
  size: number;
  version: string;
  worlds: string[];
  note: string;
  parts: RestorePart[];
  withoutMods?: boolean;
  legacy: boolean;
  expires: boolean;
  damaged?: boolean;
}

export interface BackupUsage {
  directory: string;
  total: number;
  automatic: number;
  limit: number;
  free: number;
  orphans: BackupInfo[];
}

export type RestorePart = 'program' | 'settings' | 'playerLists' | 'mods';

export type RestoreSelection = Record<RestorePart, boolean> & { world: string | null };

export interface WorldInfo {
  name: string;
  active: boolean;
  size: number;
  modifiedAt: number;
  version?: string;
  dataVersion?: number;
  dimensions: Dimension[];
}

export interface PlayerRecord {
  uuid: string;
  name: string;
  online: boolean;
  lastSeen?: number;
  op?: { level: number };
  whitelisted: boolean;
  ban?: { reason: string; expires?: number; created?: number };
}

export interface IpBan {
  ip: string;
  reason: string;
  expires?: number;
}

export interface PlayerDirectory {
  players: PlayerRecord[];
  ipBans: IpBan[];
  whitelistEnabled: boolean;
}

export interface VersionOption {
  id: string;
  releasedAt?: number;
  channel: 'stable' | 'beta';
  javaMajor?: number;
}

export interface CreateRequest {
  name: string;
  kind: CreatableKind;
  version: string;
  port: number;
  maxMemoryMb: number;
  acceptEula: boolean;
}

export interface WorldPreview {
  label: string;
  suggestedName: string;
  worldName: string;
  version?: string;
  dataVersion?: number;
  size: number;
  hasDatapacks: boolean;
  hasResourcePack: boolean;
}

export interface ImportPreview {
  token: string;
  worlds: WorldPreview[];
}

export interface ImportRequest {
  token: string;
  worldIndex: number;
  name: string;
  kind: CreatableKind;
  version: string;
  port: number;
  maxMemoryMb: number;
  acceptEula: boolean;
}

export interface NetworkAddress {
  kind: 'lan' | 'vpn' | 'public';
  label: string;
  host: string;
  port: number;
}

export type ReachabilityVerdict =
  | 'reachable'
  | 'not-running'
  | 'port-closed'
  | 'cgnat'
  | 'double-nat'
  | 'firewall'
  | 'check-unavailable'
  | 'unknown';

export interface Reachability {
  verdict: ReachabilityVerdict;
  checkedAt: number;
  publicAddress?: string;
}

export type PortMappingState = 'off' | 'opening' | 'open' | 'no-router' | 'refused' | 'conflict';

export interface NetworkStatus {
  addresses: NetworkAddress[];
  reachability?: Reachability;
  autoOpen: boolean;
  mapping: PortMappingState;
  leftoverPort?: number;
  firewallBlocked: boolean;
  whitelistEnabled: boolean;
  onlineMode: boolean;
  allowCheck: boolean;
  tunnel: TunnelStatus;
}

export interface TunnelStatus {
  installed: boolean;
  running: boolean;
  address?: string;
  reachable?: boolean;
}

export type ModProject = 'mod' | 'plugin' | 'datapack';

export interface ModSearchHit {
  projectId: string;
  slug: string;
  title: string;
  summary: string;
  author: string;
  downloads: number;
  iconUrl?: string;
  clientNeeded: boolean;
  installed: boolean;
}

export interface InstalledMod {
  file: string;
  name: string;
  version: string;
  enabled: boolean;
  projectId?: string;
  slug?: string;
  iconUrl?: string;
  clientNeeded?: boolean;
  update?: { versionId: string; version: string };
  updateUnknown?: boolean;
  problem?: 'wrong-version' | 'missing-dependency' | 'unreadable';
  missing?: string[];
}

export interface ModPlan {
  install: {
    projectId: string;
    title: string;
    version: string;
    file: string;
    size: number;
    dependency: boolean;
    clientNeeded: boolean;
  }[];
  conflicts: string[];
}

export interface MapView {
  spawn: { x: number; z: number };
  dimensions: Dimension[];
  bounds: Partial<Record<Dimension, { minX: number; minZ: number; maxX: number; maxZ: number }>>;
  coverCenter: { x: number; z: number; scale: number };
  revision: number;
}

export interface MapPlayer {
  uuid: string;
  name: string;
  x: number;
  z: number;
  dimension: Dimension;
  live: boolean;
}

export interface AppSettings {
  language: Language;
  serversPath: string;
  backupsPath: string;
  backupLimitGb: number;
  launchAtLogin: boolean;
  closeHintShown: boolean;
  notifications: { crash: boolean; join: boolean; backupFailed: boolean };
}

export interface AppStatus {
  version: string;
  settings: AppSettings;
  totalMemoryMb: number;
  freeMemoryMb: number;
  update: UpdateState;
}

export type UpdateState =
  | { state: 'idle' | 'checking' | 'current' | 'unavailable' }
  | { state: 'available' | 'ready'; version: string }
  | { state: 'downloading'; version: string; fraction: number };

export interface PropertyValues {
  values: Record<string, string>;
  version: string;
}

export interface LaunchInfo {
  unreadable: boolean;
  settings: LaunchSettings;
  java: JavaStatus;
}

export type PlanBlockerReason = 'no-version' | 'client-only' | 'incompatible';

export interface ModPlanSummary extends ModPlan {
  blockers: { title: string; reason: PlanBlockerReason; with?: string }[];
}
