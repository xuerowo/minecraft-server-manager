import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { SettingsStore } from '../../../src/main/settings';
import { temporaryDirectory, writeTree } from '../../helpers/temp';

const load = (root: string) =>
  SettingsStore.load(join(root, 'settings.json'), join(root, 'old/settings.json'), 'en-US');

test('第一次開啟沿用舊版的伺服器位置與語言，之後不再讀舊設定', async () => {
  const root = await temporaryDirectory();
  await writeTree(root, {
    'my servers/keep': '',
    'old/settings.json': JSON.stringify({
      language: 'zh-CN',
      customServerPath: join(root, 'my servers'),
    }),
  });
  const first = await load(root);
  expect(first.current).toMatchObject({
    language: 'zh-CN',
    serversPath: join(root, 'my servers'),
    backupsPath: join(root, 'backups'),
  });
  await first.update({ language: 'en-US' });
  const second = await load(root);
  expect(second.current.language).toBe('en-US');
  expect(second.machine).toBe(first.machine);
});

test('舊設定指到不存在的資料夾或內容損壞時，用預設值開啟', async () => {
  const root = await temporaryDirectory();
  await writeTree(root, {
    'old/settings.json': JSON.stringify({ customServerPath: join(root, 'gone'), language: 5 }),
  });
  expect((await load(root)).current).toMatchObject({ language: 'en-US', backupLimitGb: 100 });
  await writeTree(root, { 'settings.json': '{"language":"zh-T' });
  expect((await load(root)).current.language).toBe('en-US');
  expect(await readFile(join(root, 'settings.json.broken'), 'utf8')).toBe('{"language":"zh-T');
});
