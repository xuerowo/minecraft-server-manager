import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addServer, ask, expect, openTab, test } from './launch';

test('拖進地圖壓縮檔會變成伺服器，封面先遮住', async ({ launch }) => {
  test.slow();
  const { page } = await launch();
  const source = await addServer(page, '地圖來源', 25771);
  await ask(page, 'server.start', { id: source });
  await expect(page.getByText(/已執行/)).toBeVisible({ timeout: 90_000 });
  await ask(page, 'server.stop', { id: source });
  await expect
    .poll(async () => (await ask(page, 'backups.list', { id: source })).length, {
      timeout: 60_000,
    })
    .toBe(1);
  const [archive] = await ask(page, 'backups.list', { id: source });

  await page.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'handoff';
    document.body.append(input);
  });
  await page.setInputFiles('#handoff', archive?.id ?? '');
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#handoff');
    const dataTransfer = new DataTransfer();
    const file = input?.files?.[0];
    if (file) dataTransfer.items.add(file);
    input?.remove();
    for (const type of ['dragenter', 'drop'])
      window.dispatchEvent(new DragEvent(type, { dataTransfer, cancelable: true }));
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('1.20.1 的地圖')).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: '版本' })).toContainText('1.20.1');
  await dialog.getByRole('textbox', { name: '名稱' }).fill('冒險地圖');
  await dialog.getByRole('checkbox').click();
  await dialog.getByRole('button', { name: '建立並啟動' }).click();
  await expect(page.getByRole('navigation').getByText('冒險地圖')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(/已執行/)).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('button', { name: '探索地圖' })).toBeHidden();
  await page.getByRole('button', { name: '顯示地圖' }).click();
  await expect(page.getByRole('button', { name: '探索地圖' })).toBeVisible();
});

test('Fabric 伺服器能搜尋並安裝模組，相依一起裝好', async ({ workspace, launch }) => {
  test.slow();
  const { page } = await launch();
  const id = await addServer(page, '模組', 25772, 'fabric', '1.21.8');
  await openTab(page, '模組');
  await page.getByRole('radio', { name: '尋找' }).click();
  await page.getByRole('textbox', { name: '搜尋' }).fill('no chat reports');
  const hit = page.getByRole('listitem').filter({ hasText: 'No Chat Reports' }).first();
  await hit.getByRole('button', { name: '安裝' }).click({ timeout: 40_000 });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('必要的相依項目').first()).toBeVisible({ timeout: 40_000 });
  await dialog.getByRole('button', { name: '安裝' }).click();
  await expect(page.getByText(/^已安裝 /)).toBeVisible({ timeout: 90_000 });
  const files = await readdir(join(workspace.servers, id, 'mods'));
  expect(files.filter(name => name.endsWith('.jar')).length).toBeGreaterThan(1);
});

test('玩家頁：封鎖 IP 並解除，內容真的寫進伺服器', async ({ launch }) => {
  const { page } = await launch();
  const id = await addServer(page, '名單', 25773);
  await openTab(page, '玩家');
  await page.getByRole('radio', { name: /封鎖/ }).click();
  await page.getByRole('textbox', { name: /IP 位址/ }).fill('203.0.113.7');
  await page.getByRole('button', { name: '封鎖 IP' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '封鎖' }).click();
  await expect(page.getByRole('radio', { name: '封鎖（1）' })).toBeVisible();
  expect((await ask(page, 'players.list', { id })).ipBans).toMatchObject([{ ip: '203.0.113.7' }]);
  await page.getByRole('button', { name: '解除封鎖' }).click();
  await expect(page.getByText('沒有封鎖任何人')).toBeVisible();
});

test('玩家頁：有頭像就顯示，沒有的維持字母', async ({ workspace, launch }) => {
  const known = '069a79f4-44e9-4726-a5be-fca90e38aaf5';
  const unknown = 'f498513c-e8c8-3773-be26-ecfc7ed5185d';
  const icon = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  await mkdir(join(workspace.root, 'data/faces'));
  await writeFile(join(workspace.root, 'data/faces', `${known}.png`), icon);
  const { page } = await launch();
  const id = await addServer(page, '頭像', 25774);
  await writeFile(
    join(workspace.servers, id, 'whitelist.json'),
    JSON.stringify([
      { uuid: known, name: 'Notch' },
      { uuid: unknown, name: 'jeb_' },
    ]),
  );
  await openTab(page, '玩家');
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(row('jeb_')).toBeVisible();
  const picture = row('Notch').locator('img');
  await expect
    .poll(() => picture.evaluate(image => (image as HTMLImageElement).naturalWidth))
    .toBe(1);
  await expect(row('jeb_').locator('img')).toHaveCount(0);
  await expect(row('jeb_').getByText('J', { exact: true })).toBeVisible();
});
