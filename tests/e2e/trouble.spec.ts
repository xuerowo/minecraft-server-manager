import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { addServer, ask, expect, openTab, test } from './launch';

test('連接埠被占用、start.bat 損壞時，照畫面上的指示就能修好', async ({ workspace, launch }) => {
  const { page } = await launch();
  const id = await addServer(page, '修修看', 25761);
  const directory = join(workspace.servers, id);
  const start = page.getByRole('button', { name: '啟動', exact: true });

  const blocker = createServer().listen(25761, '127.0.0.1');
  await start.click();
  await expect(page.getByRole('alert')).toContainText('連接埠 25761 正被其他程式使用');
  await new Promise(resolve => blocker.close(resolve));

  await writeFile(join(directory, 'start.bat'), 'java 這不是啟動指令');
  await start.click();
  await expect(page.getByRole('alert')).toContainText('重建啟動設定');
  await page.getByRole('button', { name: '打開設定' }).click();
  await page.getByRole('button', { name: '重建啟動設定' }).click();
  await expect(page.getByText('啟動設定已儲存')).toBeVisible();
  expect(await readFile(join(directory, 'start.bat'), 'utf8')).toMatch(/java.* -jar server\.jar/);
  expect((await readdir(directory)).some(name => /^start-old-\d+\.bat$/.test(name))).toBe(true);

  await openTab(page, '總覽');
  await start.click();
  await expect(page.getByText(/已執行/)).toBeVisible({ timeout: 90_000 });
});

test('沒儲存的設定切走再回來還在，丟棄後才消失', async ({ launch }) => {
  const { page } = await launch();
  const first = await addServer(page, '甲', 25762);
  await addServer(page, '乙', 25763);
  const pick = (name: string) => page.getByRole('navigation').getByText(name).click();
  await pick('甲');
  await openTab(page, '設定');
  const motd = page.getByRole('textbox', { name: '伺服器介紹文字' });
  await motd.fill('還沒存');
  await pick('乙');
  await expect(motd).not.toHaveValue('還沒存');
  await pick('甲');
  await openTab(page, '總覽');
  await expect(page.getByRole('img', { name: '有還沒儲存的變更' })).toBeVisible();
  await openTab(page, '設定');
  await expect(motd).toHaveValue('還沒存');
  await page.getByRole('button', { name: '儲存' }).click();
  await expect(page.getByText('設定已儲存')).toBeVisible();
  const saved = await ask(page, 'server.properties', { id: first });
  expect(saved.values.motd).toBe('還沒存');
  await expect(page.getByRole('img', { name: '有還沒儲存的變更' })).toBeHidden();

  await motd.fill('不要了');
  await page.getByRole('button', { name: '放棄變更' }).click();
  await expect(motd).toHaveValue('還沒存');
  await expect(page.getByRole('img', { name: '有還沒儲存的變更' })).toBeHidden();
  expect((await ask(page, 'server.properties', { id: first })).values.motd).toBe('還沒存');
});

test('伺服器資料夾讀不到時說明原因，不會當成沒有伺服器', async ({ workspace, launch }) => {
  await writeFile(join(workspace.root, 'blocked'), '');
  await writeFile(
    join(workspace.root, 'data/settings.json'),
    JSON.stringify({
      language: 'zh-TW',
      serversPath: join(workspace.root, 'blocked/servers'),
      backupsPath: workspace.backups,
    }),
  );
  const { page } = await launch();
  await expect(page.getByRole('heading', { name: '讀不到伺服器資料夾' })).toBeVisible();
  await expect(page.getByText(/打不開這個資料夾/)).toBeVisible();
});

test('還原名單不影響還沒儲存的設定，還原設定才會換掉', async ({ workspace, launch }) => {
  const { page } = await launch();
  const id = await addServer(page, '草稿', 25764);
  const script = join(workspace.servers, id, 'start.bat');
  await writeFile(join(workspace.servers, id, 'whitelist.json'), '[]');
  await ask(page, 'backups.create', { id, note: '名單' });
  const original = await readFile(script, 'utf8');
  await writeFile(script, original.replace(/-Xmx\S+/, '-Xmx3G'));

  await openTab(page, '設定');
  const args = page.getByRole('textbox', { name: 'Java 參數' });
  await args.fill('-XX:+UseZGC');
  const restore = async (part: string): Promise<void> => {
    await openTab(page, '世界與備份');
    const saved = page.getByRole('listitem').filter({ hasText: '名單' });
    await saved.getByRole('button', { name: '還原' }).click();
    await page.getByRole('checkbox', { name: part }).click();
    await page.getByRole('dialog').getByRole('button', { name: '還原' }).click();
    await expect(page.getByText(/已還原到/).first()).toBeVisible();
    await openTab(page, '設定');
  };
  await restore('白名單、管理員和封鎖名單');
  await expect(args).toHaveValue('-XX:+UseZGC');
  await restore('伺服器設定');
  await expect(args).not.toHaveValue('-XX:+UseZGC');

  await args.fill('-XX:+UseZGC');
  await page.getByRole('button', { name: '儲存' }).click();
  await expect(page.getByText('啟動設定已儲存')).toBeVisible();
  const saved = await readFile(script, 'utf8');
  expect(saved).toContain('-XX:+UseZGC');
  expect(saved).not.toContain('3G');
});
