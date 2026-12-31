import type { Page } from '@playwright/test';
import { addServer, ask, expect, openTab, test } from './launch';

const SIZES = [
  { width: 860, height: 560, zoom: 1 },
  { width: 960, height: 640, zoom: 1 },
  { width: 960, height: 640, zoom: 1.5 },
  { width: 1440, height: 960, zoom: 1.5 },
  { width: 2560, height: 1440, zoom: 1 },
];
const TABS = {
  'zh-TW': ['總覽', '控制台', '玩家', '世界與備份', '設定'],
  'en-US': ['Overview', 'Console', 'Players', 'Worlds & backups', 'Settings'],
} as const;

const findProblems = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const problems: string[] = [];
    const name = (element: Element): string =>
      `${element.tagName.toLowerCase()}「${(element.textContent ?? '').trim().slice(0, 24)}」`;
    const buttons = [...document.querySelectorAll('button, input, [role=tab], [role=combobox]')]
      .filter(element => element.checkVisibility({ opacityProperty: true }))
      .map(element => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.bottom > 0 && box.top < innerHeight);
    if (document.documentElement.scrollWidth > innerWidth) problems.push('整頁可以橫向捲動');
    for (const { element, box } of buttons)
      if (box.right > innerWidth + 1 || box.left < -1) problems.push(`超出畫面：${name(element)}`);
    for (const [index, one] of buttons.entries())
      for (const other of buttons.slice(index + 1)) {
        if (one.element.contains(other.element) || other.element.contains(one.element)) continue;
        const wide =
          Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
        const tall =
          Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
        if (wide > 2 && tall > 2 && !one.element.closest('nav') && !other.element.closest('nav'))
          problems.push(`重疊：${name(one.element)} 與 ${name(other.element)}`);
      }
    for (const element of document.querySelectorAll('main, main *')) {
      const style = getComputedStyle(element);
      if (style.overflowX === 'auto' && element.scrollWidth > element.clientWidth + 1)
        problems.push(`橫向捲軸：${name(element)}`);
    }
    for (const text of document.querySelectorAll('main :is(label, b, p, h2, h3, span)')) {
      const box = text.getBoundingClientRect();
      const words = (text.textContent ?? '').trim();
      if (words.length > 3 && box.width > 0 && box.width < 40 && box.height > 80)
        problems.push(`文字被擠成直排：${name(text)}`);
    }
    return problems;
  });

for (const language of ['zh-TW', 'en-US'] as const) {
  test(`各種視窗大小與縮放下，畫面不重疊也不超出：${language}`, async ({ launch }) => {
    const { app, page } = await launch();
    const id = await addServer(
      page,
      '名字很長很長的伺服器用來測試畫面會不會被擠壞還要再長一點',
      25781,
    );
    await ask(page, 'server.rename', {
      id,
      name: '名字很長很長的伺服器用來測試畫面會不會被擠壞還要再長一點 VeryLongUnbrokenWord',
    });
    await ask(page, 'app.settings', { language });
    const problems: string[] = [];
    for (const { width, height, zoom } of SIZES) {
      await app.evaluate(
        ({ BrowserWindow }, size) => {
          const [window] = BrowserWindow.getAllWindows();
          window?.setMinimumSize(1, 1);
          window?.setContentSize(size.width, size.height);
          window?.webContents.setZoomFactor(size.zoom);
        },
        { width, height, zoom },
      );
      await expect
        .poll(() => page.evaluate(() => innerWidth), { message: `${width}×${height}@${zoom}` })
        .toBeLessThanOrEqual(Math.ceil(width / zoom) + 20);
      for (const name of TABS[language]) {
        await openTab(page, name);
        await page.waitForTimeout(250);
        const found = await findProblems(page);
        problems.push(...found.map(text => `${width}×${height}@${zoom} ${name} ${text}`));
      }
    }
    expect(problems).toEqual([]);
  });
}

test('只用鍵盤也能切分頁、開關對話框，焦點會回到原處', async ({ launch }) => {
  const { page } = await launch();
  await addServer(page, '鍵盤', 25782);
  await page.getByRole('tab', { name: '總覽' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '控制台' })).toBeFocused();
  await expect(page.getByRole('log')).toBeVisible();
  const settings = page.getByRole('button', { name: '程式設定' });
  await settings.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(settings).toBeFocused();
});
