import { expect, test } from 'vitest';
import { complete, suggest } from '@shared/commandHints';

const PLAYERS = ['Alex', 'alice', 'Steve'];

test.each([
  ['', []],
  ['gamem', ['gamemode']],
  ['/gamem', ['gamemode']],
  ['gamemode ', ['survival', 'creative', 'adventure', 'spectator']],
  ['gamemode creative al', ['Alex', 'alice']],
  ['gamemode creative Alex', []],
  ['give @', ['@a', '@p', '@r', '@e']],
  ['say hello al', []],
  ['modcommand al', []],
  ['constructor ', []],
])('輸入「%s」時的建議', (text, expected) => {
  expect(suggest(text, PLAYERS)).toEqual(expected);
});

test('套用建議只換掉正在輸入的字', () => {
  expect(complete('gamemode creative al', 'Alex')).toBe('gamemode creative Alex ');
  expect(complete('/gam', 'gamemode')).toBe('/gamemode ');
});
