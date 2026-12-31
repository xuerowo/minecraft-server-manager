import { join } from 'node:path';
import { expect, test } from 'vitest';
import { locatePlayers } from '@lib/manager/livePlayers';
import type { ManagedServer } from '@lib/manager/ManagedServer';
import { offlineUuid } from '@lib/playerLists';
import { temporaryDirectory, writeTree } from '../../helpers/temp';

const ALEX = '3f2a9c14-5b7e-4d60-9a81-c0de00000001';
const NOOR = 'e642f45c-2176-4811-9985-73b0381d794b';

test('線上玩家的帳號編號優先用登入紀錄，沒有時從名單找正版的那筆', async () => {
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
    facts: { version: '1.21.8', onlineMode: true },
    players: new Map([
      ['Alex', { name: 'Alex', since: 0, uuid: ALEX }],
      ['Noor', { name: 'Noor', since: 0 }],
      ['New', { name: 'New', since: 0 }],
    ]),
    query: (command: string, [pattern]: RegExp[]) => {
      const [, , , name = '', path = ''] = command.split(' ');
      const value = path === 'Pos' ? '[1.0d, 64.0d, -2.0d]' : '"minecraft:overworld"';
      const line = `${name} has the following entity data: ${value}`;
      return Promise.resolve(pattern?.test(line) ? [line] : []);
    },
  } as unknown as ManagedServer;
  const found = await locatePlayers(server);
  expect(found.map(({ name, uuid, live }) => [name, uuid, live])).toEqual([
    ['Alex', ALEX, true],
    ['Noor', NOOR, true],
    ['New', '', true],
  ]);
});
