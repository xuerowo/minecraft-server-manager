import { EventEmitter } from 'node:events';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '@shared/errors';
import type {
  ConsoleLine,
  CoverInfo,
  JavaStatus,
  LastExit,
  LaunchSettings,
  MetricSample,
  ServerEvent,
  ServerOptions,
  ServerSummary,
} from '@shared/types';
import { javaFor } from '../catalog';
import { exists, isDirectory, removeTree, writeFileAtomic } from '../files';
import { probeJava, realExecutable, type JavaStore } from '../java';
import {
  applyLaunchSettings,
  readCommand,
  toLaunchSettings,
  writeCommand,
  type LaunchCommand,
} from '../launchScript';
import { recoverInterrupted } from '../mods';
import { isPortFree, suggestPort } from '../ports';
import type { GuardLauncher } from '../serverProcess';
import { endProcessTree, isStillRunning } from '../processes';
import { clearSession, readSession } from '../session';
import { recoverInterruptedSwap } from '../swap';
import { atLeast, compareVersions, isReleaseId, recommendedJava } from '../version';
import { readLevel, type LevelInfo } from '../world/level';
import { ManagedServer, type ServerFacts } from './ManagedServer';
import { MetaStore } from './meta';
import { TaskRunner, type TaskContext } from './tasks';

const RESTART_WINDOW_MS = 10 * 60_000;
const RESTART_LIMIT = 3;
const RESTART_DELAY_MS = 5_000;
const ORPHAN_POLL_MS = 1_000;
const IDLE_CHECK_MS = 30_000;

export const STAGING_PREFIX = '.worldstead-new-';

export interface ManagerDependencies {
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
  exit: [ManagedServer, LastExit];
  'stop-slow': [string];
}

export class ServerManager extends EventEmitter<Events> {
  readonly tasks = new TaskRunner();
  private readonly servers = new Map<string, ManagedServer>();
  private readonly restarts = new Map<string, number[]>();
  private readonly restartTimers = new Map<string, NodeJS.Timeout>();
  private readonly startingUp = new Set<string>();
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
      void this.stop(server.id);
    }
  }

  async startMarked(): Promise<void> {
    for (const server of this.all()) {
      if (!server.meta.options.startWithApp || server.state !== 'stopped') continue;
      await this.start(server.id).catch((error: unknown) => {
        server.record('crashed', { cause: error instanceof AppError ? error.code : 'unknown' });
      });
    }
  }

  async acceptEula(id: string): Promise<void> {
    const server = this.get(id);
    await writeFileAtomic(join(server.directory, 'eula.txt'), 'eula=true\r\n');
    await server.refreshFacts();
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
      ...(lastExit === undefined || server.state !== 'stopped' ? {} : { lastExit }),
      ...(task ? { task } : {}),
    };
  }

  async settled(): Promise<ServerSummary[]> {
    await this.scanning.catch(() => undefined);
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
    if (this.anyActive() || this.tasks.list().length > 0) throw new AppError('servers-active');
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
        if (name.startsWith(STAGING_PREFIX)) {
          if (!this.tasks.isRunning('create', 'import')) await removeTree(join(this.root, name));
          return;
        }
        if (await this.adopt(name)) present.add(name);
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
      return isDirectory(known.directory);
    }
    const directory = join(this.root, id);
    const swap = await recoverInterruptedSwap(directory);
    const facts = await ManagedServer.readFacts(id, directory);
    if (facts.kind === 'unknown' && facts.jar === null) return false;
    await this.recoverMods(directory, facts);
    const server = new ManagedServer(id, directory, await MetaStore.load(directory), facts);
    if (server.meta.data.lastPlayed === undefined && facts.hasWorld) {
      const level = await readLevel(server.worldDirectory).catch(() => null);
      if (level?.lastPlayed) await server.meta.update({ lastPlayed: level.lastPlayed });
    }
    await this.dependencies.prepare?.(server);
    this.connect(server);
    this.servers.set(id, server);
    if (swap === 'rolled-back') server.record('restored', { interrupted: 1 });
    await this.settleOrphan(server);
    this.publish(server);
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
    server.on('exit', exit => {
      this.emit('exit', server, exit);
      this.considerRestart(server, exit);
    });
  }

  private async settleOrphan(server: ManagedServer): Promise<void> {
    const session = await readSession(server.directory);
    if (!session) return;
    const conclude = async (): Promise<void> => {
      const final = (await readSession(server.directory)) ?? session;
      const interrupted = final.managerLost || final.endedAt === null;
      if (interrupted) {
        await server.meta.update({
          lastExit:
            final.endedAt === null || final.forced
              ? { at: final.startedAt, outcome: 'interrupted' }
              : { at: final.endedAt, outcome: 'manager-lost' },
        });
      }
      await clearSession(server.directory);
      await server.refreshFacts();
    };
    const alive = (): boolean =>
      [session.guardPid, session.javaPid].some(pid => isStillRunning(pid, session.startedAt));
    if (session.endedAt !== null || !alive()) return conclude();

    server.awaitOrphan(() => {
      const { javaPid, startedAt } = session;
      if (javaPid && isStillRunning(javaPid, startedAt)) endProcessTree(javaPid);
    });
    const timer = setInterval(() => {
      void readSession(server.directory).then(async current => {
        if (current?.endedAt === null && alive()) return;
        clearInterval(timer);
        await conclude();
        server.settleOrphan();
      });
    }, ORPHAN_POLL_MS);
  }

  assertIdle(server: ManagedServer): void {
    if (server.state !== 'stopped') throw new AppError('server-running');
    if (this.tasks.forServer(server.id) || this.startingUp.has(server.id))
      throw new AppError('server-busy');
  }

  async start(id: string): Promise<void> {
    const server = this.get(id);
    this.assertIdle(server);
    this.cancelRestart(id);
    this.startingUp.add(id);
    try {
      await server.refreshFacts();
      await this.recoverMods(server.directory, server.facts);
      await this.checkStartable(server);
      const command = await this.prepareJava(server);
      server.launch(command, this.dependencies.guard);
    } finally {
      this.startingUp.delete(id);
    }
  }

  private async checkStartable(server: ManagedServer): Promise<void> {
    const { facts } = server;
    if (!facts.eulaAccepted) throw new AppError('eula-required');
    if (facts.jar === null && !['forge', 'neoforge'].includes(facts.kind))
      throw new AppError('jar-missing');
    await this.assertWorldFits(server, facts.version, facts.dataVersion);
    const owner = this.all().find(
      other => other !== server && other.state !== 'stopped' && other.facts.port === facts.port,
    );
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

  private async prepareJava(server: ManagedServer): Promise<LaunchCommand> {
    const command = await readCommand(server.directory);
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
    if (command.java !== resolved.java) await writeCommand(server.directory, resolved);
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
    await this.get(id).stop();
  }

  async restart(id: string): Promise<void> {
    await this.stop(id);
    await this.start(id);
  }

  async kill(id: string): Promise<void> {
    this.cancelRestart(id);
    await this.get(id).kill();
  }

  async stopAll(): Promise<void> {
    for (const id of [...this.restartTimers.keys()]) this.cancelRestart(id);
    while (this.startingUp.size > 0) await new Promise(resolve => setTimeout(resolve, 100));
    const active = this.all().filter(server => server.state !== 'stopped');
    await Promise.all(active.map(server => server.stop().catch(() => server.exited())));
    await Promise.all(this.all().map(server => server.meta.settled()));
  }

  private cancelRestart(id: string): void {
    clearTimeout(this.restartTimers.get(id));
    this.restartTimers.delete(id);
  }

  private considerRestart(server: ManagedServer, exit: LastExit): void {
    const wasUsable = exit.diagnosis !== undefined && server.readyAt !== undefined;
    if (exit.outcome !== 'crashed' || !wasUsable || !server.meta.options.autoRestart) return;
    const recent = (this.restarts.get(server.id) ?? []).filter(
      at => at > Date.now() - RESTART_WINDOW_MS,
    );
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
      this.start(server.id).catch((error: unknown) => {
        server.record('crashed', { cause: error instanceof AppError ? error.code : 'unknown' });
      });
    }, RESTART_DELAY_MS);
    this.restartTimers.set(server.id, timer);
  }

  async launchSettings(id: string): Promise<{ settings: LaunchSettings; java: JavaStatus }> {
    const server = this.get(id);
    const { java } = this.dependencies;
    const command = await readCommand(server.directory);
    const required = server.facts.version ? await javaFor(server.facts.version) : 8;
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
      java: {
        required,
        recommended,
        downloadable: true,
        ...(major === undefined ? {} : { inUse: { major, path, managed } }),
      },
    };
  }

  async setLaunchSettings(id: string, settings: LaunchSettings): Promise<void> {
    const server = this.get(id);
    if (settings.javaPath !== undefined && !(await probeJava(settings.javaPath))) {
      throw new AppError('java-unavailable', { major: 0 });
    }
    await writeCommand(
      server.directory,
      applyLaunchSettings(await readCommand(server.directory), settings),
    );
    if (server.state !== 'stopped') server.restartNeeded = true;
    this.publish(server);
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
    const server = this.get(id);
    this.assertIdle(server);
    this.cancelRestart(id);
    await this.tasks.run('delete', id, async context => {
      context.stage('finishing', false);
      await server.meta.settled();
      await this.dependencies.release?.(server.worldDirectory);
      await this.dependencies.trash(server.directory);
    });
    this.forget(id);
  }

  suggestPort(): Promise<number> {
    return suggestPort(new Set(this.all().map(server => server.facts.port)));
  }
}
