import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  offlineUuid,
  readPlayerLists,
  setBanInFile,
  setIpBanInFile,
  setOpInFile,
  setWhitelistInFile,
} from '@lib/playerLists';
import { readTree, temporaryDirectory, writeTree } from '../../helpers/temp';

const NOTCH = { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Notch' };

test('離線模式的 UUID 與伺服器算法一致', () => {
  expect(offlineUuid('Notch')).toBe('b50ad385-829d-3141-a216-7e7d7539ba7f');
  expect(offlineUuid('notch')).not.toBe(offlineUuid('Notch'));
});

test('已到期的封鎖不算封鎖中，永久與未到期的才算', async () => {
  const directory = await temporaryDirectory();
  const ban = (name: string, expires: string) => ({ uuid: offlineUuid(name), name, expires });
  await writeTree(directory, {
    'banned-players.json': JSON.stringify([
      ban('Past', '2020-01-01 00:00:00 +0800'),
      ban('Later', '2999-01-01 00:00:00 +0800'),
      ban('Always', 'forever'),
    ]),
    'banned-ips.json': JSON.stringify([
      { ip: '203.0.113.1', expires: '2020-01-01 00:00:00 +0000' },
      { ip: '203.0.113.2', expires: 'forever' },
    ]),
  });
  const { players, ipBans } = await readPlayerLists(directory);
  expect(players.filter(player => player.ban).map(player => player.name)).toEqual([
    'Always',
    'Later',
  ]);
  expect(players.map(player => player.name)).toContain('Past');
  expect(ipBans.map(ban => ban.ip)).toEqual(['203.0.113.2']);
});

test('以名稱移除時，同名但 UUID 不同的舊紀錄也一併移除', async () => {
  const directory = await temporaryDirectory();
  const target = { directory, version: '1.21.8' };
  await setWhitelistInFile(target, NOTCH, true);
  await setWhitelistInFile(target, { uuid: offlineUuid('Notch'), name: 'Notch' }, true);
  expect((await readPlayerLists(directory)).players).toHaveLength(2);
  await setWhitelistInFile(target, NOTCH, false);
  expect((await readPlayerLists(directory)).players).toEqual([]);
});

test('1.7.6 以前的伺服器用文字名單', async () => {
  const directory = await temporaryDirectory();
  await writeTree(directory, {
    'banned-players.txt':
      '# Updated 1/1/20 by Minecraft 1.6.4\n# victim name | ban date | banned by | banned until | reason\n\n' +
      'griefer|2013-07-01 12:00:00 +0800|(Unknown)|Forever|broke | things\n' +
      'forgiven|2013-07-01 12:00:00 +0800|(Unknown)|2013-07-02 12:00:00 +0800|done\n',
    'ops.txt': 'steve\n\n',
  });
  const target = { directory, version: '1.6.4' };
  const player = { uuid: '', name: 'Alex' };
  await setWhitelistInFile(target, player, true);
  await setOpInFile(target, player, 4);
  await setOpInFile(target, { uuid: '', name: 'Steve' }, null);
  await setBanInFile(target, player, 'bye');
  await setIpBanInFile(target, '203.0.113.9', '');

  const { players, ipBans } = await readPlayerLists(directory, '1.6.4');
  const named = Object.fromEntries(players.map(entry => [entry.name, entry]));
  expect(named.griefer?.ban?.reason).toBe('broke | things');
  expect(named.forgiven?.ban).toBeUndefined();
  expect(named.Alex).toMatchObject({ whitelisted: true, op: { level: 4 }, ban: { reason: 'bye' } });
  expect(named.steve).toBeUndefined();
  expect(ipBans).toEqual([{ ip: '203.0.113.9', reason: '' }]);
  const files = await readTree(directory);
  expect(Object.keys(files).filter(file => file.endsWith('.json'))).toEqual([]);
  expect(files['banned-ips.txt']).toMatch(/^203\.0\.113\.9\|[^|]+\|Server\|Forever\|\n$/);
});

test('1.3 以前的封鎖名單只有名稱', async () => {
  const directory = await temporaryDirectory();
  await setBanInFile({ directory, version: '1.2.5' }, { uuid: '', name: 'griefer' }, 'x');
  expect((await readTree(directory))['banned-players.txt']).toBe('griefer\n');
});

test('損壞的名單不當成空的', async () => {
  const directory = await temporaryDirectory();
  await writeTree(directory, { 'ops.json': '[{' });
  await expect(readPlayerLists(directory)).rejects.toMatchObject({
    code: 'list-corrupt',
    params: { file: 'ops.json' },
  });
  await expect(setOpInFile({ directory, version: '1.21.8' }, NOTCH, 4)).rejects.toMatchObject({
    code: 'list-corrupt',
  });
  expect((await readTree(join(directory)))['ops.json']).toBe('[{');
});
