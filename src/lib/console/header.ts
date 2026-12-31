import type { LineLevel } from '@shared/types';

export interface Header {
  level: LineLevel;
  thread?: string;
  body: string;
}

const LEVEL = 'TRACE|DEBUG|INFO|WARN|ERROR|FATAL';
const COMPACT = new RegExp(`^\\[\\d{2}:\\d{2}:\\d{2} (${LEVEL})\\]: ?(.*)$`, 's');
const STANDARD = new RegExp(
  `^\\[(?:[^\\]\\s]+ )?\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d{3})?\\] \\[(.+?)/(${LEVEL})\\](?: \\[[^\\]]*\\]| \\([^)]*\\))?:? ?(.*)$`,
  's',
);
const LEVEL_FIRST = new RegExp(
  `^\\[\\d{2}:\\d{2}:\\d{2}\\] \\[(${LEVEL})\\] \\[[^\\]]*\\]: ?(.*)$`,
  's',
);
const EARLY = /^(?:\d{4}-\d{2}-\d{2} )?\d{2}:\d{2}:\d{2} \[(INFO|WARNING|SEVERE)\] ?(.*)$/s;
const LOGGER_STATUS = new RegExp(
  `^\\d{4}-\\d{2}-\\d{2}[T ][\\d:.,]+Z? (?:(\\S.*?) )?(${LEVEL}) (.*)$`,
  's',
);

const LEVELS: Record<string, LineLevel> = {
  TRACE: 'info',
  DEBUG: 'info',
  INFO: 'info',
  WARN: 'warn',
  ERROR: 'error',
  FATAL: 'error',
  WARNING: 'warn',
  SEVERE: 'error',
};

const header = (level = 'INFO', body = '', thread?: string): Header => ({
  level: LEVELS[level] ?? 'info',
  body,
  ...(thread === undefined ? {} : { thread }),
});

export const readHeader = (line: string): Header | undefined => {
  const compact = COMPACT.exec(line);
  if (compact) return header(compact[1], compact[2]);
  const standard = STANDARD.exec(line);
  if (standard) return header(standard[2], standard[3], standard[1]);
  const levelFirst = LEVEL_FIRST.exec(line);
  if (levelFirst) return header(levelFirst[1], levelFirst[2]);
  const early = EARLY.exec(line);
  if (early) return header(early[1], early[2]);
  const status = LOGGER_STATUS.exec(line);
  return status ? header(status[2], status[3], status[1]) : undefined;
};
