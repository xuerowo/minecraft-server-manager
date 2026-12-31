import { join } from 'node:path';
import { expect, test } from 'vitest';
import { locatePlayers } from '@lib/manager/livePlayers';
import type { ManagedServer } from '@lib/manager/ManagedServer';
import { offlineUuid } from '@lib/playerLists';
import { temporaryDirectory, writeTree } from '../../helpers/temp';

const ALEX = '3f2a9c14-5b7e-4d60-9a81-c0de00000001';
const NOOR = 'e642f45c-2176-4811-9985-73b0381d794b';

const setup = async (onlineMode: boolean) => {
  const directory = await temporaryDirectory();
  await writeTree(directory, {
    'usercache.json': JSON.stringify([
      { uuid: offlineUuid('Noor'), name: 'Noor', expiresOn: '2030-01-01 00:00:00 +0000' },
      { uuid: NOOR, name: 'Noor', expiresOn: '2030-01-01 00:00:00 +0000' },
    ]),
  });
  const server = {
    directory,
    worldDirectory: join(directory, 'world'),
    state: 'running',
    facts: { version: '1.21.8', onlineMode },
    players: new Map([
      ['Alex', { name: 'Alex', since: 0 }],
      ['Noor', { name: 'Noor', since: 0 }],
      ['New', { name: 'New', since: 0 }],
    ]),
    history: () => Promise.resolve([{ text: `UUID of player Alex is ${ALEX}` }]),
    query: (command: string, [pattern]: RegExp[]) => {
      const [, , , name = '', path = ''] = command.split(' ');
      const value = path === 'Pos' ? '[1.0d, 64.0d, -2.0d]' : '"minecraft:overworld"';
      const line = `${name} has the following entity data: ${value}`;
      return Promise.resolve(pattern?.test(line) ? [line] : []);
    },
  } as unknown as ManagedServer;
  return (await locatePlayers(server)).map(({ name, uuid, live }) => [name, uuid, live]);
};

test('線上玩家的帳號編號優先用登入紀錄，沒有時從名單找正版的那筆', async () => {
  expect(await setup(true)).toEqual([
    ['Alex', ALEX, true],
    ['Noor', NOOR, true],
    ['New', '', true],
  ]);
});

test('改成離線模式後，不會拿以前的正版紀錄當成同名的人', async () => {
  const [, noor, fresh] = await setup(false);
  expect(noor).toEqual(['Noor', offlineUuid('Noor'), true]);
  expect(fresh).toEqual(['New', offlineUuid('New'), true]);
});
