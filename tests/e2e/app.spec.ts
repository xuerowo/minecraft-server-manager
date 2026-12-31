import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, open, quit, test } from './launch';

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

const tab = (page: Page, name: string): Promise<void> => page.getByRole('tab', { name }).click();

test('從零開始：建立、下指令、備份、還原、改設定、重開、刪除', async ({ workspace }) => {
  let opened = await open(workspace);
  let { page } = opened;
  await expect(page.getByRole('heading', { name: '開一個你們的世界' })).toBeVisible();
  await createServer(page, '週末生存', 25751);

  await tab(page, '控制台');
  const command = page.getByRole('textbox', { name: '指令' });
  await command.fill('say 你好，世界');
  await command.press('Enter');
  await expect(page.getByText('[Server] 你好，世界')).toBeVisible();
  const properties = join(workspace.servers, '1.20.1-週末生存/server.properties');
  expect(await readFile(properties, 'utf8')).toMatch(/^server-ip=127\.0\.0\.1$/m);
  await command.press('ArrowUp');
  await expect(command).toHaveValue('say 你好，世界');

  await tab(page, '世界與備份');
  await page.getByRole('button', { name: '立刻備份' }).click();
  await page.getByRole('textbox', { name: '備註' }).fill('第一天');
  await page.getByRole('dialog').getByRole('button', { name: '立刻備份' }).click();
  await expect(page.getByText('第一天')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('button', { name: '還原' })).toBeDisabled();

  await tab(page, '總覽');
  await page.getByRole('button', { name: '停止', exact: true }).click();
  const start = page.getByRole('button', { name: '啟動', exact: true });
  await expect(start).toBeVisible({ timeout: 40_000 });

  await tab(page, '世界與備份');
  await page.getByRole('button', { name: '還原' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '還原' }).click();
  await expect(page.getByText('還原前')).toBeVisible({ timeout: 40_000 });

  await tab(page, '設定');
  const name = page.getByRole('textbox', { name: '顯示名稱' });
  await name.fill('改過的名字');
  await name.press('Enter');
  await expect(page.getByRole('navigation').getByText('改過的名字')).toBeVisible();
  await quit(opened);

  opened = await open(workspace);
  ({ page } = opened);
  await expect(page.getByRole('navigation').getByText('改過的名字')).toBeVisible();
  await tab(page, '設定');
  await page.getByRole('button', { name: '刪除伺服器' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '移到資源回收筒' }).click();
  await expect(page.getByRole('heading', { name: '開一個你們的世界' })).toBeVisible();
  expect(await readdir(workspace.servers)).toEqual([]);
  expect(await readdir(join(workspace.backups, '1.20.1-週末生存'))).toHaveLength(2);
  await quit(opened);
});

test('關閉視窗後伺服器繼續跑，結束程式時會先存檔', async ({ workspace }) => {
  const opened = await open(workspace);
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
  await expect(page.getByText(/已執行/)).toBeAttached();
  await quit(opened);
  const log = await readFile(join(workspace.servers, '1.20.1-背景執行/logs/latest.log'), 'utf8');
  expect(log).toMatch(/Stopping server[\s\S]*Saving worlds/);
});

test('切換語言會立刻套用，重開後仍保留', async ({ workspace }) => {
  let opened = await open(workspace);
  await opened.page.getByRole('button', { name: '程式設定' }).click();
  await opened.page.getByRole('combobox', { name: '語言' }).click();
  await opened.page.getByRole('option', { name: 'English' }).click();
  await expect(opened.page.getByRole('heading', { name: 'App settings' })).toBeVisible();
  await quit(opened);
  opened = await open(workspace);
  await expect(opened.page.getByRole('button', { name: 'Add server' }).first()).toBeVisible();
  await quit(opened);
});
