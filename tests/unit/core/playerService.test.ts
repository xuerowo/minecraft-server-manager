import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { ManagedServer } from '@lib/manager/ManagedServer';
import { PlayerService } from '@lib/manager/PlayerService';
import type { ServerManager } from '@lib/manager/ServerManager';
import { offlineUuid, readPlayerLists, setIpBanInFile, setWhitelistInFile } from '@lib/playerLists';
import { readProperties, updateProperties } from '@lib/propertiesFile';
import { temporaryDirectory, writeTree } from '../../helpers/temp';

const REAL = '069a79f4-44e9-4726-a5be-fca90e38aaf5';
const NEVER = '11111111-1111-4111-8111-111111111111';
const OFFLINE_ERA = offlineUuid('Traveller');

interface Setup {
  files?: Record<string, string>;
  running?: boolean;
  onlineMode?: boolean;
  version?: string;
  online?: { name: string; uuid?: string }[];
  log?: string[];
  reloads?: boolean;
  respond?: (command: string, directory: string) => Promise<void>;
}

const setup = async ({
  files = {},
  running = false,
  onlineMode = true,
  version = '1.21.8',
  online = [],
  log = [],
  respond = () => Promise.resolve(),
  reloads = true,
}: Setup) => {
  const directory = await temporaryDirectory();
  await writeTree(directory, { 'server.properties': 'white-list=false\n', ...files });
  const commands: string[] = [];
  const server = {
    id: 'test',
    directory,
    worldDirectory: join(directory, 'world'),
    state: running ? 'running' : 'stopped',
    facts: { onlineMode, version, whitelist: false },
    players: new Map(online.map(player => [player.name, { since: 0, ...player }])),
    meta: { data: { pendingProperties: {} } },
    history: () => Promise.resolve(log.map(text => ({ text }))),
    refreshFacts: async () => {
      const saved = (await readProperties(directory)).get('white-list') === 'true';
      server.facts = { ...server.facts, whitelist: saved };
    },
    query: async (command: string) => {
      commands.push(command);
      await respond(command, directory);
      return command === 'whitelist reload' && reloads ? ['Reloaded the whitelist'] : [];
    },
    runCommand: (command: string) => {
      commands.push(command);
      void respond(command, directory);
    },
  };
  const manager = {
    get: () => server,
    edit: (_id: string, work: (target: typeof server) => Promise<unknown>) => work(server),
    publish: () => undefined,
  };
  const players = new PlayerService(manager as unknown as ServerManager, 400);
  const lists = () => readPlayerLists(directory, version);
  return { directory, commands, server: server as unknown as ManagedServer, players, lists };
};

const cache = (...entries: { uuid: string; name: string }[]) => ({
  'usercache.json': JSON.stringify(entries),
});
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('剛加入、還沒寫進任何名單的人也列出來，UUID 取自伺服器紀錄', async () => {
  const { players } = await setup({
    running: true,
    online: [{ name: 'Fresh' }, { name: 'Notch' }],
    files: cache({ uuid: REAL, name: 'Notch' }),
    log: [`UUID of player Fresh is ${NEVER}`],
  });
  const { players: listed } = await players.directory('test');
  expect(listed).toEqual([
    expect.objectContaining({ name: 'Notch', uuid: REAL, online: true }),
    expect.objectContaining({ name: 'Fresh', uuid: NEVER, online: true, whitelisted: false }),
  ]);
});

test('同名但換過驗證方式的兩筆紀錄，只有正在玩的那筆標成在線', async () => {
  const { players } = await setup({
    running: true,
    onlineMode: false,
    online: [{ name: 'Notch' }],
    files: cache({ uuid: REAL, name: 'Notch' }, { uuid: offlineUuid('Notch'), name: 'Notch' }),
  });
  const { players: listed } = await players.directory('test');
  expect(listed.filter(player => player.online).map(player => player.uuid)).toEqual([
    offlineUuid('Notch'),
  ]);
});

test('離線模式用離線 UUID 寫檔，不向外查詢', async () => {
  const { players, lists } = await setup({ onlineMode: false });
  await players.setWhitelisted('test', 'Friend', true);
  await players.setOp('test', 'Friend', true);
  expect((await lists()).players).toEqual([
    { uuid: offlineUuid('Friend'), name: 'Friend', whitelisted: true, op: { level: 4 } },
  ]);
});

test('一鍵白名單只加玩過的人，全部寫好才開啟', async () => {
  const { directory, players, lists } = await setup({
    files: {
      ...cache(
        { uuid: REAL, name: 'Notch' },
        { uuid: NEVER, name: 'LookedUp' },
        { uuid: '22222222-2222-4222-8222-222222222222', name: 'Modern' },
        { uuid: '33333333-3333-4333-8333-333333333333', name: 'Banned' },
      ),
      'ops.json': JSON.stringify([{ uuid: NEVER, name: 'LookedUp', level: 4 }]),
      'banned-players.json': JSON.stringify([
        { uuid: '33333333-3333-4333-8333-333333333333', name: 'Banned', expires: 'forever' },
      ]),
      [`world/playerdata/${REAL}.dat`]: '',
      'world/players/data/22222222-2222-4222-8222-222222222222.dat': '',
      'world/playerdata/33333333-3333-4333-8333-333333333333.dat': '',
    },
  });
  expect(await players.whitelistEveryone('test')).toBe(2);
  const listed = (await lists()).players.filter(player => player.whitelisted);
  expect(listed.map(player => player.name)).toEqual(['Modern', 'Notch']);
  expect((await readProperties(directory)).get('white-list')).toBe('true');
});

test('1.7.6 以前的世界從 players 資料夾認出玩過的人', async () => {
  const { directory, players, lists } = await setup({
    version: '1.6.4',
    files: { 'world/players/OldFriend.dat': '', 'ops.txt': 'neverplayed\n' },
  });
  const { players: listed } = await players.directory('test');
  expect(listed.find(player => player.name === 'OldFriend')?.lastSeen).toBeGreaterThan(0);
  expect(await players.whitelistEveryone('test')).toBe(1);
  const whitelisted = (await lists()).players.filter(player => player.whitelisted);
  expect(whitelisted.map(player => player.name)).toEqual(['OldFriend']);
  expect((await readProperties(directory)).get('white-list')).toBe('true');
});

test('執行中等名單檔真的改變才算成功', async () => {
  const { directory, commands, players } = await setup({
    running: true,
    files: cache({ uuid: REAL, name: 'Friend' }),
    respond: async (command, target) => {
      await delay(150);
      const options = { directory: target, version: '1.21.8' };
      const player = { uuid: REAL, name: 'Friend' };
      if (command === 'whitelist add Friend') await setWhitelistInFile(options, player, true);
      if (command.startsWith('ban-ip')) await setIpBanInFile(options, '203.0.113.7', 'spam');
      if (command.startsWith('pardon-ip')) await setIpBanInFile(options, '203.0.113.7', null);
    },
  });
  const ips = async () => (await readPlayerLists(directory)).ipBans.map(ban => ban.ip);
  await players.setWhitelisted('test', 'Friend', true);
  expect((await readPlayerLists(directory)).players[0]?.whitelisted).toBe(true);
  await players.banIp('test', ' 203.0.113.7 ', 'spam\nstop');
  expect(await ips()).toEqual(['203.0.113.7']);
  await players.pardonIp('test', '203.0.113.7');
  expect(await ips()).toEqual([]);
  expect(commands).toEqual([
    'whitelist add Friend',
    'ban-ip 203.0.113.7 spam stop',
    'pardon-ip 203.0.113.7',
  ]);
});

test('伺服器沒有照做時回報失敗', async () => {
  const { players } = await setup({
    running: true,
    files: cache({ uuid: REAL, name: 'Friend' }),
  });
  const failure = { code: 'player-change-unconfirmed', params: { name: 'Friend' } };
  await expect(players.setOp('test', 'Friend', true)).rejects.toMatchObject(failure);
  await expect(players.setWhitelistEnabled('test', true)).rejects.toMatchObject({
    code: 'whitelist-not-switched',
  });
});

test('有人加不進名單時不開啟白名單，並說出是誰', async () => {
  const works = { uuid: REAL, name: 'Works' };
  const { commands, players } = await setup({
    running: true,
    online: [works, { name: 'Stuck', uuid: NEVER }],
    respond: async (command, directory) => {
      if (command === 'whitelist add Works')
        await setWhitelistInFile({ directory, version: '1.21.8' }, works, true);
    },
  });
  await expect(players.whitelistEveryone('test')).rejects.toMatchObject({
    code: 'whitelist-incomplete',
    params: { names: 'Stuck', count: 1 },
  });
  expect(commands).not.toContain('whitelist on');
});

test('離線模式執行中不讓伺服器自己查 UUID：白名單寫檔後重新載入，沒進來過的人不能設管理員', async () => {
  const joined = { uuid: offlineUuid('Joined'), name: 'Joined' };
  const expired = { uuid: offlineUuid('Expired'), name: 'Expired' };
  const { commands, players, lists } = await setup({
    running: true,
    onlineMode: false,
    files: {
      'usercache.json': JSON.stringify([
        { ...joined, expiresOn: '2999-01-01 00:00:00 +0800' },
        { ...expired, expiresOn: '2020-01-01 00:00:00 +0800' },
      ]),
    },
  });
  await players.setWhitelisted('test', 'Friend', true);
  expect((await lists()).players.find(player => player.whitelisted)?.uuid).toBe(
    offlineUuid('Friend'),
  );
  for (const name of ['Friend', 'Expired'])
    await expect(players.setOp('test', name, true)).rejects.toMatchObject({
      code: 'player-not-joined',
    });
  expect(commands).toEqual(['whitelist reload']);
  await expect(players.setOp('test', 'Joined', true)).rejects.toMatchObject({
    code: 'player-change-unconfirmed',
  });
  expect(commands).toContain('op Joined');
});

test('重新載入白名單沒有回應時回報失敗', async () => {
  const { players } = await setup({ running: true, onlineMode: false, reloads: false });
  await expect(players.setWhitelisted('test', 'Friend', true)).rejects.toMatchObject({
    code: 'player-change-unconfirmed',
  });
});

test('1.7.6 以前的伺服器只認得小寫名稱，指令也用小寫', async () => {
  const { commands, players } = await setup({
    running: true,
    version: '1.6.4',
    respond: (_command, directory) =>
      setWhitelistInFile({ directory, version: '1.6.4' }, { uuid: '', name: 'friend' }, true),
  });
  await players.setWhitelisted('test', 'Friend', true);
  expect(commands).toEqual(['whitelist add friend']);
});

test('執行中開關白名單會等設定檔改變', async () => {
  const { players, server } = await setup({
    running: true,
    respond: (command, directory) =>
      updateProperties(directory, { 'white-list': String(command === 'whitelist on') }),
  });
  await players.setWhitelistEnabled('test', true);
  expect(server.facts.whitelist).toBe(true);
});

test.each(['', '300.1.1.1', '1.2.3', 'example.com', '1.2.3.4/24', '::1'])(
  '拒絕不正確的 IP：%s',
  async ip => {
    const { players, lists } = await setup({});
    await expect(players.banIp('test', ip, '')).rejects.toMatchObject({ code: 'ip-invalid' });
    expect((await lists()).ipBans).toEqual([]);
  },
);

test('停止中封鎖與解除 IP 直接寫檔', async () => {
  const { players, lists } = await setup({});
  await players.banIp('test', '203.0.113.7', 'spam');
  expect((await lists()).ipBans).toEqual([{ ip: '203.0.113.7', reason: 'spam' }]);
  await players.pardonIp('test', '203.0.113.7');
  expect((await lists()).ipBans).toEqual([]);
});

test('正版模式不沿用離線時期的 UUID 移除也找得到', async () => {
  const { players, lists } = await setup({
    files: { 'whitelist.json': JSON.stringify([{ uuid: OFFLINE_ERA, name: 'Traveller' }]) },
  });
  await players.setWhitelisted('test', 'traveller', false);
  expect((await lists()).players).toEqual([]);
});
