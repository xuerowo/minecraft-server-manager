import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { GuardCommand, GuardConfig, GuardMessage, SessionRecord } from './protocol';

const ORPHAN_STOP_LIMIT_MS = 5 * 60_000;
const RENAME_ATTEMPTS = 40;
const RENAME_PAUSE_MS = 25;

const config = JSON.parse(process.argv[2] ?? '{}') as GuardConfig;

const session: SessionRecord = {
  guardPid: process.pid,
  javaPid: null,
  startedAt: Date.now(),
  endedAt: null,
  exitCode: null,
  managerLost: false,
  forced: false,
};

const saveSession = (): void => {
  const temporary = `${config.sessionFile}.tmp`;
  mkdirSync(dirname(config.sessionFile), { recursive: true });
  writeFileSync(temporary, JSON.stringify(session));
  for (let attempt = 0; attempt < RENAME_ATTEMPTS; attempt++) {
    try {
      renameSync(temporary, config.sessionFile);
      return;
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RENAME_PAUSE_MS);
    }
  }
};

const notify = (message: GuardMessage): Promise<void> =>
  new Promise(resolve => {
    if (!process.connected || !process.send) resolve();
    else process.send(message, undefined, undefined, () => resolve());
  });

const server = spawn(config.java, config.args, {
  cwd: config.directory,
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});

const relay = (source: NodeJS.ReadableStream, target: NodeJS.WriteStream): void => {
  source.on('data', (chunk: Buffer) => {
    if (!session.managerLost) target.write(chunk);
  });
};

const ignoreClosedPipe = (error: NodeJS.ErrnoException): void => {
  if (!['EPIPE', 'EOF', 'ERR_STREAM_DESTROYED', 'ECONNRESET'].includes(error.code ?? ''))
    throw error;
};

const kill = (): void => {
  session.forced = true;
  if (server.pid)
    spawnSync('taskkill', ['/F', '/T', '/PID', String(server.pid)], { windowsHide: true });
};

process.stdout.on('error', ignoreClosedPipe);
process.stderr.on('error', ignoreClosedPipe);
server.stdin.on('error', ignoreClosedPipe);
relay(server.stdout, process.stdout);
relay(server.stderr, process.stderr);

server.once('spawn', () => {
  session.javaPid = server.pid ?? null;
  saveSession();
  void notify({ type: 'started', pid: server.pid ?? 0 });
});

server.once('error', error => {
  void notify({ type: 'failed', reason: error.message }).then(() => process.exit(1));
});

server.once('close', code => {
  session.endedAt = Date.now();
  session.exitCode = code;
  saveSession();
  void notify({ type: 'exited', code, forced: session.forced }).then(() => process.exit(0));
});

process.on('message', (command: GuardCommand) => {
  if (command.type === 'kill') kill();
  else server.stdin.write(`${command.text}\n`);
});

process.once('disconnect', () => {
  if (server.exitCode !== null || session.endedAt !== null) return;
  session.managerLost = true;
  saveSession();
  server.stdin.write('save-on\nstop\n');
  setTimeout(kill, ORPHAN_STOP_LIMIT_MS).unref();
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const)
  process.on(signal, () => undefined);
