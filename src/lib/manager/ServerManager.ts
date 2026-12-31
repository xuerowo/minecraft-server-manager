import { EventEmitter } from 'node:events';
import { mkdir, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { AppError, toErrorInfo } from '@shared/errors';
import type {
  ConsoleLine,
  CoverInfo,
  LastExit,
  LaunchInfo,
  LaunchChange,
  MetricSample,
  ServerEvent,
  ServerOptions,
  ServerSummary,
  TaskKind,
} from '@shared/types';
import { javaFor, javaForSoon } from '../catalog';
import { exists, isDirectory, removeTree, writeFileAtomic } from '../files';
import { probeJava, realExecutable, type JavaStore } from '../java';
import {
  applyLaunchSettings,
  DEFAULT_COMMAND,
  assertWorldInside,
  movePropertiesOutOfScript,
  readCommand,
  setScriptAside,
  toLaunchSettings,
  writeCommand,
  type LaunchCommand,
} from '../launchScript';
import { recoverInterrupted } from '../mods';
import { assertWorldName } from '../layout';
import { isPortFree, suggestPort } from '../ports';
import { makePropertiesPortable } from '../propertiesFile';
import type { SessionRecord } from '../../guard/protocol';
import type { GuardLauncher } from '../serverProcess';
import { endProcessTree, isGuardRunning, isJavaRunning } from '../processes';
import { clearSession, readSession } from '../session';
import { recoverInterruptedSwap } from '../swap';
import { atLeast, compareVersions, isReleaseId, recommendedJava } from '../version';
import { isWorldLocked, readLevel, type LevelInfo } from '../world/level';
import { ManagedServer, type ServerFacts } from './ManagedServer';
import { MetaStore } from './meta';
import { TaskRunner, type TaskContext } from './tasks';

const RESTART_WINDOW_MS = 10 * 60_000;
const RESTART_LIMIT = 3;
const RESTART_DELAY_MS = 5_000;
const ORPHAN_POLL_MS = 1_000;
const IDLE_CHECK_MS = 30_000;
const WORLD_LOCK_SINCE = '1.16';
const STAGING_FOLDER = /^\.worldstead-new-[0-9a-f-]{36}$/;

export const STAGING_PREFIX = '.worldstead-new-';

export interface ManagerDependencies {
  machine: string;
  guard: GuardLauncher;
  java: JavaStore;
  trash: (path: string) => Promise<void>;
  coverOf: (server: ManagedServer) => CoverInfo;
  prepare?: (server: ManagedServer) => Promise<void>;
  release?: (worldDirectory: string) => Promise<void>;
}

interface Events {
  changed: [ServerSummary];
  removed: [string];
  lines: [string, ConsoleLine[]];
  event: [string, ServerEvent];
  metric: [string, MetricSample];
  scanned: [ManagedServer];
  exit: [ManagedServer, LastExit];
  'stop-slow': [string];
  fault: [string, unknown];
}

export class ServerManager extends EventEmitter<Events> {
  readonly tasks = new TaskRunner();
  private readonly servers = new Map<string, ManagedServer>();
  private readonly restarts = new Map<string, number[]>();
  private readonly restartTimers = new Map<string, NodeJS.Timeout>();
  private readonly reserved = new Set<string>();
  private closing = false;
  private readonly launching = new Set<string>();
  private readonly restarting = new Set<string>();
  private readonly edits = new Map<string, Promise<unknown>>();
  private readonly removalSteps: ((server: ManagedServer) => Promise<void>)[] = [];
  private scanning: Promise<void> = Promise.resolve();

  constructor(
    private root: string,
    readonly dependencies: ManagerDependencies,
  ) {
    super();
    this.tasks.on('change', task => {
      const server = task.serverId ? this.servers.get(task.serverId) : undefined;
      if (server) this.publish(server);
    });
    setInterval(() => this.stopIdle(), IDLE_CHECK_MS).unref();
  }

  private stopIdle(): void {
    for (const server of this.all()) {
      const { idleStopMinutes } = server.meta.options;
      if (server.state !== 'running' || idleStopMinutes === null || server.emptySince === undefined)
        continue;
      if (
        this.tasks.forServer(server.id) ||
        Date.now() - server.emptySince < idleStopMinutes * 60_000
      )
        continue;
      this.stop(server.id).catch((error: unknown) => this.emit('fault', 'idle-stop', error));
    }
  }

  isBusy(): boolean {
    return (
      this.anyActive() ||
      this.reserved.size > 0 ||
      this.edits.size > 0 ||
      this.tasks.list().length > 0
    );
  }

  isRestarting(id: string): boolean {
    return this.restarting.has(id);
  }

  beforeRemoval(step: (server: ManagedServer) => Promise<void>): void {
    this.removalSteps.push(step);
  }

  assertIdle(server: ManagedServer): void {
    if (server.state !== 'stopped') throw new AppError('server-running');
    if (this.reserved.has(server.id) || this.tasks.forServer(server.id))
      throw new AppError('server-busy');
  }

  async reserve<T>(id: string, work: (server: ManagedServer) => Promise<T>): Promise<T> {
    const server = this.get(id);
    this.assertIdle(server);
    this.reserved.add(id);
    try {
      await this.edits.get(id);
      await this.settleFiles(server);
      return await work(server);
    } finally {
      this.reserved.delete(id);
    }
  }

  exclusive<T>(
    kind: TaskKind,
    id: string,
    work: (server: ManagedServer, context: TaskContext) => Promise<T>,
    name?: string,
  ): Promise<T> {
    return this.reserve(id, server =>
      this.tasks.run(kind, id, context => work(server, context), name),
    );
  }

  async edit<T>(id: string, work: (server: ManagedServer) => Promise<T>): Promise<T> {
    const server = this.get(id);
    if (this.closing || this.reserved.has(id)) throw new AppError('server-busy');
    const turn = (this.edits.get(id) ?? Promise.resolve()).then(async () => {
      if (server.state === 'stopped' && (await isWorldLocked(server.worldDirectory)))
        throw new AppError('running-elsewhere');
      if (server.state === 'stopped') await this.settleScript(server);
      return work(server);
    });
    const settled = turn.then(
      () => undefined,
      () => undefined,
    );
    this.edits.set(id, settled);
    void settled.then(() => {
      if (this.edits.get(id) === settled) this.edits.delete(id);
    });
    return turn;
  }

  private async settleScript({ directory }: ManagedServer): Promise<boolean> {
    return movePropertiesOutOfScript(directory).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'launch-script-invalid') return false;
      throw error;
    });
  }

  private async settleFiles(server: ManagedServer): Promise<void> {
    await server.refreshFacts();
    const { facts, directory } = server;
    const { version, port, worldName } = facts;
    assertWorldName(worldName);
    if (await isWorldLocked(server.worldDirectory)) throw new AppError('running-elsewhere');
    const locksWorld = isReleaseId(version) && atLeast(version, WORLD_LOCK_SINCE);
    if (!locksWorld && facts.hasWorld && !this.portOwner(server) && !(await isPortFree(port)))
      throw new AppError('port-in-use', { port });
    const recovered = await recoverInterruptedSwap(directory);
    const moved = await this.settleScript(server);
    if (recovered !== 'none' || moved) await server.refreshFacts();
    await this.recoverMods(directory, server.facts);
  }

  private portOwner(server: ManagedServer): ManagedServer | undefined {
    return this.all().find(
      other =>
        other !== server && other.state !== 'stopped' && other.facts.port === server.facts.port,
    );
  }

  async startMarked(): Promise<void> {
    for (const server of this.all()) {
      if (!server.meta.options.startWithApp || server.state !== 'stopped') continue;
      await this.start(server.id).catch((error: unknown) => this.reportFailedStart(server, error));
    }
  }

  private reportFailedStart(server: ManagedServer, error: unknown): void {
    const { code, params } = toErrorInfo(error);
    server.record('start-failed', { ...params, code });
    this.emit('fault', 'start', error);
  }

  async dismissExit(id: string): Promise<void> {
    const server = this.get(id);
    await server.meta.forgetExit();
    this.publish(server);
  }

  async acceptEula(id: string): Promise<void> {
    await this.edit(id, async server => {
      await writeFileAtomic(join(server.directory, 'eula.txt'), 'eula=true\r\n');
      await server.refreshFacts();
    });
  }

  get directory(): string {
    return this.root;
  }

  all(): ManagedServer[] {
    return [...this.servers.values()];
  }

  get(id: string): ManagedServer {
    const server = this.servers.get(id);
    if (!server) throw new AppError('server-not-found', { id });
    return server;
  }

  summary(server: ManagedServer): ServerSummary {
    const { facts, meta } = server;
    const task = this.tasks.forServer(server.id);
    const { lastPlayed, lastExit } = meta.data;
    return {
      id: server.id,
      name: server.name,
      kind: facts.kind,
      version: facts.version,
      path: server.directory,
      state: server.state,
      players: [...server.players.values()],
      maxPlayers: facts.maxPlayers,
      port: facts.port,
      worldName: facts.worldName,
      hasWorld: facts.hasWorld,
      gamemode: facts.gamemode,
      difficulty: facts.difficulty,
      cover: this.dependencies.coverOf(server),
      restartNeeded: server.restartNeeded,
      eulaAccepted: facts.eulaAccepted,
      ...(server.startedAt === undefined ? {} : { startedAt: server.startedAt }),
      ...(server.readyAt === undefined ? {} : { readyAt: server.readyAt }),
      ...(lastPlayed === undefined ? {} : { lastPlayed }),
      ...(lastExit === undefined ? {} : { lastExit }),
      ...(task ? { task } : {}),
    };
  }

  async settled(): Promise<ServerSummary[]> {
    await this.scanning;
    return this.list();
  }

  list(): ServerSummary[] {
    return this.all()
      .map(server => this.summary(server))
      .sort(
        (a, b) =>
          Number(b.state !== 'stopped') - Number(a.state !== 'stopped') ||
          (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) ||
          compareVersions(b.version, a.version) ||
          a.name.localeCompare(b.name),
      );
  }

  publish(server: ManagedServer): void {
    if (this.servers.get(server.id) === server) this.emit('changed', this.summary(server));
  }

  anyActive(): boolean {
    return this.all().some(server => server.state !== 'stopped');
  }

  async relocate(root: string): Promise<void> {
    if (this.isBusy()) throw new AppError('servers-active');
    for (const id of [...this.restartTimers.keys()]) this.cancelRestart(id);
    this.root = root;
    for (const id of [...this.servers.keys()]) this.forget(id);
    await this.scan();
  }

  forget(id: string): void {
    this.servers.delete(id);
    this.emit('removed', id);
  }

  scan(): Promise<void> {
    this.scanning = this.scanning.catch(() => undefined).then(() => this.scanNow());
    return this.scanning;
  }

  private async scanNow(): Promise<void> {
    try {
      await mkdir(this.root, { recursive: true });
    } catch (error) {
      throw new AppError('directory-unavailable', { path: this.root }, { cause: error });
    }
    const folders = (await readdir(this.root, { withFileTypes: true })).filter(entry =>
      entry.isDirectory(),
    );
    const present = new Set<string>();
    await Promise.all(
      folders.map(async ({ name }) => {
        if (STAGING_FOLDER.test(name)) {
          if (!this.tasks.isRunning('create', 'import'))
            await removeTree(join(this.root, name)).catch((error: unknown) =>
              this.emit('fault', 'scan', error),
            );
          return;
        }
        const adopted = await this.adopt(name).catch((error: unknown) => {
          this.emit('fault', 'scan', error);
          return this.servers.has(name);
        });
        if (adopted) present.add(name);
      }),
    );
    for (const server of this.all()) {
      if (!present.has(server.id) && server.state === 'stopped') this.forget(server.id);
    }
  }

  async adopt(id: string): Promise<boolean> {
    const known = this.servers.get(id);
    if (known) {
      if (known.state === 'stopped' && !this.tasks.forServer(id)) await known.refreshFacts();
      this.emit('scanned', known);
      return isDirectory(known.directory);
    }
    const directory = join(this.root, id);
    const session = await readSession(directory);
    const orphaned =
      session !== null &&
      session.endedAt === null &&
      (isGuardRunning(session) || isJavaRunning(session));
    const swap = orphaned
      ? 'none'
      : await recoverInterruptedSwap(directory).catch((error: unknown) => {
          this.emit('fault', 'recover', error);
          return 'failed' as const;
        });
    const facts = await ManagedServer.readFacts(id, directory);
    if (!orphaned && !(await isWorldLocked(join(directory, facts.worldName))))
      await this.recoverMods(directory, facts).catch((error: unknown) =>
        this.emit('fault', 'recover', error),
      );
    if (facts.kind === 'unknown' && facts.jar === null && swap !== 'failed') return false;
    const meta = await MetaStore.load(directory, this.dependencies.machine);
    const server = new ManagedServer(id, directory, meta, facts);
    if (server.meta.data.lastPlayed === undefined && facts.hasWorld) {
      const level = await readLevel(server.worldDirectory).catch(() => null);
      if (level?.lastPlayed) await server.meta.update({ lastPlayed: level.lastPlayed });
    }
    await this.dependencies.prepare?.(server);
    this.connect(server);
    this.servers.set(id, server);
    if (swap === 'rolled-back') server.record('restored', { interrupted: 1 });
    if (session && orphaned) this.followOrphan(server, session);
    else if (session) await this.concludeOrphan(server, session);
    this.publish(server);
    this.emit('scanned', server);
    return true;
  }

  private async recoverMods(serverDir: string, { kind, version }: ServerFacts): Promise<void> {
    if (kind === 'fabric' || kind === 'paper')
      await recoverInterrupted({ serverDir, kind, version });
  }

  private connect(server: ManagedServer): void {
    server.on('change', () => this.publish(server));
    server.on('lines', lines => this.emit('lines', server.id, lines));
    server.on('event', event => this.emit('event', server.id, event));
    server.on('metric', sample => this.emit('metric', server.id, sample));
    server.on('stop-slow', () => this.emit('stop-slow', server.id));
    server.on('fault', error => this.emit('fault', 'server', error));
    server.on('exit', exit => {
      this.emit('exit', server, exit);
      this.considerRestart(server, exit);
    });
  }

  private async concludeOrphan(server: ManagedServer, session: SessionRecord): Promise<void> {
    if (session.managerLost || session.endedAt === null) {
      await server.meta.update({
        lastExit:
          session.endedAt === null || session.forced
            ? { at: session.startedAt, outcome: 'interrupted' }
            : { at: session.endedAt, outcome: 'manager-lost' },
      });
    }
    await clearSession(server.directory);
    await server.refreshFacts();
  }

  private followOrphan(server: ManagedServer, session: SessionRecord): void {
    server.awaitOrphan(() => {
      if (session.javaPid !== null && isJavaRunning(session)) endProcessTree(session.javaPid);
    });
    const recorded = (): Promise<SessionRecord | null> =>
      readSession(server.directory).catch(() => null);
    const follow = async (): Promise<void> => {
      let latest = session;
      while (latest.endedAt === null && (isGuardRunning(session) || isJavaRunning(session))) {
        await new Promise(resolve => setTimeout(resolve, ORPHAN_POLL_MS).unref());
        latest = (await recorded()) ?? latest;
      }
      await this.concludeOrphan(server, (await recorded()) ?? latest);
    };
    follow()
      .catch((error: unknown) => this.emit('fault', 'orphan', error))
      .finally(() => server.settleOrphan());
  }

  async start(id: string): Promise<void> {
    if (this.closing) throw new AppError('cancelled');
    this.assertIdle(this.get(id));
    this.cancelRestart(id);
    this.launching.add(id);
    try {
      await this.reserve(id, async server => {
        await this.checkStartable(server);
        await makePropertiesPortable(server.directory);
        const command = await this.prepareLaunch(server);
        server.launch(command, this.dependencies.guard);
      });
    } finally {
      this.launching.delete(id);
    }
  }

  private async checkStartable(server: ManagedServer): Promise<void> {
    const { facts } = server;
    if (!facts.eulaAccepted) throw new AppError('eula-required');
    if (facts.jar === null && !['forge', 'neoforge'].includes(facts.kind))
      throw new AppError('jar-missing');
    assertWorldName(facts.worldName);
    await this.assertWorldFits(server, facts.version, facts.dataVersion);
    const owner = this.portOwner(server);
    if (owner) throw new AppError('port-shared', { port: facts.port, owner: owner.name });
    if (!(await isPortFree(facts.port))) throw new AppError('port-in-use', { port: facts.port });
  }

  async assertWorldFits(
    server: ManagedServer,
    version: string,
    dataVersion?: number,
  ): Promise<void> {
    if (!server.facts.hasWorld) return;
    this.assertLevelFits(await readLevel(server.worldDirectory), version, dataVersion);
  }

  assertLevelFits(level: LevelInfo, version: string, dataVersion?: number): void {
    const comparable =
      level.versionName !== undefined && isReleaseId(level.versionName) && isReleaseId(version);
    const newer =
      dataVersion !== undefined && level.dataVersion !== undefined
        ? level.dataVersion > dataVersion
        : comparable && !atLeast(version, level.versionName ?? version);
    if (newer)
      throw new AppError('world-newer-than-server', {
        world: level.versionName ?? '',
        server: version,
      });
  }

  private async readLaunch(server: ManagedServer): Promise<LaunchCommand> {
    const command = await readCommand(server.directory);
    const { jar } = server.facts;
    return jar !== null && command.target[0] === '-jar'
      ? { ...command, target: ['-jar', jar] }
      : { ...command };
  }

  private async readScript(
    server: ManagedServer,
  ): Promise<{ command: LaunchCommand; unreadable: boolean }> {
    try {
      return { command: await this.readLaunch(server), unreadable: false };
    } catch (error) {
      const { jar } = server.facts;
      if (jar === null || !(error instanceof AppError) || error.code !== 'launch-script-invalid')
        throw error;
      return { command: { ...DEFAULT_COMMAND, target: ['-jar', jar] }, unreadable: true };
    }
  }

  private async prepareLaunch(server: ManagedServer): Promise<LaunchCommand> {
    const command = await this.readLaunch(server);
    assertWorldInside(command);
    if (!command.programArgs.some(arg => /^(--)?nogui$/.test(arg)))
      command.programArgs.push('nogui');
    const { java } = this.dependencies;
    const { version } = server.facts;
    const custom = command.java !== 'java' && !java.owns(command.java);
    if (custom || !version) {
      const runtime = await realExecutable(command.java);
      if (!runtime)
        throw new AppError('java-unavailable', {
          major: version ? recommendedJava(await javaFor(version)) : 0,
        });
      return { ...command, java: runtime.path };
    }
    const major = recommendedJava(await javaFor(version));
    if (!(await exists(java.executable(major)))) {
      await this.tasks.run('java', server.id, context => this.installJava(major, context));
    }
    const resolved = { ...command, java: java.executable(major) };
    if (JSON.stringify(resolved) !== JSON.stringify(await readCommand(server.directory)))
      await writeCommand(server.directory, resolved);
    return resolved;
  }

  async installJava(major: number, context: TaskContext): Promise<string> {
    context.stage('downloading-java');
    let stage = 'downloading-java';
    const runtime = await this.dependencies.java.ensure(
      major,
      (step, done, total) => {
        if (step !== stage) context.stage((stage = step));
        context.progress(done, total);
      },
      context.signal,
    );
    return runtime.path;
  }

  async stop(id: string): Promise<void> {
    this.cancelRestart(id);
    const server = this.get(id);
    if (server.state === 'running') await this.tasks.giveWay(id);
    await server.stop();
  }

  async restart(id: string): Promise<void> {
    this.restarting.add(id);
    try {
      await this.stop(id);
      await this.start(id);
    } finally {
      this.restarting.delete(id);
    }
  }

  async kill(id: string): Promise<void> {
    this.cancelRestart(id);
    await this.get(id).kill();
  }

  async stopAll(): Promise<void> {
    this.closing = true;
    for (const id of [...this.restartTimers.keys()]) this.cancelRestart(id);
    while (this.launching.size > 0) await new Promise(resolve => setTimeout(resolve, 100));
    const active = this.all().filter(server => server.state !== 'stopped');
    await Promise.all(active.map(server => server.stop().catch(() => server.exited())));
    while (this.reserved.size + this.edits.size > 0)
      await new Promise(resolve => setTimeout(resolve, 100));
    await Promise.all(this.all().map(server => server.meta.settled()));
  }

  private cancelRestart(id: string): void {
    clearTimeout(this.restartTimers.get(id));
    this.restartTimers.delete(id);
  }

  private considerRestart(server: ManagedServer, exit: LastExit): void {
    if (exit.outcome !== 'crashed' || server.stopRequested || !server.meta.options.autoRestart)
      return;
    const recent = (this.restarts.get(server.id) ?? []).filter(
      at => at > Date.now() - RESTART_WINDOW_MS,
    );
    if (server.readyAt === undefined && recent.length === 0) return;
    if (recent.length >= RESTART_LIMIT) {
      void server.meta
        .update({ lastExit: { ...exit, restartsExhausted: true } })
        .then(() => this.publish(server));
      return;
    }
    this.restarts.set(server.id, [...recent, Date.now()]);
    const timer = setTimeout(() => {
      this.restartTimers.delete(server.id);
      server.record('restarted', { attempt: recent.length + 1 });
      this.start(server.id).catch((error: unknown) => this.reportFailedStart(server, error));
    }, RESTART_DELAY_MS);
    this.restartTimers.set(server.id, timer);
  }

  async launchSettings(id: string): Promise<LaunchInfo> {
    const server = this.get(id);
    const { java } = this.dependencies;
    const { command, unreadable } = await this.readScript(server);
    const required = server.facts.version ? await javaForSoon(server.facts.version) : 8;
    const recommended = recommendedJava(required);
    const managed = command.java === 'java' || java.owns(command.java);
    const settings = toLaunchSettings(command);
    const { javaPath, ...withoutPath } = settings;
    const path = managed ? java.executable(recommended) : command.java;
    const major = managed
      ? (await exists(path))
        ? recommended
        : undefined
      : (await probeJava(path))?.major;
    return {
      settings: managed ? withoutPath : settings,
      unreadable,
      java: {
        required,
        recommended,
        downloadable: true,
        ...(major === undefined ? {} : { inUse: { major, path, managed } }),
      },
    };
  }

  async setLaunchSettings(id: string, change: LaunchChange): Promise<void> {
    const { javaPath } = change;
    if (javaPath && !(/^javaw?\.exe$/i.test(basename(javaPath)) && (await probeJava(javaPath))))
      throw new AppError('java-unavailable', { major: 0 });
    await this.edit(id, async server => {
      const { command, unreadable } = await this.readScript(server);
      const current = toLaunchSettings(command);
      const { maxMemoryMb = current.maxMemoryMb, javaArgs = current.javaArgs } = change;
      const automatic = javaPath === null || current.javaPath === undefined;
      const wanted = applyLaunchSettings(command, {
        maxMemoryMb,
        minMemoryMb: Math.min(current.minMemoryMb, maxMemoryMb),
        javaArgs,
        javaPath: javaPath ?? (automatic ? await this.managedJava(server, command) : command.java),
      });
      if (unreadable) await setScriptAside(server.directory);
      await writeCommand(server.directory, wanted);
      if (server.state === 'stopped') await server.refreshFacts();
      else server.restartNeeded = true;
      this.publish(server);
    });
  }

  private async managedJava(server: ManagedServer, command: LaunchCommand): Promise<string> {
    const { java } = this.dependencies;
    if (java.owns(command.java)) return command.java;
    if (!server.facts.version) return 'java';
    const path = java.executable(recommendedJava(await javaFor(server.facts.version)));
    return (await exists(path)) ? path : 'java';
  }

  async setOptions(id: string, change: Partial<ServerOptions>): Promise<ServerOptions> {
    const server = this.get(id);
    await server.meta.update({ options: { ...server.meta.data.options, ...change } });
    this.publish(server);
    return server.meta.options;
  }

  async rename(id: string, name: string): Promise<void> {
    const server = this.get(id);
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 60) throw new AppError('name-invalid', { name });
    await server.meta.update({ name: trimmed });
    this.publish(server);
  }

  async remove(id: string): Promise<void> {
    this.cancelRestart(id);
    await this.exclusive('delete', id, async (server, context) => {
      context.stage('finishing', false);
      await server.meta.settled();
      for (const step of this.removalSteps) await step(server);
      await this.dependencies.release?.(server.worldDirectory);
      await this.dependencies.trash(server.directory);
    });
    this.forget(id);
  }

  suggestPort(): Promise<number> {
    return suggestPort(new Set(this.all().map(server => server.facts.port)));
  }
}
