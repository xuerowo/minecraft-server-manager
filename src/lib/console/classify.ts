import type { LineKind } from '@shared/types';
import {
  ADVANCEMENT,
  ANNOUNCEMENT,
  COMMAND_FEEDBACK,
  DEATH,
  EMOTE,
  ISSUED_COMMAND,
  JOINED,
  LEFT,
  LOGGED_IN,
  LOST_CONNECTION,
  MESSAGE,
  PLUGIN_MESSAGE,
  READY,
  STOPPING,
  TEAM_MESSAGE,
} from './phrases';
import type { Roster } from './roster';

export interface Classified {
  kind: LineKind;
  player?: string;
}

const UNSIGNED = '[Not Secure] ';
const OPERATORS = new Set(['Server', 'Rcon', '@']);

const chat = (player?: string): Classified =>
  player === undefined || OPERATORS.has(player) ? { kind: 'chat' } : { kind: 'chat', player };

const readChat = (text: string, roster: Roster): Classified | undefined => {
  const unsigned = text.startsWith(UNSIGNED);
  const message = unsigned ? text.slice(UNSIGNED.length) : text;
  const speaker = MESSAGE.exec(message)?.[1];
  if (speaker !== undefined) return chat(roster.findKnown(speaker) ?? speaker);
  const announcer = ANNOUNCEMENT.exec(message)?.[1];
  const performer = EMOTE.exec(message)?.[1];
  for (const name of [announcer, performer])
    if (name !== undefined && (unsigned || OPERATORS.has(name) || roster.has(name)))
      return chat(name);
  if (unsigned) return chat();
  for (const pattern of [TEAM_MESSAGE, PLUGIN_MESSAGE]) {
    const name = pattern.exec(message)?.[1];
    const player = name === undefined ? undefined : roster.findKnown(name);
    if (player !== undefined) return chat(player);
  }
  return undefined;
};

const readCommand = (text: string, roster: Roster): Classified | undefined => {
  const issuer = ISSUED_COMMAND.exec(text)?.[1];
  const player = issuer === undefined ? undefined : roster.find(issuer);
  if (player !== undefined) return { kind: 'command', player };
  const actor = COMMAND_FEEDBACK.exec(text)?.[1];
  if (actor === undefined) return undefined;
  if (OPERATORS.has(actor)) return { kind: 'command-result' };
  return roster.has(actor) ? { kind: 'command-result', player: actor } : undefined;
};

const readConnection = (text: string, roster: Roster): Classified | undefined => {
  const entered = LOGGED_IN.exec(text)?.[1];
  if (entered !== undefined) {
    roster.enter(entered);
    return { kind: 'join', player: entered };
  }
  const lost = LOST_CONNECTION.exec(text)?.[1];
  if (lost !== undefined && roster.has(lost)) return { kind: 'leave', player: lost };
  const joined = JOINED.exec(text)?.[1];
  const joiner = joined === undefined ? undefined : roster.find(joined);
  if (joiner !== undefined) return { kind: 'join', player: joiner };
  const left = LEFT.exec(text)?.[1];
  const leaver = left === undefined ? undefined : roster.find(left);
  return leaver === undefined ? undefined : { kind: 'leave', player: leaver };
};

const readAchievement = (text: string, roster: Roster): Classified | undefined => {
  const achiever = ADVANCEMENT.exec(text)?.[1];
  const player = achiever === undefined ? undefined : roster.find(achiever);
  if (player !== undefined) return { kind: 'advancement', player };
  const death = DEATH.exec(text);
  const subject = death?.[1] ?? death?.[2];
  const victim = subject === undefined ? undefined : roster.findKnown(subject);
  return victim === undefined ? undefined : { kind: 'death', player: victim };
};

const readServerState = (text: string): Classified | undefined => {
  if (READY.test(text)) return { kind: 'ready' };
  return STOPPING.test(text) ? { kind: 'stopping' } : undefined;
};

export const classify = (text: string, roster: Roster): Classified =>
  readChat(text, roster) ??
  readCommand(text, roster) ??
  readServerState(text) ??
  readConnection(text, roster) ??
  readAchievement(text, roster) ?? { kind: 'system' };
