import { EventEmitter } from 'node:events';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { createLineParser, createLogClock, type LineParser } from '@lib/console';
import { diagnose } from '@lib/diagnose';
import { AppError } from '@shared/errors';
import type {
  ConsoleLine,
  Diagnosis,
  LastExit,
  MetricSample,
  MetricsSnapshot,
  OnlinePlayer,
  ServerEvent,
  ServerKind,
  ServerState,
} from '@shared/types';
import { findServerJar, identifyServer, splitFolderName } from '../detect';
import { exists, isMissing, readTextIfExists } from '../files';
import {
  propertyOverrides,
  readCommand,
  toLaunchSettings,
  type LaunchCommand,
} from '../launchScript';
import { UsageMeter } from '../metrics';
import { readProperties, updateProperties } from '../propertiesFile';
import { ServerProcess, type ExitInfo, type GuardLauncher } from '../serverProcess';
import { clearSession } from '../session';
import { atLeast } from '../version';
import { findDimensions, isWorldDirectory } from '../world/level';
import type { MetaStore } from './meta';
import { describeSituation } from './situation';

const CONSOLE_LIMIT = 5_000;
const HISTORY_LIMIT_BYTES = 4 * 1024 * 1024;
const METRIC_LIMIT = 720;
const METRIC_INTERVAL_MS = 2_500;
const SLOW_STOP_MS = 2 * 60_000;
export const DIAGNOSIS_LINES = 1_500;
const UTF8_CONSOLE = '-Dfile.encoding=UTF-8';
const TICK_COMMAND_SINCE = '1.20.3';

interface Query {
  patterns: RegExp[];
  collected: string[];
  finish: (lines: string[]) => void;
}

export interface ServerFacts {
  kind: ServerKind;
  version: string;
  dataVersion?: number;
  jar: string | null;
  worldName: string;
  hasWorld: boolean;
  port: number;
  maxPlayers: number;
  gamemode: string;
  difficulty: string;
  eulaAccepted: boolean;
  onlineMode: boolean;
  whitelist: boolean;
}

interface Events {
  change: [];
  lines: [ConsoleLine[]];
  event: [ServerEvent];
  metric: [MetricSample];
  exit: [LastExit];
  fault: [unknown];
  'stop-slow': [];
}

const nameOnDisk = async (directory: string, name: string): Promise<string> => {
  const names = await readdir(directory);
  if (names.includes(name)) return name;
  return names.find(other => other.toLowerCase() === name.toLowerCase()) ?? name;
};

const holdsWorld = async (directory: string): Promise<boolean> =>
  (await isWorldDirectory(directory)) || (await findDimensions(directory)).length > 0;

const readTail = async (path: string): Promise<{ text: string; modifiedAt: number } | null> => {
  const file = await open(path, 'r').catch((error: unknown) => {
    if (isMissing(error)) return null;
    throw error;
  });
  if (!file) return null;
  try {
    const { size, mtimeMs } = await file.stat();
    const start = Math.max(0, size - HISTORY_LIMIT_BYTES);
    const { buffer, bytesRead } = await file.read(
      Buffer.alloc(size - start),
      0,
      size - start,
      start,
    );
    const text = buffer.toString('utf8', 0, bytesRead);
    return { text: start === 0 ? text : text.slice(text.indexOf('\n') + 1), modifiedAt: mtimeMs };
  } finally {
    await file.close();
  }
};

export class ManagedServer extends EventEmitter<Events> {
  state: ServerState = 'stopped';
  startedAt: number | undefined;
  readyAt: number | undefined;
  restartNeeded = false;
  stopRequested = false;
  readonly players = new Map<string, OnlinePlayer>();
  emptySince: number | undefined;

  private process: ServerProcess | null = null;
  private parser: LineParser = createLineParser();
  private readonly console: ConsoleLine[] = [];
  private outbox: ConsoleLine[] = [];
  private outboxTimer: NodeJS.Timeout | null = null;
  private samples: MetricSample[] = [];
  private metricTimer: NodeJS.Timeout | null = null;
  private slowStopTimer: NodeJS.Timeout | null = null;
  private memoryLimit = 0;
  private lastTick: number | undefined;
  private readonly queries = new Set<Query>();
  private killOrphan: (() => void) | null = null;
  private exitWaiters: (() => void)[] = [];
  watched = false;

  constructor(
    readonly id: string,
    readonly directory: string,
    readonly meta: MetaStore,
    public facts: ServerFacts,
  ) {
    super();
  }

  static async readFacts(id: string, directory: string): Promise<ServerFacts> {
    const [properties, script, eula] = await Promise.all([
      readProperties(directory),
      readCommand(directory).catch((): LaunchCommand | null => null),
      readTextIfExists(join(directory, 'eula.txt')),
    ]);
    const jar = await findServerJar(
      directory,
      script?.target[0] === '-jar' ? script.target[1] : undefined,
    );
    const identity = await identifyServer(directory, jar);
    const overrides = script ? propertyOverrides(script) : {};
    const worldName = await nameOnDisk(
      directory,
      overrides['level-name'] ?? (properties.get('level-name') || 'world'),
    );
    const { version } = splitFolderName(id);
    return {
      kind: identity.kind,
      version: identity.version ?? version ?? '',
      ...(identity.dataVersion === undefined ? {} : { dataVersion: identity.dataVersion }),
      jar,
      worldName,
      hasWorld: await holdsWorld(join(directory, worldName)),
      port: Number(overrides['server-port'] ?? properties.get('server-port')) || 25565,
      maxPlayers: Number(properties.get('max-players')) || 20,
      gamemode: properties.get('gamemode') ?? 'survival',
      difficulty: properties.get('difficulty') ?? 'easy',
      eulaAccepted: /^\s*eula\s*=\s*true\s*$/im.test(eula ?? ''),
      onlineMode: properties.get('online-mode') !== 'false',
      whitelist: properties.get('white-list') === 'true',
    };
  }

  get name(): string {
    return this.meta.data.name ?? splitFolderName(this.id).name;
  }

  get worldDirectory(): string {
    return join(this.directory, this.facts.worldName);
  }

  async refreshFacts(): Promise<void> {
    this.facts = await ManagedServer.readFacts(this.id, this.directory);
    this.emit('change');
  }

  launch(command: LaunchCommand, guard: GuardLauncher): void {
    if (this.state !== 'stopped') throw new AppError('server-running');
    this.parser = createLineParser();
    this.console.length = 0;
    this.samples = [];
    this.lastTick = undefined;
    this.players.clear();
    this.memoryLimit = toLaunchSettings(command).maxMemoryMb;
    this.startedAt = Date.now();
    this.readyAt = undefined;
    this.restartNeeded = false;
    this.stopRequested = false;
    this.state = 'starting';

    const child = new ServerProcess({
      directory: this.directory,
      java: command.java,
      args: [UTF8_CONSOLE, ...command.jvmArgs, ...command.target, ...command.programArgs],
      guard,
    });
    this.process = child;
    child.on('line', line => this.receive(line));
    child.on('started', pid => this.startMetrics(pid));
    child.on('exit', info => void this.finish(info));
    this.emit('change');
  }

  private receive(raw: string): void {
    const line = this.parser.parse(raw, Date.now());
    if (this.answerQuery(line.text)) return;
    this.console.push(line);
    this.trimConsole();
    this.outbox.push(line);
    this.outboxTimer ??= setTimeout(() => this.flush(), 40);
    this.interpret(line);
  }

  private trimConsole(): void {
    if (this.console.length > CONSOLE_LIMIT)
      this.console.splice(0, this.console.length - CONSOLE_LIMIT);
  }

  private flush(): void {
    if (this.outboxTimer) clearTimeout(this.outboxTimer);
    this.outboxTimer = null;
    if (this.outbox.length === 0) return;
    this.emit('lines', this.outbox);
    this.outbox = [];
  }

  private interpret(line: ConsoleLine): void {
    const player = line.player;
    switch (line.kind) {
      case 'ready':
        if (this.state !== 'starting') return;
        this.state = 'running';
        this.readyAt = line.at;
        this.facts = { ...this.facts, hasWorld: true };
        this.emptySince = line.at;
        this.record('ready', {
          seconds: Math.round((line.at - (this.startedAt ?? line.at)) / 1000),
        });
        break;
      case 'stopping':
        if (this.state !== 'stopping') this.enterStopping();
        break;
      case 'join':
        if (!player || this.players.has(player)) return;
        this.players.set(player, { name: player, since: line.at });
        this.emptySince = undefined;
        void this.meta.update({ lastPlayed: line.at, playedSinceBackup: true });
        this.record('join', { player });
        break;
      case 'leave':
        if (!player || !this.players.delete(player)) return;
        if (this.players.size === 0) this.emptySince = line.at;
        void this.meta.update({ lastPlayed: line.at });
        this.record('leave', { player });
        break;
      case 'advancement':
      case 'death':
        this.record(line.kind, { player: player ?? '', text: line.text });
        return;
      case 'system':
      case 'chat':
      case 'command':
      case 'command-result':
      case 'trace':
        return;
    }
    this.emit('change');
  }

  record(kind: ServerEvent['kind'], params: ServerEvent['params'] = {}): void {
    const event: ServerEvent = { at: Date.now(), kind, params };
    void this.meta.addEvent(event);
    this.emit('event', event);
  }

  private enterStopping(): void {
    this.state = 'stopping';
    this.slowStopTimer = setInterval(() => this.emit('stop-slow'), SLOW_STOP_MS);
    this.emit('change');
  }

  private active(): ServerProcess {
    if (!this.process) throw new AppError('server-not-running');
    return this.process;
  }

  send(command: string): void {
    const text = command.replace(/[\r\n]+/g, ' ').trim();
    if (!text) return;
    this.active().write(text);
  }

  runCommand(command: string): void {
    this.send(command);
    const line = this.parser.command(command.trim(), Date.now());
    this.console.push(line);
    this.trimConsole();
    this.outbox.push(line);
    this.flush();
  }

  stop(): Promise<void> {
    if (this.state === 'stopped') return Promise.resolve();
    this.stopRequested = true;
    if (this.state !== 'stopping') {
      this.active().write('stop');
      this.enterStopping();
    }
    return this.exited();
  }

  awaitOrphan(kill: () => void): void {
    this.killOrphan = kill;
    this.enterStopping();
  }

  settleOrphan(): void {
    this.killOrphan = null;
    if (this.slowStopTimer) clearInterval(this.slowStopTimer);
    this.slowStopTimer = null;
    this.state = 'stopped';
    this.emit('change');
    this.releaseWaiters();
  }

  private releaseWaiters(): void {
    this.exitWaiters.forEach(resolve => resolve());
    this.exitWaiters = [];
  }

  kill(): Promise<void> {
    if (this.state === 'stopped') return Promise.resolve();
    if (this.killOrphan) this.killOrphan();
    else this.active().kill();
    return this.exited();
  }

  exited(): Promise<void> {
    return this.state === 'stopped'
      ? Promise.resolve()
      : new Promise(resolve => this.exitWaiters.push(resolve));
  }

  private async finish(info: ExitInfo): Promise<void> {
    const clean = info.code === 0 && this.state === 'stopping';
    if (this.metricTimer) clearInterval(this.metricTimer);
    if (this.slowStopTimer) clearInterval(this.slowStopTimer);
    this.metricTimer = null;
    this.slowStopTimer = null;
    this.process = null;
    this.state = 'stopping';
    this.flush();
    for (const query of this.queries) query.finish(query.collected);
    this.players.clear();
    this.emptySince = undefined;
    this.emit('change');

    const diagnosis =
      clean || info.forced ? undefined : await this.attempt(() => this.explain(info));
    const exit: LastExit = {
      at: Date.now(),
      outcome: info.forced ? 'forced' : clean ? 'clean' : 'crashed',
      ...(diagnosis ? { diagnosis } : {}),
    };
    await this.attempt(() => this.meta.update({ lastExit: exit }));
    await this.attempt(() => clearSession(this.directory));
    await this.attempt(() => this.applyPendingProperties());
    await this.attempt(async () => {
      this.facts = await ManagedServer.readFacts(this.id, this.directory);
    });
    this.state = 'stopped';
    this.startedAt = undefined;
    this.record(exit.outcome === 'crashed' ? 'crashed' : 'stopped', {
      cause: diagnosis?.cause ?? '',
    });
    this.emit('change');
    this.emit('exit', exit);
    this.releaseWaiters();
  }

  private attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
    return work().catch((error: unknown) => {
      this.emit('fault', error);
      return undefined;
    });
  }

  private async applyPendingProperties(): Promise<void> {
    const { pendingProperties } = this.meta.data;
    if (Object.keys(pendingProperties).length === 0) return;
    await updateProperties(this.directory, pendingProperties);
    await this.meta.update({ pendingProperties: {} });
  }

  private async explain(info: ExitInfo): Promise<Diagnosis> {
    const crashReport = await this.newestCrashReport();
    return diagnose({
      lines: this.console.slice(-DIAGNOSIS_LINES).map(line => line.raw),
      exitCode: info.code,
      stage: this.readyAt === undefined ? 'starting' : 'running',
      port: this.facts.port,
      memoryMb: this.memoryLimit,
      ...(await describeSituation(this.directory, this.facts)),
      ...(info.failure ? { spawnFailure: info.failure } : {}),
      ...(crashReport ? { crashReport } : {}),
    });
  }

  private async newestCrashReport(): Promise<string | undefined> {
    const folder = join(this.directory, 'crash-reports');
    if (!(await exists(folder))) return undefined;
    const reports = await Promise.all(
      (await readdir(folder))
        .filter(name => name.endsWith('.txt'))
        .map(async name => ({
          path: join(folder, name),
          at: (await stat(join(folder, name))).mtimeMs,
        })),
    );
    const newest = reports.sort((a, b) => b.at - a.at)[0];
    return newest && newest.at >= (this.startedAt ?? Infinity)
      ? readFile(newest.path, 'utf8')
      : undefined;
  }

  query(command: string, patterns: RegExp[], timeoutMs = 3_000): Promise<string[]> {
    if (this.state !== 'running') return Promise.resolve([]);
    return new Promise(resolve => {
      const timer = setTimeout(() => query.finish(query.collected), timeoutMs);
      const query: Query = {
        patterns: [...patterns],
        collected: [],
        finish: lines => {
          clearTimeout(timer);
          this.queries.delete(query);
          resolve(lines);
        },
      };
      this.queries.add(query);
      this.send(command);
    });
  }

  private answerQuery(text: string): boolean {
    for (const query of this.queries) {
      const index = query.patterns.findIndex(pattern => pattern.test(text));
      if (index === -1) continue;
      query.patterns.splice(index, 1);
      query.collected.push(text);
      if (query.patterns.length === 0) query.finish(query.collected);
      return true;
    }
    return false;
  }

  waitForSystemLine(pattern: RegExp, timeoutMs: number): Promise<boolean> {
    this.flush();
    return new Promise(resolve => {
      const done = (found: boolean): void => {
        clearTimeout(timer);
        this.off('lines', check);
        this.off('exit', abandon);
        resolve(found);
      };
      const check = (lines: ConsoleLine[]): void => {
        if (lines.some(line => line.kind === 'system' && pattern.test(line.text))) done(true);
      };
      const abandon = (): void => done(false);
      const timer = setTimeout(abandon, timeoutMs);
      this.on('lines', check);
      this.on('exit', abandon);
    });
  }

  get reportsTickTime(): boolean {
    return this.facts.version !== '' && atLeast(this.facts.version, TICK_COMMAND_SINCE);
  }

  private startMetrics(pid: number): void {
    const meter = new UsageMeter(pid, availableParallelism());
    let round = 0;
    this.metricTimer = setInterval(() => {
      const usage = meter.sample();
      if (!usage) return;
      const sample: MetricSample = {
        ...usage,
        ...(this.lastTick === undefined ? {} : { tick: this.lastTick }),
      };
      this.lastTick = undefined;
      this.samples.push(sample);
      if (this.samples.length > METRIC_LIMIT) this.samples.shift();
      this.emit('metric', sample);
      if (this.watched && this.reportsTickTime && round++ % 2 === 0) void this.measureTick();
    }, METRIC_INTERVAL_MS);
  }

  private async measureTick(): Promise<void> {
    const lines = await this.query('tick query', [
      /^(?:The game is running|The game is frozen|Tick rate is|The game is sprinting|The game can't keep up)/i,
      /^Target tick rate/i,
      /^Average time per tick/i,
      /^Percentiles/i,
    ]);
    const average = lines
      .map(line => /Average time per tick: ([\d.]+)/i.exec(line)?.[1])
      .find(Boolean);
    this.lastTick = average === undefined ? undefined : Number(average);
  }

  metrics(): MetricsSnapshot {
    return {
      samples: [...this.samples],
      memoryLimit: this.memoryLimit,
      tickSource: this.reportsTickTime ? 'command' : 'unavailable',
    };
  }

  async history(): Promise<ConsoleLine[]> {
    if (this.console.length > 0) return [...this.console];
    const log =
      (await readTail(join(this.directory, 'logs', 'latest.log'))) ??
      (await readTail(join(this.directory, 'server.log')));
    if (!log) return [];
    const parser = createLineParser();
    const timeOf = createLogClock(log.modifiedAt);
    return log.text
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-CONSOLE_LIMIT)
      .map(raw => parser.parse(raw, timeOf(raw)));
  }
}
