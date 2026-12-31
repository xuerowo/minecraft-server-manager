import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createLineDecoder } from '@lib/console';
import { AppError } from '@shared/errors';
import type { GuardCommand, GuardConfig, GuardMessage } from '../guard/protocol';
import { systemEncoding } from './encoding';
import { sessionFile } from './session';

export interface GuardLauncher {
  executable: string;
  script: string;
}

export interface ServerProcessOptions {
  directory: string;
  java: string;
  args: string[];
  guard: GuardLauncher;
}

export interface ExitInfo {
  code: number | null;
  forced: boolean;
  failure?: string;
}

interface Events {
  line: [string];
  started: [number];
  exit: [ExitInfo];
}

export class ServerProcess extends EventEmitter<Events> {
  private readonly child: ChildProcess;
  private exitInfo: ExitInfo | null = null;
  private failure: string | undefined;
  pid: number | null = null;

  constructor(options: ServerProcessOptions) {
    super();
    const config: GuardConfig = {
      java: options.java,
      args: options.args,
      directory: options.directory,
      sessionFile: sessionFile(options.directory),
    };
    this.child = spawn(options.guard.executable, [options.guard.script, JSON.stringify(config)], {
      cwd: options.directory,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    for (const stream of [this.child.stdout, this.child.stderr]) {
      if (!stream) continue;
      const decoder = createLineDecoder(systemEncoding());
      const relay = (lines: string[]): void => lines.forEach(line => this.emit('line', line));
      stream.on('data', (chunk: Buffer) => relay(decoder.push(chunk)));
      stream.once('end', () => relay(decoder.flush()));
    }
    this.child.on('message', message => this.receive(message as GuardMessage));
    this.child.once('error', error =>
      this.finish({ code: null, forced: false, failure: error.message }),
    );
    this.child.once('close', () => {
      this.finish(
        this.exitInfo ?? {
          code: null,
          forced: false,
          ...(this.failure ? { failure: this.failure } : {}),
        },
      );
    });
  }

  private receive(message: GuardMessage): void {
    switch (message.type) {
      case 'started':
        this.pid = message.pid;
        this.emit('started', message.pid);
        break;
      case 'failed':
        this.failure = message.reason;
        break;
      case 'exited':
        this.exitInfo = { code: message.code, forced: message.forced };
        break;
    }
  }

  private finished = false;

  private finish(info: ExitInfo): void {
    if (this.finished) return;
    this.finished = true;
    this.pid = null;
    this.emit('exit', info);
  }

  private command(command: GuardCommand): void {
    if (this.finished || !this.child.connected) throw new AppError('server-not-running');
    this.child.send(command);
  }

  write(text: string): void {
    this.command({ type: 'line', text });
  }

  kill(): void {
    this.command({ type: 'kill' });
  }
}
