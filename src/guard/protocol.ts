export interface GuardConfig {
  java: string;
  args: string[];
  directory: string;
  sessionFile: string;
}

export interface SessionRecord {
  guardPid: number;
  javaPid: number | null;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  managerLost: boolean;
  forced: boolean;
}

export type GuardCommand = { type: 'line'; text: string } | { type: 'kill' };

export type GuardMessage =
  | { type: 'started'; pid: number }
  | { type: 'failed'; reason: string }
  | { type: 'exited'; code: number | null; forced: boolean };
