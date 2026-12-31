import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { ask, expect, openTab, quit, test } from './launch';

const createServer = async (page: Page, name: string, port: number): Promise<void> => {
  await page.getByRole('button', { name: '新增伺服器' }).first().click();
  await page.getByRole('textbox', { name: '名稱' }).fill(name);
  const submit = page.getByRole('button', { name: '建立並啟動' });
  await page.getByRole('combobox', { name: '版本' }).click();
  await page.getByRole('option', { name: '1.20.1', exact: true }).click();
  await page.getByLabel('連接埠').fill(String(port));
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox').click();
  await submit.click();
  await expect(page.getByText(/已執行/)).toBeVisible({ timeout: 90_000 });
};

test('從零開始：建立、下指令、備份、還原、改設定、重開、刪除', async ({ workspace, launch }) => {
  let opened = await launch();
  let { page } = opened;
  await expect(page.getByRole('heading', { name: '開一個你們的世界' })).toBeVisible();
  await createServer(page, '週末生存', 25751);

  await openTab(page, '控制台');
  const command = page.getByRole('combobox', { name: '指令' });
  await command.fill('say 你好，世界');
  await command.press('Enter');
  await expect(page.getByText('[Server] 你好，世界')).toBeVisible();
  const properties = join(workspace.servers, '1.20.1-週末生存/server.properties');
  expect(await readFile(properties, 'utf8')).toMatch(/^server-ip=127\.0\.0\.1$/m);
  await command.press('ArrowUp');
  await expect(command).toHaveValue('say 你好，世界');
  await command.fill('gamem');
  await command.press('Tab');
  await command.pressSequentially('cr');
  await command.press('Tab');
  await expect(command).toHaveValue('gamemode creative ');
  await command.fill('');

  await openTab(page, '世界與備份');
  await page.getByRole('button', { name: '立刻備份' }).click();
  await page.getByRole('textbox', { name: '備註' }).fill('第一天');
  await page.getByRole('dialog').getByRole('button', { name: '立刻備份' }).click();
  await expect(page.getByText('第一天')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('button', { name: '還原' })).toBeDisabled();

  await openTab(page, '總覽');
  await page.getByRole('button', { name: '停止', exact: true }).click();
  const start = page.getByRole('button', { name: '啟動', exact: true });
  await expect(start).toBeVisible({ timeout: 40_000 });

  const world = join(workspace.servers, '1.20.1-週末生存/world');
  await writeFile(join(world, '備份之後才有.txt'), '');
  await rm(join(world, 'level.dat'));
  const names = join(workspace.servers, '1.20.1-週末生存/whitelist.json');
  await writeFile(names, '[{"uuid":"069a79f4-44e9-4726-a5be-fca90e38aaf5","name":"Notch"}]');
  await writeFile(
    properties,
    (await readFile(properties, 'utf8')).replace(/^motd=.*$/m, 'motd=after-backup'),
  );
  await openTab(page, '世界與備份');
  const saved = page.getByRole('listitem').filter({ hasText: '第一天' });
  await saved.getByRole('button', { name: '還原' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('會換掉現有的世界「world」')).toBeVisible();
  await expect(dialog.getByText('模組或外掛')).toBeHidden();
  await dialog.getByRole('button', { name: '還原' }).click();
  await expect(page.getByText(/已還原到/)).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('還原前', { exact: true })).toBeVisible();
  const restored = await readdir(world);
  expect(restored).toContain('level.dat');
  expect(restored).not.toContain('備份之後才有.txt');
  expect(await readFile(properties, 'utf8')).toMatch(/^server-port=25751$/m);
  expect(await readFile(properties, 'utf8')).toMatch(/^motd=after-backup$/m);
  expect(await readFile(names, 'utf8')).toContain('Notch');

  await openTab(page, '設定');
  const name = page.getByRole('textbox', { name: '顯示名稱' });
  await name.fill('改過的名字');
  await name.press('Enter');
  await expect(page.getByRole('navigation').getByText('改過的名字')).toBeVisible();
  await quit(opened);

  opened = await launch();
  ({ page } = opened);
  await expect(page.getByRole('navigation').getByText('改過的名字')).toBeVisible();
  await openTab(page, '設定');
  await page.getByRole('button', { name: '刪除伺服器' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '移到資源回收筒' }).click();
  await expect(page.getByRole('heading', { name: '開一個你們的世界' })).toBeVisible();
  expect(await readdir(workspace.servers)).toEqual([]);
  expect(await readdir(join(workspace.backups, '1.20.1-週末生存'))).toHaveLength(3);
  await quit(opened);
});

test('關閉視窗後伺服器繼續跑，結束程式時會先存檔', async ({ workspace, launch }) => {
  const opened = await launch();
  const { app, page } = opened;
  await createServer(page, '背景執行', 25752);
  const closeWindow = (): Promise<void> =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  const visible = (): Promise<boolean | undefined> =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible());

  await closeWindow();
  await expect(page.getByRole('heading', { name: '據點會留在右下角' })).toBeVisible();
  await page.getByRole('button', { name: '知道了，收起視窗' }).click();
  await expect.poll(visible).toBe(false);
  const [server] = await ask(page, 'servers.list', null);
  await new Promise(resolve => setTimeout(resolve, 3_000));
  await ask(page, 'server.command', { id: server?.id ?? '', command: 'say 還活著' });
  await expect
    .poll(async () => {
      const lines = await ask(page, 'server.console', { id: server?.id ?? '' });
      return lines.some(line => line.text.includes('[Server] 還活著'));
    })
    .toBe(true);
  await quit(opened);
  const log = await readFile(join(workspace.servers, '1.20.1-背景執行/logs/latest.log'), 'utf8');
  expect(log).toMatch(/Stopping server[\s\S]*Saving worlds/);
});

test('系統沒有照要求結束時，程式會自己關掉，之後能再打開', async ({ launch }) => {
  const { app, page } = await launch();
  await app.evaluate(({ app: electron }) => void (electron.quit = () => undefined));
  const closed = app.waitForEvent('close', { timeout: 20_000 });
  await ask(page, 'app.quit', null).catch(() => undefined);
  await closed;
  await quit(await launch());
});

test('切換語言會立刻套用，重開後仍保留', async ({ launch }) => {
  let opened = await launch();
  await opened.page.getByRole('button', { name: '程式設定' }).click();
  await opened.page.getByRole('combobox', { name: '語言' }).click();
  await opened.page.getByRole('option', { name: 'English' }).click();
  await expect(opened.page.getByRole('heading', { name: 'App settings' })).toBeVisible();
  await quit(opened);
  opened = await launch();
  await expect(opened.page.getByRole('button', { name: 'Add server' }).first()).toBeVisible();
  await quit(opened);
});
