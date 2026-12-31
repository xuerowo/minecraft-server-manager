import type { Diagnosis } from '@shared/types';
import { collectEvidence, type DiagnosisInput, type Evidence, type Rule } from './evidence';
import {
  jarCorrupt,
  javaArgumentsInvalid,
  javaMissing,
  javaTooNew,
  javaTooOld,
  notEnoughSystemMemory,
} from './launch';
import { modConflicts, modCrash, modDuplicate, pluginFailed } from './mods';
import {
  configInvalid,
  diskFull,
  eulaNotAccepted,
  outOfMemory,
  portInUse,
  watchdog,
  worldCorrupt,
  worldLocked,
  worldNewer,
} from './server';

export type { DiagnosisInput } from './evidence';

const STARTING: Rule[] = [
  javaMissing,
  javaArgumentsInvalid,
  notEnoughSystemMemory,
  eulaNotAccepted,
  portInUse,
  worldLocked,
  javaTooOld,
  javaTooNew,
  diskFull,
  outOfMemory,
  jarCorrupt,
  modConflicts,
  modDuplicate,
  worldNewer,
  worldCorrupt,
  configInvalid,
  watchdog,
  modCrash,
  pluginFailed,
];

const RUNNING: Rule[] = [
  notEnoughSystemMemory,
  diskFull,
  outOfMemory,
  worldNewer,
  watchdog,
  modCrash,
];

const EXCERPT_LINES = 6;
const EXCERPT_WIDTH = 300;
const NOTEWORTHY =
  /^(?:Caused by: )?(?:[\w$]+\.)+[\w$]*(?:Exception|Error)\b|^(?:Error|錯誤|错误): |unexpected exception|Failed to start|fatal error/i;

const excerpt = (evidence: Evidence, indexes: number[]): string[] => {
  const lines = indexes.map(index => evidence.texts[index]?.trim().slice(0, EXCERPT_WIDTH) ?? '');
  return [...new Set(lines.filter(Boolean))].slice(0, EXCERPT_LINES);
};

const unexplained = (evidence: Evidence): Diagnosis => {
  const notable = evidence.all(NOTEWORTHY).map(({ index }) => index);
  const tail = evidence.texts.flatMap((text, index) => (text.trim() ? [index] : []));
  const lines = notable.length > 0 ? notable : tail;
  return { cause: 'unknown', params: {}, excerpt: excerpt(evidence, lines.slice(-EXCERPT_LINES)) };
};

export const diagnose = (input: DiagnosisInput): Diagnosis => {
  if (input.spawnFailure !== undefined)
    return { cause: 'java-missing', params: {}, excerpt: [input.spawnFailure] };
  const evidence = collectEvidence(input);
  for (const rule of input.stage === 'starting' ? STARTING : RUNNING) {
    const finding = rule(evidence);
    if (finding)
      return {
        cause: finding.cause,
        params: finding.params ?? {},
        excerpt: excerpt(evidence, finding.at),
      };
  }
  return unexplained(evidence);
};
