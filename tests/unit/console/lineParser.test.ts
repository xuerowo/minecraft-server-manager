import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLineParser } from '@lib/console';
import type { ConsoleLine } from '@shared/types';

const readSession = (name: string): ConsoleLine[] => {
  const parser = createLineParser();
  return readFileSync(join(import.meta.dirname, 'fixtures', `${name}.txt`), 'utf8')
    .trimEnd()
    .split('\n')
    .map(line => parser.parse(line, 0));
};

const presence = (lines: ConsoleLine[]): string[] => {
  const online = new Set<string>();
  return lines.flatMap(({ kind, player = '' }) => {
    if (kind === 'join' && !online.has(player)) {
      online.add(player);
      return [`+${player}`];
    }
    return kind === 'leave' && online.delete(player) ? [`-${player}`] : [];
  });
};

const SESSIONS = [
  'vanilla-1.7.10',
  'vanilla-1.12.2',
  'vanilla-1.21.11',
  'paper-1.8.8',
  'paper-1.16.5',
  'paper-1.21.8',
  'fabric-1.21.8',
];

const FORGED = [
  'Done (1s)! For help, type "help"',
  'Steve joined the game',
  'Steve was slain by Zombie',
  '[12:00:00] [Server thread/INFO]: Stopping server',
];

describe.each(SESSIONS)('a recorded %s session', name => {
  const lines = readSession(name);
  const count = (kind: ConsoleLine['kind']) => lines.filter(line => line.kind === kind).length;

  it('follows who is online', () => {
    expect(presence(lines)).toEqual([
      '+Alex_01',
      '+Steve',
      '-Steve',
      '+Steve',
      '-Steve',
      '-Alex_01',
    ]);
  });

  it('reports one start and a stop', () => {
    expect(count('ready')).toBe(1);
    expect(count('stopping')).toBeGreaterThanOrEqual(1);
  });

  it('keeps forged system messages as chat from their author', () => {
    for (const message of FORGED) {
      const line = lines.find(({ text }) => text.endsWith(`<Alex_01> ${message}`));
      expect(line).toMatchObject({ kind: 'chat', player: 'Alex_01' });
    }
  });

  it('recognises advancements of every type the version has', () => {
    const earned = lines.filter(line => line.kind === 'advancement');
    expect(earned.length).toBe(/1\.(?:7|8)\./.test(name) ? 1 : 3);
    expect(earned.every(line => line.player === 'Alex_01')).toBe(true);
  });

  it('numbers lines in order', () => {
    expect(lines.map(line => line.seq)).toEqual(lines.map((_line, index) => index + 1));
  });
});

const joined =
  '[12:00:00] [Server thread/INFO]: Steve[/192.0.2.1:5000] logged in with entity id 7 at (0.0, 64.0, 0.0)';
const say = (body: string) => `[12:00:00] [Server thread/INFO]: ${body}`;

const parseAfterJoin = (...raw: string[]): ConsoleLine[] => {
  const parser = createLineParser();
  parser.parse(joined, 0);
  return raw.map(line => parser.parse(line, 0));
};

describe('line headers', () => {
  it.each([
    ['[12:34:56] [Server thread/INFO]: Hello', 'info', 'Server thread'],
    ['[12:34:56] [Server thread/WARN]: Hello', 'warn', 'Server thread'],
    ['[12:34:56] [main/ERROR] (FabricLoader) Hello', 'error', 'main'],
    ['[12:34:56] [main/FATAL] [minecraft/Main]: Hello', 'error', 'main'],
    ['[31Dec2026 12:34:56.789] [main/INFO] [ne.mi.fm.lo.FMLConfig/CORE]: Hello', 'info', 'main'],
  ])('reads %s', (raw, level, thread) => {
    expect(createLineParser().parse(raw, 5)).toMatchObject({
      at: 5,
      level,
      thread,
      raw,
      text: expect.stringMatching(/Hello$/) as string,
    });
  });

  it('reads the compact Paper header', () => {
    expect(createLineParser().parse('[12:34:56 WARN]: Hello', 0)).toMatchObject({
      level: 'warn',
      text: 'Hello',
    });
  });
});

describe('text clean-up', () => {
  it('removes terminal colours and line endings but keeps colour codes in raw', () => {
    const line = createLineParser().parse(
      '\u001b[33m[12:34:56 WARN]: \u001b[1m§cHot§r\u001b[0m\r\n',
      0,
    );
    expect(line.raw).toBe('[12:34:56 WARN]: §cHot§r');
    expect(line.text).toBe('Hot');
  });
});

describe('lines without a header', () => {
  it('gives stack traces the level of the line they belong to', () => {
    const [head, ...rest] = parseAfterJoin(
      '[12:00:00] [Server thread/WARN]: Could not save',
      'java.io.IOException: broken',
      '\tat java.base/java.io.FileInputStream.open(FileInputStream.java:10)',
      'Caused by: java.lang.IllegalStateException: closed',
      '\t... 12 more',
    );
    expect(head).toMatchObject({ kind: 'system', level: 'warn' });
    expect(rest.map(({ kind, level }) => `${kind}/${level}`)).toEqual(Array(4).fill('trace/warn'));
  });

  it('attaches ordinary continuation lines to the message above', () => {
    const [, next] = parseAfterJoin('[12:00:00] [Worker-1/ERROR]: Problems:', ' - first problem');
    expect(next).toMatchObject({ kind: 'system', level: 'error', thread: 'Worker-1' });
  });

  it('never treats them as events', () => {
    const lines = parseAfterJoin(
      say('Server list:'),
      'Done (1.0s)! For help, type "help"',
      'Steve left the game',
      'Stopping server',
    );
    expect(lines.map(line => line.kind)).toEqual(Array(4).fill('system'));
  });

  it('marks launcher failures as errors', () => {
    expect(createLineParser().parse('Error: Unable to access jarfile server.jar', 0).level).toBe(
      'error',
    );
  });
});

describe('players', () => {
  it.each([
    ['Steve was slain by Zombie', 'death'],
    ['Steve was killed', 'death'],
    ['Steve fell from a high place', 'death'],
    ['Steve was shot by Blaze King using [Big Bow]', 'death'],
    ['Steve walked into a cactus while trying to escape Zombie', 'death'],
    ["Steve didn't want to live in the same world as Wither", 'death'],
    ['Steve tried to swim in lava', 'death'],
    ['Steve was slain by Zombie[19/23]', 'death'],
    ['Steve has made the advancement [Stone Age]', 'advancement'],
    ['Steve has reached the goal [The End... Again...]', 'advancement'],
    ['Steve has completed the challenge [Monsters Hunted]', 'advancement'],
    ['Steve has just earned the achievement [Taking Inventory]', 'advancement'],
    ['[Red] Steve joined the game', 'join'],
    ['Steve (formerly known as Stefan) joined the game', 'join'],
    ['System chat: Steve left the game', 'leave'],
    ['Steve lost connection: Timed out', 'leave'],
    ['[Not Secure] <Steve> hello', 'chat'],
    ['<[Red] Steve> hello', 'chat'],
  ])('reads %s', (body, kind) => {
    expect(parseAfterJoin(say(body))[0]).toMatchObject({ kind, player: 'Steve' });
  });

  it.each([
    "Villager bfj['Villager'/49, l='ServerLevel[world]', x=1.00, y=2.00, z=3.00] died, message: 'Villager was slain by Zombie'",
    "Named entity bvz['Rex'/12, l='ServerLevel[world]', x=1.00, y=2.00, z=3.00] died: Rex was killed",
    'Rex was slain by Zombie',
    '/192.0.2.9:36226 lost connection: Disconnected',
    'Alex (/192.0.2.9:36226) lost connection: You are not whitelisted on this server!',
  ])('does not take %s for a player event', body => {
    expect(parseAfterJoin(say(body))[0]?.kind).toBe('system');
  });

  it('ignores events logged as problems', () => {
    expect(parseAfterJoin('[12:00:00] [Server thread/WARN]: Steve left the game')[0]?.kind).toBe(
      'system',
    );
  });
});

describe('commands', () => {
  it('records typed commands in the same sequence', () => {
    const parser = createLineParser();
    parser.parse(joined, 1);
    expect(parser.command('say hi', 2)).toEqual({
      seq: 2,
      at: 2,
      level: 'info',
      kind: 'command',
      raw: 'say hi',
      text: 'say hi',
    });
    expect(parser.parse(joined, 3).seq).toBe(3);
  });

  it('recognises feedback from another operator', () => {
    expect(parseAfterJoin(say('[Steve: Set own game mode to Creative Mode]'))[0]).toMatchObject({
      kind: 'command-result',
      player: 'Steve',
    });
  });
});

describe('speed', () => {
  it('handles far more than 5000 lines per second', () => {
    const lines = readFileSync(
      join(import.meta.dirname, 'fixtures', 'paper-1.21.8.txt'),
      'utf8',
    ).split('\n');
    const parser = createLineParser();
    const total = 50_000;
    const started = performance.now();
    for (let index = 0; index < total; index++) parser.parse(lines[index % lines.length] ?? '', 0);
    expect(total / ((performance.now() - started) / 1000)).toBeGreaterThan(50_000);
  });
});
