import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { PlayerService } from '@lib/manager/PlayerService';
import { offlineUuid } from '@lib/playerLists';
import { updateProperties } from '@lib/propertiesFile';
import { buildGuard } from '../helpers/guard';
import { openWorkspace } from '../helpers/workspace';

let guard: Awaited<ReturnType<typeof buildGuard>>;

beforeAll(async () => {
  guard = await buildGuard('players');
});

test('執行中加白名單、封鎖與解除 IP，離線模式不會寫成正版帳號的 UUID', async () => {
  const { manager, servers, create } = await openWorkspace(guard);
  const players = new PlayerService(manager);
  const id = await create('玩家測試', '1.21.8', 25751);
  const directory = join(servers, id);
  await updateProperties(directory, { 'online-mode': 'false' });
  await manager.get(id).refreshFacts();
  await players.setWhitelisted(id, 'Before', true);

  await manager.start(id);
  await expect.poll(() => manager.get(id).state, { timeout: 120_000 }).toBe('running');
  const read = async (file: string) =>
    JSON.parse(await readFile(join(directory, file), 'utf8')) as Record<string, unknown>[];

  await players.setWhitelisted(id, 'Friend', true);
  expect(await read('whitelist.json')).toEqual(
    expect.arrayContaining([
      { uuid: offlineUuid('Before'), name: 'Before' },
      { uuid: offlineUuid('Friend'), name: 'Friend' },
    ]),
  );
  await players.setWhitelistEnabled(id, true);
  expect((await players.directory(id)).whitelistEnabled).toBe(true);

  await expect(players.setOp(id, 'Friend', true)).rejects.toMatchObject({
    code: 'player-not-joined',
  });
  await players.banIp(id, '203.0.113.7', 'spam');
  expect((await players.directory(id)).ipBans).toEqual([{ ip: '203.0.113.7', reason: 'spam' }]);

  await players.pardonIp(id, '203.0.113.7');
  await players.setWhitelisted(id, 'Friend', false);
  expect(await read('banned-ips.json')).toEqual([]);
  expect(await read('ops.json')).toEqual([]);
  expect((await read('whitelist.json')).map(entry => entry.name)).toEqual(['Before']);

  await manager.stop(id);
  expect(manager.get(id).facts.whitelist).toBe(true);
}, 240_000);
