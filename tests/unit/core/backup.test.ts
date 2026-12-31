import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test } from 'vitest';
import type { BackupInfo } from '@shared/types';
import { BackupStore, createBackup, restoreBackup, selectExpired } from '@lib/backup';
import { META_DIR } from '@lib/layout';
import { recoverInterruptedSwap, Swap } from '@lib/swap';
import { readTree, temporaryDirectory, writeTree } from '../../helpers/temp';

const FILES = {
  'server.jar': 'jar',
  'server.properties': 'level-name=島國 V1\nmotd=old\n',
  'ops.json': '[1]',
  'logs/latest.log': 'log',
  'libraries/a.jar': 'lib',
  '島國 V1/level.dat': 'level',
  '島國 V1/session.lock': 'lock',
  '島國 V1/region/r.0.0.mca': 'region'.repeat(5000),
  '島國 V1_nether/level.dat': 'nether',
};

const setup = async () => {
  const root = await temporaryDirectory();
  const directory = join(root, 'servers', 'a');
  await writeTree(directory, FILES);
  const subject = {
    id: 'a',
    name: '甲',
    directory,
    worldName: '島國 V1',
    version: '1.20.1',
    kind: 'vanilla' as const,
  };
  return { directory, subject, store: new BackupStore(join(root, 'backups')) };
};

const lockExclusively = async (path: string): Promise<void> => {
  const script = `$f=[IO.File]::Open('${path}','Open','Read','None');Write-Output ready;[Console]::In.ReadLine()`;
  const child = spawn('powershell', ['-NoProfile', '-Command', script], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  await once(child.stdout, 'data');
  onTestFinished(async () => {
    const closed = once(child, 'close');
    child.stdin.end('\n');
    await closed;
  });
};

const worldOnly = { world: true, settings: false, playerLists: false, mods: false };

describe('備份', () => {
  test('包含世界、設定與名單，略過可重新產生的檔案', async () => {
    const { subject, store } = await setup();
    await createBackup(store.directory, subject, 'manual', '開打魔王前');
    const [info] = await store.list({ id: 'a', name: '甲' });
    expect(info).toMatchObject({
      reason: 'manual',
      note: '開打魔王前',
      worldName: '島國 V1',
      expires: false,
      legacy: false,
    });
  });

  test('有檔案讀不到時失敗，而且不留下任何備份', async () => {
    const { directory, subject, store } = await setup();
    await lockExclusively(join(directory, '島國 V1', 'region', 'r.0.0.mca'));
    await expect(createBackup(store.directory, subject, 'manual')).rejects.toMatchObject({
      code: 'file-locked',
    });
    expect(await store.list({ id: 'a', name: '甲' })).toEqual([]);
    expect(await readdir(join(store.directory, 'a'))).toEqual([]);
  });

  test('取消時不留下任何備份', async () => {
    const { subject, store } = await setup();
    const controller = new AbortController();
    const job = createBackup(store.directory, subject, 'manual', '', {
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
    await expect(job).rejects.toMatchObject({ code: 'cancelled' });
    expect(await readdir(join(store.directory, 'a'))).toEqual([]);
  });

  test('損壞的備份不能還原，現有檔案不受影響', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    const { size } = await import('node:fs').then(fs => fs.statSync(path));
    await truncate(path, size - 200);
    const before = await readTree(directory);
    await expect(restoreBackup(path, directory, '島國 V1', worldOnly)).rejects.toMatchObject({
      code: 'archive-corrupt',
    });
    expect(await readTree(directory)).toEqual(before);
  });
});

describe('還原', () => {
  test('只還原世界時，設定與名單不動，新世界的檔案不殘留', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, {
      'server.properties': 'level-name=島國 V1\nmotd=new\n',
      'ops.json': '[2]',
      '島國 V1/region/r.0.0.mca': 'changed',
      '島國 V1/region/r.9.9.mca': 'leftover',
      '島國 V1_the_end/level.dat': 'leftover',
    });
    await restoreBackup(path, directory, '島國 V1', worldOnly);
    const after = await readTree(directory);
    expect(after['島國 V1/region/r.0.0.mca']).toBe(FILES['島國 V1/region/r.0.0.mca']);
    expect(after['server.properties']).toContain('motd=new');
    expect(after['ops.json']).toBe('[2]');
    expect(Object.keys(after).filter(name => /r\.9\.9|the_end|worldstead/.test(name))).toEqual([]);
  });

  test('世界改名後還原到目前的名稱', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await restoreBackup(path, directory, '新名字', { ...worldOnly, settings: true });
    const after = await readTree(directory);
    expect(after['新名字/level.dat']).toBe('level');
    expect(after['新名字_nether/level.dat']).toBe('nether');
    expect(after['server.properties']).toContain('motd=old');
    expect(after['server.properties']).not.toContain('level-name=島國');
  });

  test('世界檔案被占用時整個退回原狀', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await writeFile(join(directory, 'ops.json'), '[3]');
    const before = await readTree(directory);
    await lockExclusively(join(directory, '島國 V1_nether', 'level.dat'));
    await expect(
      restoreBackup(path, directory, '島國 V1', { ...worldOnly, playerLists: true }),
    ).rejects.toMatchObject({ code: 'file-locked' });
    expect(await readdir(join(directory, META_DIR))).toEqual([]);
    expect(await readTree(directory).catch(() => before)).toEqual(before);
  });

  test('替換到一半程式被殺，下次開啟時退回原狀', async () => {
    const { directory } = await setup();
    const before = await readTree(directory);
    const swap = new Swap(directory);
    await swap.prepare();
    await writeTree(swap.stage, { 'ops.json': '[9]', 'extra.json': 'x' });
    const crash = new Promise<void>(() => undefined);
    void swap.apply(['ops.json', 'extra.json', '島國 V1'], () => crash);
    await expect.poll(async () => (await readTree(directory))['ops.json']).toBe('[9]');
    await expect.poll(async () => (await readTree(directory))['extra.json']).toBe('x');
    expect(await recoverInterruptedSwap(directory)).toBe('rolled-back');
    const after = await readTree(directory);
    expect(after).toEqual(before);
  });
});

describe('保留規則', () => {
  const HOUR = 3_600_000;
  const make = (serverId: string, hoursAgo: number, size = 1): BackupInfo =>
    ({
      id: `${serverId}-${hoursAgo}`,
      serverId,
      createdAt: Date.UTC(2026, 11, 31, 12) - hoursAgo * HOUR,
      size,
    }) as BackupInfo;

  test('保留最近 24 份、每日 7 份、每週 4 份', () => {
    const all = Array.from({ length: 24 * 60 }, (_, hour) => make('a', hour));
    const expired = new Set(selectExpired(all, Infinity));
    const kept = all.filter(info => !expired.has(info));
    expect(kept.slice(0, 24).map(info => info.id)).toEqual(all.slice(0, 24).map(info => info.id));
    const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
    const startOfWeek = (at: number): number => {
      const day = new Date(startOfDay(at));
      return day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    };
    const newestPer = (period: (at: number) => number, count: number): string[] =>
      [...new Map(all.toReversed().map(info => [period(info.createdAt), info.id])).values()].slice(
        -count,
      );
    const expected = new Set([
      ...all.slice(0, 24).map(info => info.id),
      ...newestPer(startOfDay, 7),
      ...newestPer(startOfWeek, 4),
    ]);
    expect(new Set(kept.map(info => info.id))).toEqual(expected);
  });

  test('超過總上限時先刪最舊的，但每台至少留最新一份', () => {
    const all = [make('a', 1, 40), make('a', 5, 40), make('b', 900, 40), make('c', 2, 40)];
    expect(selectExpired(all, 100).map(info => info.id)).toEqual(['a-5']);
  });
});

test('備份資料夾不存在時列表是空的', async () => {
  const root = await temporaryDirectory();
  await rm(root, { recursive: true });
  expect(await new BackupStore(join(root, 'none')).listAll()).toEqual([]);
});
