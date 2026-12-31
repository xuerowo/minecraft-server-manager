import type { Diagnosis, DiagnosisCause, LineKind } from '@shared/types';
import { createLineParser } from '../console';

export interface DiagnosisInput {
  lines: readonly string[];
  exitCode: number | null;
  stage: 'starting' | 'running';
  port: number;
  memoryMb: number;
  spawnFailure?: string;
  crashReport?: string;
  version?: string;
  worldVersion?: string;
  freeDiskBytes?: number;
  modFiles?: readonly string[];
}

export interface Match {
  index: number;
  groups: string[];
}

export interface Finding {
  cause: DiagnosisCause;
  params?: Diagnosis['params'];
  at: number[];
}

export interface Evidence {
  input: DiagnosisInput;
  texts: readonly string[];
  reportStart: number;
  find(pattern: RegExp): Match | undefined;
  all(pattern: RegExp): Match[];
  before(index: number): string;
  traceOf(index: number): readonly string[];
}

export type Rule = (evidence: Evidence) => Finding | undefined;

const PLAYER_KINDS = new Set<LineKind>([
  'chat',
  'command',
  'command-result',
  'join',
  'leave',
  'advancement',
  'death',
]);
const REPORT_END = '-- System Details --';

export const collectEvidence = (input: DiagnosisInput): Evidence => {
  const parser = createLineParser();
  const report = input.crashReport?.split(REPORT_END)[0]?.split(/\r?\n/) ?? [];
  const texts = [
    ...input.lines
      .map(line => parser.parse(line, 0))
      .filter(line => !PLAYER_KINDS.has(line.kind))
      .map(line => line.text),
    ...report,
  ];

  const matchAt = (index: number, pattern: RegExp): Match | undefined => {
    const match = pattern.exec(texts[index] ?? '');
    return match ? { index, groups: match.slice(1).map(group => group ?? '') } : undefined;
  };

  return {
    input,
    texts,
    reportStart: texts.length - report.length,
    find(pattern) {
      for (let index = 0; index < texts.length; index++) {
        const match = matchAt(index, pattern);
        if (match) return match;
      }
      return undefined;
    },
    all: pattern => texts.flatMap((_text, index) => matchAt(index, pattern) ?? []),
    before: index => texts[index - 1] ?? '',
    traceOf(index) {
      const rest = texts.slice(index + 1);
      const end = rest.findIndex(text => !/^\s*(?:at |\.\.\. \d)/.test(text));
      return end === -1 ? rest : rest.slice(0, end);
    },
  };
};
