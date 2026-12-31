import type { ConsoleLine, LineKind, LineLevel } from '@shared/types';
import { classify } from './classify';
import { readHeader } from './header';
import { LAUNCH_ERROR, LAUNCH_WARNING, TRACE } from './phrases';
import { createRoster } from './roster';
import { stripColorCodes, stripTerminalCodes } from './text';

export interface LineParser {
  parse(raw: string, at: number): ConsoleLine;
  command(text: string, at: number): ConsoleLine;
}

const RELAYED_PREFIX = 'System chat: ';

interface Context {
  level?: LineLevel;
  thread?: string;
  kind: LineKind;
}

const levelWithoutHeader = (text: string, previous: LineLevel | undefined): LineLevel => {
  if (LAUNCH_ERROR.test(text)) return 'error';
  if (LAUNCH_WARNING.test(text)) return 'warn';
  return previous ?? (TRACE.test(text) ? 'error' : 'info');
};

export const createLineParser = (firstSeq = 1): LineParser => {
  const roster = createRoster();
  let seq = firstSeq;
  let previous: Context = { kind: 'system' };

  const continueLine = (raw: string, at: number): ConsoleLine => {
    const text = stripColorCodes(raw);
    const { thread } = previous;
    const level = levelWithoutHeader(text, previous.level);
    const kind = TRACE.test(text) || previous.kind === 'trace' ? 'trace' : 'system';
    previous = { ...previous, level, kind };
    return { seq: seq++, at, level, kind, raw, text, ...(thread ? { thread } : {}) };
  };

  return {
    parse(line, at) {
      const raw = stripTerminalCodes(line);
      const header = readHeader(raw);
      if (!header) return continueLine(raw, at);
      const body = stripColorCodes(header.body);
      const text = body.startsWith(RELAYED_PREFIX) ? body.slice(RELAYED_PREFIX.length) : body;
      const { level, thread } = header;
      const classified =
        level === 'info' && !TRACE.test(text)
          ? classify(text, roster)
          : { kind: TRACE.test(text) ? ('trace' as const) : ('system' as const) };
      previous = { level, kind: classified.kind, ...(thread ? { thread } : {}) };
      return { seq: seq++, at, level, raw, text, ...classified, ...(thread ? { thread } : {}) };
    },
    command: (text, at) => ({ seq: seq++, at, level: 'info', kind: 'command', raw: text, text }),
  };
};
