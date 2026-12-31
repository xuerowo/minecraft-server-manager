import { randomUUID } from 'node:crypto';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createLineParser } from '@lib/console';
import { diagnose } from '@lib/diagnose';
import { AppError } from '@shared/errors';
import type {
  CreatableKind,
  CreateRequest,
  ImportPreview,
  ImportRequest,
  ServerKind,
  WorldPreview,
} from '@shared/types';
import { otherWorldsIn } from '../backup';
import { resolveServer } from '../catalog';
import { identifyJar, type JarIdentity } from '../detect';
import { exists, removeTree, renameWithRetry } from '../files';
import { downloadFile } from '../http';
import {
  applyLaunchSettings,
  assertWorldInside,
  DEFAULT_COMMAND,
  readCommand,
  writeCommand,
} from '../launchScript';
import { classify, META_DIR } from '../layout';
import { suggestPort } from '../ports';
import { makePropertiesPortable, updateProperties } from '../propertiesFile';
import { ServerProcess, type ExitInfo } from '../serverProcess';
import { Swap } from '../swap';
import { compareVersions, isReleaseId, recommendedJava } from '../version';
import { copyTree, copyWorldInto, inspectWorldSource, type WorldCandidate } from '../worldSource';
import { readLevel } from '../world/level';
import { withZip } from '../zip';
import type { BackupService } from './BackupService';
import { DIAGNOSIS_LINES, type ManagedServer } from './ManagedServer';
import { MetaStore } from './meta';
import { describeSituation } from './situation';
import type { ServerManager } from './ServerManager';
import type { TaskContext } from './tasks';

const JAR_NAME = 'server.jar';
const FIRST_RUN_LIMIT_MS = 10 * 60_000;
const TRIAL_PORT = 41_000;
const IMPORTED_WORLD = 'world';
const LEFT_BEHIND = new Set([META_DIR, 'logs', 'crash-reports', 'backups', 'eula.txt']);
const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'];
const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];

const KIND_CHANGES: Partial<Record<ServerKind, CreatableKind[]>> = {
  vanilla: ['vanilla', 'paper', 'fabric'],
  unknown: ['vanilla', 'paper', 'fabric'],
  spigot: ['paper'],
  paper: ['paper'],
  fabric: ['fabric'],
};

export const kindsReachableFrom = (kind: ServerKind): CreatableKind[] => KIND_CHANGES[kind] ?? [];

type NewServer = Omit<CreateRequest, 'acceptEula'> & { acceptEula: boolean };

interface PendingImport {
  source: string;
  candidates: WorldCandidate[];
}

const worldProperties = ({ level }: WorldCandidate): Record<string, string> => ({
  'enable-command-block': 'true',
  'spawn-protection': '0',
  ...(level.gameType === undefined ? {} : { gamemode: GAMEMODES[level.gameType] ?? 'survival' }),
  ...(level.difficulty === undefined
    ? {}
    : { difficulty: DIFFICULTIES[level.difficulty] ?? 'normal' }),
  ...(level.hardcore ? { hardcore: 'true' } : {}),
});

const plainName = (text: string): string => text.replace(/§./g, '').replace(/\s+/g, ' ').trim();

const describeWorld = ({
  label,
  level: { levelName = '', versionName, dataVersion },
  size,
  hasDatapacks,
  hasResourcePack,
}: WorldCandidate): WorldPreview => {
  const isGeneric = (text: string): boolean => /^(world\d*)?$/i.test(text);
  const ownName = plainName(levelName);
  const worldName = isGeneric(ownName) ? label : ownName;
  return {
    label,
    suggestedName: isGeneric(label) ? worldName : label,
    worldName,
    size,
    hasDatapacks,
    hasResourcePack,
    ...(versionName ? { version: versionName } : {}),
    ...(dataVersion ? { dataVersion } : {}),
  };
};

export class Provisioner {
  private readonly imports = new Map<string, PendingImport>();

  constructor(
    private readonly manager: ServerManager,
    private readonly backups: BackupService,
  ) {}

  create(request: CreateRequest): Promise<string> {
    return this.manager.tasks.run(
      'create',
      undefined,
      context => this.build(request, context, () => Promise.resolve({})),
      request.name.trim(),
    );
  }

  async inspect(source: string): Promise<ImportPreview> {
    const candidates = await inspectWorldSource(source);
    const token = randomUUID();
    this.imports.clear();
    this.imports.set(token, { source, candidates });
    return { token, worlds: candidates.map(describeWorld) };
  }

  pending(token: string, worldIndex: number): { source: string; candidate: WorldCandidate } {
    const pending = this.imports.get(token);
    const candidate = pending?.candidates[worldIndex];
    if (!pending || !candidate) throw new AppError('archive-no-world');
    return { source: pending.source, candidate };
  }

  import(request: ImportRequest): Promise<string> {
    const { source, candidate } = this.pending(request.token, request.worldIndex);
    const { versionName } = candidate.level;
    if (
      versionName &&
      isReleaseId(versionName) &&
      compareVersions(request.version, versionName) < 0
    ) {
      throw new AppError('world-newer-than-server', {
        world: versionName,
        server: request.version,
      });
    }
    return this.manager.tasks.run(
      'import',
      undefined,
      context =>
        this.build(
          request,
          context,
          async (directory, identity) => {
            context.stage('extracting');
            await copyWorldInto(source, candidate, directory, IMPORTED_WORLD, {
              signal: context.signal,
              onProgress: (done, total) => context.progress(done, total),
            });
            const level = await readLevel(join(directory, IMPORTED_WORLD));
            this.manager.assertLevelFits(level, request.version, identity.dataVersion);
            return worldProperties(candidate);
          },
          true,
        ),
      request.name.trim(),
    );
  }

  private async build(
    request: NewServer,
    context: TaskContext,
    addContent: (directory: string, identity: JarIdentity) => Promise<Record<string, string>>,
    veiled = false,
  ): Promise<string> {
    if (!request.acceptEula) throw new AppError('eula-required');
    const id = this.folderFor(request);
    const root = this.manager.directory;
    const destination = join(root, id);
    if (await exists(destination)) throw new AppError('name-taken', { name: request.name.trim() });
    await mkdir(root, { recursive: true });

    const staging = join(root, `.worldstead-new-${randomUUID()}`);
    await mkdir(staging);
    try {
      const { java, identity } = await this.prepareProgram(
        request.kind,
        request.version,
        join(staging, JAR_NAME),
        context,
      );
      const properties = await addContent(staging, identity);
      context.stage('finishing', false);
      await writeFile(join(staging, 'eula.txt'), 'eula=true\r\n');
      await updateProperties(staging, {
        'server-port': String(request.port),
        motd: request.name.trim(),
        ...properties,
      });
      const maxMemoryMb = request.maxMemoryMb;
      const minMemoryMb = Math.min(1024, maxMemoryMb);
      await writeCommand(
        staging,
        applyLaunchSettings(DEFAULT_COMMAND, {
          minMemoryMb,
          maxMemoryMb,
          javaArgs: '',
          javaPath: java,
        }),
      );
      const meta = await MetaStore.load(staging, this.manager.dependencies.machine);
      await meta.update({ name: request.name.trim(), cover: { veiled } });
      await renameWithRetry(staging, destination);
    } catch (error) {
      await removeTree(staging);
      throw error;
    }
    context.attach(id);
    await this.manager.adopt(id);
    return id;
  }

  private folderFor({ name, version }: NewServer): string {
    const trimmed = name.trim();
    const safe = trimmed
      .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/, '')
      .trim();
    if (!safe || trimmed.length > 60) throw new AppError('name-invalid', { name: trimmed });
    return `${version}-${safe}`;
  }

  private async prepareProgram(
    kind: CreatableKind,
    version: string,
    destination: string,
    context: TaskContext,
  ): Promise<{ java: string; identity: JarIdentity }> {
    context.stage('resolving');
    const download = await context.unlessCancelled(resolveServer(kind, version));
    const java = await this.manager.installJava(recommendedJava(download.javaMajor), context);
    context.stage('downloading');
    await downloadFile(download.url, destination, {
      ...download.verification,
      signal: context.signal,
      onProgress: (done, total) => context.progress(done, total),
    });
    if (!download.verification.hash) await withZip(destination, zip => zip.verify());
    const identity = await identifyJar(destination);
    if (identity.kind !== kind) throw new AppError('download-corrupt');
    return { java, identity };
  }

  async upgrade(id: string, kind: CreatableKind, version: string): Promise<void> {
    await this.manager.reserve(id, async server => {
      const { facts } = server;
      if (!kindsReachableFrom(facts.kind).includes(kind))
        throw new AppError('kind-change-refused', { from: facts.kind, to: kind });
      if (isReleaseId(facts.version) && compareVersions(version, facts.version) < 0)
        throw new AppError('downgrade-refused', { from: facts.version, to: version });
      assertWorldInside(await readCommand(server.directory));
      await this.manager.assertWorldFits(server, version);
      await this.manager.tasks.run('upgrade', id, async context => {
        await this.backups.write(server, 'before-upgrade', '', context);
        await this.replaceProgram(server, kind, version, context);
        await server.refreshFacts();
        server.record('upgraded', { from: facts.version, to: server.facts.version });
      });
    });
  }

  private async replaceProgram(
    server: ManagedServer,
    kind: CreatableKind,
    version: string,
    context: TaskContext,
  ): Promise<void> {
    const { directory, facts } = server;
    const swap = new Swap(directory);
    try {
      await swap.prepare();
      const { java, identity } = await this.prepareProgram(
        kind,
        version,
        join(swap.stage, JAR_NAME),
        context,
      );
      await this.manager.assertWorldFits(server, version, identity.dataVersion);
      context.stage('copying');
      const otherWorlds = await otherWorldsIn(directory, facts.worldName);
      const copied = kind === 'paper' ? new Set<string>() : otherWorlds;
      await copyTree(directory, swap.stage, {
        signal: context.signal,
        accept: path => !['skip', 'program'].includes(classify(path, facts.worldName, copied)),
        onProgress: (done, total) => context.progress(done, total),
      });
      await makePropertiesPortable(swap.stage);
      const command = await readCommand(directory);
      const keepsCustomJava =
        command.java !== 'java' && !this.manager.dependencies.java.owns(command.java);
      await writeCommand(swap.stage, {
        ...command,
        java: keepsCustomJava ? command.java : java,
        target: ['-jar', JAR_NAME],
      });
      await this.trialRun(server, swap.stage, context);
      const results = (await readdir(swap.stage)).filter(
        name => !LEFT_BEHIND.has(name) && !otherWorlds.has(name),
      );
      const oldJar = facts.jar && facts.jar !== JAR_NAME ? [facts.jar] : [];
      context.stage('replacing', false);
      await this.manager.dependencies.release?.(server.worldDirectory);
      await swap.apply([...results, ...oldJar]);
    } catch (error) {
      await swap.discardStage();
      throw error;
    }
  }

  private async trialRun(
    server: ManagedServer,
    directory: string,
    context: TaskContext,
  ): Promise<void> {
    context.stage('first-run');
    const command = await readCommand(directory);
    const port = await suggestPort(
      new Set(this.manager.all().map(other => other.facts.port)),
      TRIAL_PORT,
    );
    const child = new ServerProcess({
      directory,
      java: command.java,
      args: [
        ...command.jvmArgs,
        ...command.target,
        ...command.programArgs.filter(arg => !/^(--)?nogui$/.test(arg)),
        'nogui',
        '--port',
        String(port),
      ],
      guard: this.manager.dependencies.guard,
    });
    const parser = createLineParser();
    const lines: string[] = [];
    let ready = false;
    let timedOut = false;
    const abort = (): void => child.kill();
    const exited = new Promise<ExitInfo>(resolve => child.once('exit', resolve));
    child.on('line', raw => {
      lines.push(raw);
      if (lines.length > DIAGNOSIS_LINES * 2) lines.splice(0, DIAGNOSIS_LINES);
      if (ready || parser.parse(raw, Date.now()).kind !== 'ready') return;
      ready = true;
      child.write('stop');
    });
    context.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, FIRST_RUN_LIMIT_MS);
    const exit = await exited;
    clearTimeout(timer);
    context.signal.removeEventListener('abort', abort);
    context.signal.throwIfAborted();
    if (timedOut) throw new AppError('start-timeout');
    if (ready && exit.code === 0) return;
    const diagnosis = diagnose({
      lines: lines.slice(-DIAGNOSIS_LINES),
      exitCode: exit.code,
      stage: 'starting',
      port,
      memoryMb: 0,
      ...(await describeSituation(directory, server.facts)),
      ...(exit.failure ? { spawnFailure: exit.failure } : {}),
    });
    throw new AppError('trial-run-failed', { cause: diagnosis.cause });
  }
}
