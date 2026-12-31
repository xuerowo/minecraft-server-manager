import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readdir, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test } from 'vitest';
import { AppError } from '@shared/errors';
import type { BackupInfo } from '@shared/types';
import { BackupStore, createBackup, restoreBackup, selectExpired } from '@lib/backup';
import { META_DIR } from '@lib/layout';
import { readProperties } from '@lib/propertiesFile';
import { recoverInterruptedSwap, Swap } from '@lib/swap';
import { createVerifiedZip, withZip } from '@lib/zip';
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
  '島國 V1_nether/DIM-1/region/r.0.0.mca': 'nether region',
};

const setup = async () => {
  const root = await temporaryDirectory();
  const directory = join(root, 'servers', 'a');
  await writeTree(directory, FILES);
  const subject = {
    id: 'a',
    key: 'key-a',
    name: '甲',
    directory,
    worldName: '島國 V1',
    version: '1.20.1',
    kind: 'vanilla' as const,
    jar: 'server.jar',
  };
  return { directory, subject, store: new BackupStore(join(root, 'backups')) };
};

const lockExclusively = async (path: string): Promise<() => Promise<void>> => {
  const script = `$f=[IO.File]::Open('${path}','Open','Read','None');Write-Output ready;[Console]::In.ReadLine()`;
  const child = spawn('powershell', ['-NoProfile', '-Command', script], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  await once(child.stdout, 'data');
  const closed = once(child, 'close');
  const release = async (): Promise<void> => {
    child.stdin.end('\n');
    await closed;
  };
  onTestFinished(release);
  return release;
};

const nothing = { world: null, program: false, settings: false, playerLists: false, mods: false };
const worldOnly = { ...nothing, world: '島國 V1' };

const legacyArchive = async (root: string, files: Record<string, string>): Promise<string> => {
  const path = join(root, 'a', 'old_2025-09-07T02-26-14-796Z.zip');
  await mkdir(join(root, 'a'), { recursive: true });
  const extra = Object.entries(files).map(([name, content]) => ({ name, content }));
  await createVerifiedZip(path, [], { extra });
  return path;
};

const code = (error: unknown): string => (error instanceof AppError ? error.code : String(error));

describe('備份', () => {
  test('包含世界、設定與名單，略過可重新產生的檔案', async () => {
    const { subject, store } = await setup();
    await createBackup(store.directory, subject, 'manual', '開打魔王前');
    const [info] = await store.list({ id: 'a', name: '甲' });
    expect(info).toMatchObject({
      reason: 'manual',
      note: '開打魔王前',
      worlds: ['島國 V1'],
      expires: false,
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
      '島國 V1_the_end/DIM1/region/r.0.0.mca': 'leftover',
    });
    await restoreBackup(path, directory, '島國 V1', worldOnly);
    const after = await readTree(directory);
    expect(after['島國 V1/region/r.0.0.mca']).toBe(FILES['島國 V1/region/r.0.0.mca']);
    expect(after['server.properties']).toContain('motd=new');
    expect(after['ops.json']).toBe('[2]');
    expect(Object.keys(after).filter(name => /r\.9\.9|the_end|worldstead/.test(name))).toEqual([]);
  });

  test('備份的世界不是使用中的那個時，放回原本的資料夾並切換過去', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, {
      '新世界/level.dat': 'other',
      'server.properties': 'level-name=新世界\nmotd=new\n',
      '島國 V1/region/r.9.9.mca': 'leftover',
    });
    await restoreBackup(path, directory, '新世界', worldOnly);
    const after = await readTree(directory);
    expect(after['島國 V1/level.dat']).toBe('level');
    expect(after['島國 V1/region/r.9.9.mca']).toBeUndefined();
    expect(after['新世界/level.dat']).toBe('other');
    expect(after['server.properties']).toContain('motd=new');
    expect((await readProperties(directory)).get('level-name')).toBe('島國 V1');
  });

  test('只還原設定時，使用中的世界不變，其他世界不會被混進備份', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, { '別的世界/level.dat': 'x', '別的世界/region/r.0.0.mca': 'old' });
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, {
      '別的世界/region/r.0.0.mca': 'new',
      'server.properties': 'level-name=別的世界\nmotd=new\n',
    });
    await restoreBackup(path, directory, '別的世界', { ...nothing, settings: true });
    const after = await readTree(directory);
    expect(after['別的世界/region/r.0.0.mca']).toBe('new');
    expect(after['server.properties']).toContain('motd=old');
    expect((await readProperties(directory)).get('level-name')).toBe('別的世界');
  });

  test('備份之後才加的模組與名單會一起移除，備份當時沒有任何模組也一樣', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, { ...subject, kind: 'fabric' }, 'before-mods');
    const [info] = await store.list({ id: 'a', name: '甲' });
    expect(info).toMatchObject({ withoutMods: true });
    expect(info?.parts).toContain('mods');
    await writeTree(directory, { 'mods/new.jar': 'x', 'whitelist.json': '[1]' });
    await restoreBackup(path, directory, '島國 V1', {
      ...nothing,
      playerLists: true,
      mods: true,
    });
    const after = await readTree(directory);
    expect(after['mods/new.jar']).toBeUndefined();
    expect(after['whitelist.json']).toBeUndefined();
    expect(after['ops.json']).toBe('[1]');
  });

  test('升級前備份會連程式與啟動指令一起換回，新程式不殘留', async () => {
    const { directory, subject, store } = await setup();
    const script = (jar: string): string => `@echo off\r\njava -Xmx2G -jar ${jar} nogui\r\n`;
    await rm(join(directory, 'server.jar'));
    await writeTree(directory, {
      'paper-1.20.1.jar': 'old',
      'start.bat': script('paper-1.20.1.jar'),
    });
    const path = await createBackup(
      store.directory,
      { ...subject, jar: 'paper-1.20.1.jar' },
      'before-upgrade',
    );
    await rm(join(directory, 'paper-1.20.1.jar'));
    await writeTree(directory, { 'server.jar': 'new', 'start.bat': script('server.jar') });
    await restoreBackup(
      path,
      directory,
      '島國 V1',
      { ...worldOnly, program: true },
      { currentJar: 'server.jar' },
    );
    const after = await readTree(directory);
    expect(after['paper-1.20.1.jar']).toBe('old');
    expect(after['server.jar']).toBeUndefined();
    expect(after['start.bat']).toContain('paper-1.20.1.jar');
  });

  test('世界檔案被占用時整個退回原狀', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await writeFile(join(directory, 'ops.json'), '[3]');
    const before = await readTree(directory);
    const release = await lockExclusively(join(directory, '島國 V1_nether', 'level.dat'));
    await expect(
      restoreBackup(path, directory, '島國 V1', { ...worldOnly, playerLists: true }),
    ).rejects.toMatchObject({ code: 'file-locked' });
    await release();
    expect(await readdir(join(directory, META_DIR))).toEqual([]);
    expect(await readTree(directory)).toEqual(before);
  });

  test('連退回都失敗時保留原檔，之後能復原', async () => {
    const { directory } = await setup();
    const before = await readTree(directory);
    const swap = new Swap(directory);
    await swap.prepare();
    await writeTree(swap.stage, { 'ops.json': '[9]', '島國 V1/level.dat': 'new' });
    const releaseNether = await lockExclusively(join(directory, '島國 V1_nether', 'level.dat'));
    const job = swap.apply(['島國 V1', 'ops.json', '島國 V1_nether']).catch(code);
    const meta = join(directory, META_DIR);
    await expect
      .poll(() => readFile(join(directory, '島國 V1/level.dat'), 'utf8').catch(() => ''))
      .toBe('new');
    const aside = (await readdir(meta)).find(name => name.startsWith('old-'))!;
    const releaseOriginal = await lockExclusively(join(meta, aside, '島國 V1', 'level.dat'));
    expect(await job).toBe('swap-incomplete');
    await swap.discardStage();
    await Promise.all([releaseNether(), releaseOriginal()]);
    expect(await readFile(join(meta, aside, '島國 V1', 'level.dat'), 'utf8')).toBe('level');
    await expect(new Swap(directory).apply(['ops.json'])).rejects.toMatchObject({
      code: 'swap-incomplete',
    });
    expect(await recoverInterruptedSwap(directory)).toBe('rolled-back');
    expect(await readTree(directory)).toEqual(before);
  }, 30_000);

  test('外來的復原紀錄指向別處時，不移動也不刪除任何東西', async () => {
    const { directory } = await setup();
    const root = join(directory, '..', '..');
    await writeTree(root, { 'precious.txt': 'keep' });
    const id = '6f1a1f38-7a07-4a8e-9a7d-0c5b8a3c1c11';
    for (const path of [
      '../../precious.txt',
      'C:/precious.txt',
      '.worldstead/x',
      'a/../../b',
      '',
    ]) {
      const journal = { id, committed: false, targets: [{ path, existed: false }] };
      await writeTree(directory, { '.worldstead/swap.json': JSON.stringify(journal) });
      await expect(recoverInterruptedSwap(directory)).rejects.toMatchObject({
        code: 'swap-record-damaged',
      });
    }
    expect((await readTree(root))['precious.txt']).toBe('keep');
  });
});

describe('備份列表', () => {
  test('一份損壞不影響其他份，殘留的暫存檔會清掉', async () => {
    const { subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'hourly');
    const folder = join(store.directory, 'a');
    await writeFile(join(folder, 'broken.zip'), 'not a zip');
    await createVerifiedZip(join(folder, 'odd.zip'), [], {
      extra: [{ name: 'worldstead-backup.json', content: '{oops' }],
    });
    await writeFile(join(folder, '2026-01-01_00-00-00-000_hourly.zip.partial'), 'x');
    await writeFile(join(folder, '我的檔案.partial'), 'x');
    await store.sweep();
    const found = await store.list({ id: 'a', name: '甲', key: 'key-a' });
    expect(found.filter(info => !info.damaged).map(info => info.id)).toEqual([path]);
    expect(found.filter(info => info.damaged)).toHaveLength(2);
    expect((await readdir(folder)).filter(name => name.endsWith('.partial'))).toEqual([
      '我的檔案.partial',
    ]);
  });

  test('同名伺服器重建後，不會清掉前一台的備份', async () => {
    const { subject, store } = await setup();
    await createBackup(store.directory, subject, 'hourly');
    const owner = (key: string) => ({ id: 'a', name: '甲', key });
    expect((await store.list(owner('key-a')))[0]?.expires).toBe(true);
    expect((await store.list(owner('key-b')))[0]?.expires).toBe(false);
    expect(await store.prune(0, new Map([['a', owner('key-b')]]))).toEqual([]);
  });

  test('刪除伺服器前，把留在裡面的舊備份搬到備份資料夾', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await mkdir(join(directory, 'backups'));
    await writeFile(join(directory, 'backups', '打王前_1.zip'), await readFile(path));
    await store.rescue({ id: 'a', name: '甲', directory });
    expect((await store.list({ id: 'a', name: '甲' })).map(info => info.id)).toContain(
      join(store.directory, 'a', '打王前_1.zip'),
    );
  });

  test('世界放在別的硬碟並用連結接回來時，內容也會備份到', async () => {
    const { directory, subject, store } = await setup();
    const elsewhere = join(directory, '..', '..', 'elsewhere');
    await writeTree(elsewhere, { 'r.0.0.mca': 'linked' });
    await symlink(elsewhere, join(directory, '島國 V1', 'DIM1'), 'junction');
    await symlink(directory, join(directory, '島國 V1', 'loop'), 'junction');
    const path = await createBackup(store.directory, subject, 'manual');
    const names = await withZip(path, zip => Promise.resolve(zip.entries.map(entry => entry.name)));
    expect(names).toContain('島國 V1/DIM1/r.0.0.mca');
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

  test('保留每小時 24 份、每日 7 份、每週 4 份', () => {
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

  test('短時間內多次還原時，最近的每一份都還在，較早的整點備份也沒被擠掉', () => {
    const burst = Array.from({ length: 30 }, (_, index) => make('a', index / 60));
    const hourly = Array.from({ length: 10 }, (_, index) => make('a', index + 2));
    const expired = selectExpired([...burst, ...hourly], Infinity).map(info => info.id);
    expect(expired).toEqual(burst.slice(24).map(info => info.id));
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

describe('世界的認定', () => {
  test('設定與資料夾大小寫不同時，仍備份目前的世界', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, { 'World/level.dat': 'level', 'World/region/r.0.0.mca': 'mine' });
    const path = await createBackup(store.directory, { ...subject, worldName: 'world' }, 'manual');
    const names = await withZip(path, zip => Promise.resolve(zip.entries.map(({ name }) => name)));
    expect(names).toContain('World/region/r.0.0.mca');
    expect(names).not.toContain('島國 V1/level.dat');
  });

  test('名稱像附屬維度的獨立世界，不會被備份、還原或覆蓋', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, { '島國 V1_nether/region/r.0.0.mca': 'independent' });
    const path = await createBackup(store.directory, subject, 'manual');
    const names = await withZip(path, zip => Promise.resolve(zip.entries.map(({ name }) => name)));
    expect(names.filter(name => name.includes('_nether'))).toEqual([]);
    await restoreBackup(path, directory, '島國 V1', worldOnly);
    expect((await readTree(directory))['島國 V1_nether/region/r.0.0.mca']).toBe('independent');
  });

  test('舊版程式一次備份多張世界時，只換掉選的那張', async () => {
    const { directory, store } = await setup();
    const path = await legacyArchive(store.directory, {
      '甲/level.dat': '舊甲',
      '甲_nether/level.dat': '舊甲地獄',
      '甲_nether/DIM-1/region/r.0.0.mca': 'x',
      '乙/level.dat': '舊乙',
    });
    expect((await store.list({ id: 'a', name: '甲' }))[0]?.worlds).toEqual(['甲', '乙']);
    await writeTree(directory, { '甲/level.dat': '新甲', '乙/level.dat': '新乙' });
    await restoreBackup(path, directory, '乙', { ...nothing, world: '甲' });
    expect(await readTree(directory)).toMatchObject({
      '甲/level.dat': '舊甲',
      '甲_nether/level.dat': '舊甲地獄',
      '乙/level.dat': '新乙',
    });
  });

  test('備份裡的附屬維度，現在成了獨立世界時拒絕還原', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, { '島國 V1_nether/region/r.0.0.mca': 'independent' });
    const before = await readTree(directory);
    await expect(restoreBackup(path, directory, '島國 V1', worldOnly)).rejects.toMatchObject({
      code: 'restore-would-overwrite',
      params: { name: '島國 V1_nether' },
    });
    expect(await readTree(directory)).toEqual(before);
  });

  test('名稱像附屬維度的獨立世界還沒有任何地形時，還原也不會移走它', async () => {
    const { directory, subject, store } = await setup();
    await rm(join(directory, '島國 V1_nether'), { recursive: true });
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, {
      '島國 V1_nether/level.dat': 'mine',
      '島國 V1_nether/playerdata/me.dat': 'mine',
    });
    await mkdir(join(directory, '島國 V1_nether/region'));
    await mkdir(join(directory, '島國 V1_nether/DIM-1/region'), { recursive: true });
    await restoreBackup(path, directory, '島國 V1', worldOnly);
    expect(await readTree(directory)).toMatchObject({
      '島國 V1_nether/level.dat': 'mine',
      '島國 V1_nether/playerdata/me.dat': 'mine',
    });
  });

  test('附屬維度還沒有地形時，備份後還原不會少掉它的檔案', async () => {
    const { directory, subject, store } = await setup();
    await rm(join(directory, '島國 V1_nether/DIM-1/region/r.0.0.mca'));
    const path = await createBackup(store.directory, subject, 'manual');
    await rm(join(directory, '島國 V1/session.lock'));
    const before = await readTree(directory);
    await restoreBackup(path, directory, '島國 V1', worldOnly);
    expect(await readTree(directory)).toEqual(before);
  });

  test('備份時殘缺的世界後來修好了，還原設定不會蓋到它', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, { 'old/region/r.0.0.mca': 'old', 'old/playerdata/a.dat': 'old' });
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, {
      'old/level.dat': 'fixed',
      'old/region/r.0.0.mca': 'fixed',
      'old/playerdata/a.dat': 'fixed',
    });
    await restoreBackup(path, directory, '島國 V1', { ...nothing, settings: true });
    expect(await readTree(directory)).toMatchObject({
      'old/region/r.0.0.mca': 'fixed',
      'old/playerdata/a.dat': 'fixed',
    });
  });

  test('模組設定裡有像世界的資料夾名稱時，設定照樣全部還原', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, { 'config/dimensions/a.json': 'old', 'config/other.toml': 'old' });
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, { 'config/dimensions/a.json': 'new', 'config/other.toml': 'new' });
    await restoreBackup(path, directory, '島國 V1', { ...nothing, settings: true });
    expect(await readTree(directory)).toMatchObject({
      'config/dimensions/a.json': 'old',
      'config/other.toml': 'old',
    });
  });

  test('缺少世界資訊檔的備份不能拿來換掉世界', async () => {
    const { directory, store } = await setup();
    const path = await legacyArchive(store.directory, {
      '島國 V1/region/r.0.0.mca': 'x',
      '島國 V1/players/data/someone.dat': 'x',
      '島國 V1_nether/region/r.0.0.mca': 'x',
    });
    const [info] = await store.list({ id: 'a', name: '甲' });
    expect(info).toMatchObject({ worlds: [], parts: [] });
    const before = await readTree(directory);
    await expect(restoreBackup(path, directory, '島國 V1', worldOnly)).rejects.toMatchObject({
      code: 'archive-no-world',
    });
    expect(await readTree(directory)).toEqual(before);
  });
});

describe('名稱寫法不同', () => {
  test('世界、維度與程式只有大小寫不同時，還原後都還在', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, {
      'World/level.dat': 'level',
      'world_nether/level.dat': 'nether',
      'world_nether/DIM-1/region/r.0.0.mca': 'nether region',
      'World_the_end/region/placeholder': '',
      'start.bat': '@echo off\r\njava -jar .\\Server.jar nogui\r\n',
    });
    await rm(join(directory, 'World_the_end/region/placeholder'));
    await writeTree(directory, { 'World_the_end/DIM1/region/r.0.0.mca': 'end' });
    const mine = { ...subject, worldName: 'World', jar: '.\\Server.jar' };
    const path = await createBackup(store.directory, mine, 'before-upgrade');
    const [info] = await store.list({ id: 'a', name: '甲' });
    expect(info).toMatchObject({ worlds: ['World'] });
    expect(info?.parts).toContain('program');
    await restoreBackup(
      path,
      directory,
      'World',
      { ...nothing, world: 'World', program: true },
      { currentJar: 'Server.jar', protect: () => Promise.resolve(path) },
    );
    expect(await readTree(directory)).toMatchObject({
      'World/level.dat': 'level',
      'world_nether/level.dat': 'nether',
      'World_the_end/DIM1/region/r.0.0.mca': 'end',
      'server.jar': 'jar',
    });
  });

  test('2.0.0 的備份沒有記下程式檔名，仍認得出來', async () => {
    const { directory, subject, store } = await setup();
    await writeTree(directory, { 'start.bat': 'java -jar Server.jar nogui\r\n' });
    const { jar: _unknown, ...older } = subject;
    await createBackup(store.directory, older as typeof subject, 'before-upgrade');
    expect((await store.list({ id: 'a', name: '甲' }))[0]?.parts).toContain('program');
  });
});

describe('還原前的保護', () => {
  const everything = { ...worldOnly, settings: true, playerLists: true, mods: true };

  test('會被換掉的檔案有任何一個沒備份到，就不還原', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'manual');
    await writeTree(directory, { '島國 V1_the_end/DIM1/region/r.0.0.mca': 'added later' });
    const before = await readTree(directory);
    await expect(
      restoreBackup(path, directory, '島國 V1', everything, {
        protect: () => Promise.resolve(path),
      }),
    ).rejects.toMatchObject({
      code: 'restore-unprotected',
      params: { file: '島國 V1_the_end/DIM1/region/r.0.0.mca' },
    });
    expect(await readTree(directory)).toEqual(before);
  });

  test('全部備份到時照常還原，連程式一起換也一樣', async () => {
    const { directory, subject, store } = await setup();
    const path = await createBackup(store.directory, subject, 'before-upgrade');
    await writeTree(directory, { '島國 V1/level.dat': 'later', 'server.jar': 'later' });
    let kept = '';
    await restoreBackup(
      path,
      directory,
      '島國 V1',
      { ...everything, program: true },
      {
        currentJar: 'server.jar',
        protect: async () =>
          (kept = await createBackup(store.directory, subject, 'before-restore', '', {
            withProgram: true,
          })),
      },
    );
    expect(await readTree(directory)).toMatchObject({
      '島國 V1/level.dat': 'level',
      'server.jar': 'jar',
    });
    await restoreBackup(
      kept,
      directory,
      '島國 V1',
      { ...everything, program: true },
      { currentJar: 'server.jar' },
    );
    expect(await readTree(directory)).toMatchObject({
      '島國 V1/level.dat': 'later',
      'server.jar': 'later',
    });
  });
});

test('備份裡沒有伺服器程式時，不會為了換回程式而刪掉現有的', async () => {
  const { directory, subject, store } = await setup();
  const path = await createBackup(store.directory, subject, 'manual');
  await expect(
    restoreBackup(
      path,
      directory,
      '島國 V1',
      { ...worldOnly, program: true },
      { currentJar: 'server.jar' },
    ),
  ).rejects.toMatchObject({ code: 'jar-missing' });
  expect((await readTree(directory))['server.jar']).toBe('jar');
});

test('備份裡只有別的 jar、沒有真正的伺服器程式時，不提供換回程式', async () => {
  const { directory, subject, store } = await setup();
  await writeTree(directory, {
    'tool.jar': 'tool',
    'start.bat': '@echo off\r\njava -jar gone.jar nogui\r\n',
  });
  await rm(join(directory, 'server.jar'));
  await createBackup(store.directory, { ...subject, jar: null }, 'before-upgrade');
  const [recorded] = await store.list({ id: 'a', name: '甲' });
  expect(recorded?.parts).not.toContain('program');
  await rm(recorded!.id);
  await legacyArchive(store.directory, {
    'tool.jar': 'tool',
    'start.bat': '@echo off\r\njava -jar gone.jar nogui\r\n',
  });
  const [older] = await store.list({ id: 'a', name: '甲' });
  expect(older?.parts).toEqual(['settings']);
  await rm(older!.id);
  await writeTree(directory, { 'bin/server.jar': 'nested' });
  await createBackup(store.directory, { ...subject, jar: 'bin/server.jar' }, 'before-upgrade');
  const [nested] = await store.list({ id: 'a', name: '甲' });
  expect(nested?.parts).not.toContain('program');
});

test('正在還原的備份不會被自動清理刪掉', async () => {
  const { subject, store } = await setup();
  const path = await createBackup(store.directory, subject, 'hourly');
  await createBackup(store.directory, subject, 'hourly');
  const owners = new Map([['a', { id: 'a', name: '甲', key: 'key-a' }]]);
  store.pinned.add(path);
  await store.prune(0, owners);
  expect((await store.list({ id: 'a', name: '甲', key: 'key-a' })).map(info => info.id)).toContain(
    path,
  );
});

test('試跑用的程序還在時，不清掉它的資料夾', async () => {
  const { directory } = await setup();
  const stage = join(directory, META_DIR, `new-${crypto.randomUUID()}`);
  const record = {
    guardPid: process.pid,
    javaPid: null,
    startedAt: Date.now() - process.uptime() * 1000,
    endedAt: null,
    exitCode: null,
    managerLost: false,
    forced: false,
  };
  await writeTree(stage, { [`${META_DIR}/session.json`]: JSON.stringify(record), 'world/a': 'x' });
  await recoverInterruptedSwap(directory);
  expect((await readTree(stage))['world/a']).toBe('x');
  await writeTree(stage, {
    [`${META_DIR}/session.json`]: JSON.stringify({ ...record, startedAt: 1 }),
  });
  await recoverInterruptedSwap(directory);
  expect(await readdir(join(directory, META_DIR))).toEqual([]);
});

describe('備份途中檔案變動', () => {
  test('世界檔案變了就整份重做，存下的是變動後的完整內容', async () => {
    const { directory, subject, store } = await setup();
    const region = join(directory, '島國 V1/region/r.0.0.mca');
    let changed = false;
    const path = await createBackup(store.directory, subject, 'hourly', '', {
      onProgress: stage => {
        if (stage !== 'compressing' || changed) return;
        changed = true;
        writeFileSync(region, 'changed while saving');
      },
    });
    const content = await withZip(path, zip => zip.read('島國 V1/region/r.0.0.mca'));
    expect(content?.toString()).toBe('changed while saving');
    expect((await store.list({ id: 'a', name: '甲', key: 'key-a' })).length).toBe(1);
  });

  test('一直在變就說沒備份成，不留下前後不一致的備份', async () => {
    const { directory, subject, store } = await setup();
    const region = join(directory, '島國 V1/region/r.0.0.mca');
    let count = 0;
    await expect(
      createBackup(store.directory, subject, 'hourly', '', {
        onProgress: stage => {
          if (stage === 'compressing') writeFileSync(region, `round ${count++}`);
        },
      }),
    ).rejects.toMatchObject({ code: 'backup-incomplete' });
    expect(await store.list({ id: 'a', name: '甲', key: 'key-a' })).toEqual([]);
  });

  test('列出清單後才改寫變長的設定與名單，存下的是完整內容', async () => {
    const { directory, subject, store } = await setup();
    const path = join(directory, '島國 V1/zz-stats.json');
    await writeFile(path, '{"a":1}');
    const longer = JSON.stringify({ played: 'x'.repeat(500) });
    const archive = await createBackup(store.directory, subject, 'hourly', '', {
      onProgress: stage => {
        if (stage === 'compressing') writeFileSync(path, longer);
      },
    });
    const content = await withZip(archive, zip => zip.read('島國 V1/zz-stats.json'));
    expect(content?.toString()).toBe(longer);
  });

  test('列出清單後消失的暫存檔，重做一次就好', async () => {
    const { directory, subject, store } = await setup();
    const path = join(directory, '島國 V1/zz-stats.json.tmp');
    await writeFile(path, 'temporary');
    await createBackup(store.directory, subject, 'hourly', '', {
      onProgress: stage => {
        if (stage === 'compressing') rmSync(path, { force: true });
      },
    });
    expect(await store.list({ id: 'a', name: '甲', key: 'key-a' })).toHaveLength(1);
  });

  test('一直變長的其他檔案不影響備份', async () => {
    const { directory, subject, store } = await setup();
    const log = join(directory, '島國 V1/growing.sqlite');
    await writeFile(log, 'start');
    const path = await createBackup(store.directory, subject, 'hourly', '', {
      onProgress: () => appendFileSync(log, 'more'),
    });
    await withZip(path, zip => zip.verify());
    expect(await store.list({ id: 'a', name: '甲', key: 'key-a' })).toHaveLength(1);
  });
});
