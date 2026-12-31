import { randomUUID } from 'node:crypto';
import { cp, mkdir, writeFile } from 'node:fs/promises';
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
} from '@shared/types';
import { resolveServer } from '../catalog';
import { directorySize, exists, freeSpace, removeTree, renameWithRetry } from '../files';
import { downloadFile } from '../http';
import {
  applyLaunchSettings,
  DEFAULT_COMMAND,
  readCommand,
  SCRIPT_NAME,
  writeCommand,
} from '../launchScript';
import { worldFolders } from '../layout';
import { suggestPort } from '../ports';
import { updateProperties } from '../propertiesFile';
import { ServerProcess, type ExitInfo } from '../serverProcess';
import { clearSession } from '../session';
import { Swap } from '../swap';
import { compareVersions, isReleaseId, recommendedJava } from '../version';
import { copyTree, copyWorldInto, inspectWorldSource, type WorldCandidate } from '../worldSource';
import type { BackupService } from './BackupService';
import { DIAGNOSIS_LINES, type ManagedServer } from './ManagedServer';
import { MetaStore } from './meta';
import { describeSituation } from './situation';
import { STAGING_PREFIX, type ServerManager } from './ServerManager';
import type { TaskContext } from './tasks';

const JAR_NAME = 'server.jar';
const FIRST_RUN_LIMIT_MS = 10 * 60_000;
const TRIAL_PORT = 41_000;
const SPARE_BYTES = 500 * 1024 * 1024;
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

export class Provisioner {
  private readonly imports = new Map<string, PendingImport>();

  constructor(
    private readonly manager: ServerManager,
    private readonly backups: BackupService,
  ) {}

  create(request: CreateRequest): Promise<string> {
    return this.manager.tasks.run('create', undefined, context =>
      this.build(request, context, () => Promise.resolve({})),
    );
  }

  async inspect(source: string): Promise<ImportPreview> {
    const candidates = await inspectWorldSource(source);
    const token = randomUUID();
    this.imports.clear();
    this.imports.set(token, { source, candidates });
    const [first] = candidates;
    if (!first) throw new AppError('archive-no-world');
    const worldName = plainName(first.level.levelName ?? '') || first.label;
    return {
      token,
      suggestedName: /^world\d*$/i.test(first.label) ? worldName : first.label,
      worldName,
      size: first.size,
      hasDatapacks: first.hasDatapacks,
      hasResourcePack: first.hasResourcePack,
      candidates: candidates.map(candidate => candidate.label),
      ...(first.level.versionName ? { version: first.level.versionName } : {}),
      ...(first.level.dataVersion ? { dataVersion: first.level.dataVersion } : {}),
    };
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
    return this.manager.tasks.run('import', undefined, context =>
      this.build(
        request,
        context,
        async directory => {
          context.stage('extracting');
          await copyWorldInto(source, candidate, directory, 'world', {
            signal: context.signal,
            onProgress: (done, total) => context.progress(done, total),
          });
          return worldProperties(candidate);
        },
        true,
      ),
    );
  }

  private async build(
    request: NewServer,
    context: TaskContext,
    addContent: (directory: string) => Promise<Record<string, string>>,
    veiled = false,
  ): Promise<string> {
    if (!request.acceptEula) throw new AppError('eula-required');
    const id = this.folderFor(request);
    const root = this.manager.directory;
    const destination = join(root, id);
    if (await exists(destination)) throw new AppError('name-taken', { name: request.name.trim() });
    await mkdir(root, { recursive: true });

    const staging = join(root, STAGING_PREFIX + randomUUID());
    await mkdir(staging);
    try {
      const java = await this.prepareProgram(
        request.kind,
        request.version,
        join(staging, JAR_NAME),
        context,
      );
      const properties = await addContent(staging);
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
      const meta = await MetaStore.load(staging);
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
  ): Promise<string> {
    context.stage('resolving');
    const download = await resolveServer(kind, version);
    const java = await this.manager.installJava(recommendedJava(download.javaMajor), context);
    context.stage('downloading');
    await downloadFile(download.url, destination, {
      ...download.verification,
      signal: context.signal,
      onProgress: (done, total) => context.progress(done, total),
    });
    return java;
  }

  async upgrade(id: string, kind: CreatableKind, version: string): Promise<void> {
    const server = this.manager.get(id);
    this.manager.assertIdle(server);
    const { facts } = server;
    if (!kindsReachableFrom(facts.kind).includes(kind)) {
      throw new AppError('kind-change-refused', { from: facts.kind, to: kind });
    }
    if (isReleaseId(facts.version) && compareVersions(version, facts.version) < 0) {
      throw new AppError('downgrade-refused', { from: facts.version, to: version });
    }
    await this.manager.assertWorldFits(server, version);
    await this.manager.tasks.run('upgrade', id, async context => {
      const previous = facts.version;
      await this.backups.write(server, 'before-upgrade', '', context);
      await this.replaceProgram(server, kind, version, context);
      await server.refreshFacts();
      server.record('upgraded', { from: previous, to: server.facts.version });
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
    await swap.prepare();
    try {
      const java = await this.prepareProgram(kind, version, join(swap.stage, JAR_NAME), context);
      context.stage('replacing');
      const worlds: string[] = [];
      for (const folder of worldFolders(facts.worldName)) {
        if (await exists(join(directory, folder))) worlds.push(folder);
      }
      await this.stageWorlds(directory, swap.stage, worlds, context);
      for (const file of ['server.properties', SCRIPT_NAME]) {
        if (await exists(join(directory, file)))
          await cp(join(directory, file), join(swap.stage, file));
      }
      const command = await readCommand(directory);
      const keepsCustomJava =
        command.java !== 'java' && !this.manager.dependencies.java.owns(command.java);
      await writeCommand(swap.stage, {
        ...command,
        java: keepsCustomJava ? command.java : java,
        target: ['-jar', JAR_NAME],
      });
      const oldJar = facts.jar && facts.jar !== JAR_NAME ? [facts.jar] : [];
      await this.manager.dependencies.release?.(server.worldDirectory);
      await swap.apply(
        [JAR_NAME, ...oldJar, SCRIPT_NAME, 'server.properties', ...worldFolders(facts.worldName)],
        () => this.trialRun(server, context),
      );
    } catch (error) {
      await swap.discard();
      throw error;
    }
  }

  private async stageWorlds(
    from: string,
    to: string,
    folders: string[],
    context: TaskContext,
  ): Promise<void> {
    const sizes = await Promise.all(folders.map(folder => directorySize(join(from, folder))));
    const total = sizes.reduce((sum, size) => sum + size, 0);
    if ((await freeSpace(from)) < total + SPARE_BYTES) throw new AppError('disk-full');
    let before = 0;
    for (const [index, folder] of folders.entries()) {
      await copyTree(join(from, folder), join(to, folder), {
        signal: context.signal,
        onProgress: done => context.progress(before + done, total),
      });
      before += sizes[index] ?? 0;
    }
  }

  private async trialRun(server: ManagedServer, context: TaskContext): Promise<void> {
    context.stage('first-run');
    const { directory } = server;
    const command = await readCommand(directory);
    const port = await suggestPort(
      new Set(this.manager.all().map(other => other.facts.port)),
      TRIAL_PORT,
    );
    const child = new ServerProcess({
      directory,
      java: command.java,
      args: [...command.jvmArgs, ...command.target, 'nogui', '--port', String(port)],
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
    await clearSession(directory);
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
