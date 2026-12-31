import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  _electron,
  expect,
  test as base,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { CALL_CHANNEL } from '../../src/shared/ipc';

export interface LaunchOptions {
  executable: string | null;
}

export interface Workspace {
  executable: string | null;
  root: string;
  servers: string;
  backups: string;
}

export interface Opened {
  app: ElectronApplication;
  page: Page;
}

const SHARED_JAVA = join(tmpdir(), 'worldstead-test-java');

const isolate = (app: ElectronApplication, servers: string): Promise<void> =>
  app.evaluate(
    ({ BrowserWindow, ipcMain, shell }, { channel, folder }) => {
      type Handler = (event: unknown, name: string, input: unknown) => Promise<unknown>;
      const { existsSync, readFileSync, writeFileSync } = process.getBuiltinModule('node:fs');
      const { rm } = process.getBuiltinModule('node:fs/promises');
      const path = process.getBuiltinModule('node:path');

      BrowserWindow.prototype.show = function show() {
        this.setPosition(-20000, -20000);
        this.setSkipTaskbar(true);
        this.showInactive();
      };
      BrowserWindow.prototype.focus = () => undefined;
      BrowserWindow.getAllWindows()[0]?.show();
      shell.trashItem = path => rm(path, { recursive: true, force: true });

      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const original = handlers.get(channel);
      if (!original) throw new Error('call handler is missing');
      handlers.set(channel, (event, name, input) => {
        if (name === 'server.start') {
          const file = path.join(folder, (input as { id: string }).id, 'server.properties');
          const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
          const kept = text.split(/\r?\n/).filter(line => line && !line.startsWith('server-ip='));
          writeFileSync(file, [...kept, 'server-ip=127.0.0.1', ''].join('\n'));
        }
        return original(event, name, input);
      });
    },
    { channel: CALL_CHANNEL, folder: servers },
  );

export const open = async ({ executable, root, servers }: Workspace): Promise<Opened> => {
  const app = await _electron.launch({
    ...(executable ? { executablePath: resolve(executable) } : {}),
    args: [
      ...(executable ? [] : ['.']),
      '--hidden',
      '--disable-gpu',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      `--user-data-dir=${join(root, 'data')}`,
    ],
  });
  const page = await app.firstWindow();
  await isolate(app, servers);
  await page.waitForSelector('nav');
  return { app, page };
};

export const test = base.extend<LaunchOptions & { workspace: Workspace }>({
  executable: [null, { option: true }],
  workspace: async ({ executable }, use) => {
    const root = await mkdtemp(join(tmpdir(), 'worldstead-e2e-'));
    const servers = join(root, 'servers');
    const backups = join(root, 'backups');
    await mkdir(servers);
    await mkdir(backups);
    await mkdir(join(root, 'data'));
    if (existsSync(SHARED_JAVA)) await symlink(SHARED_JAVA, join(root, 'data/java'), 'junction');
    await writeFile(
      join(root, 'data/settings.json'),
      JSON.stringify({ language: 'zh-TW', serversPath: servers, backupsPath: backups }),
    );
    await use({ executable, root, servers, backups });
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  },
});

export const quit = async ({ app }: Opened): Promise<void> => {
  const closed = app.waitForEvent('close', { timeout: 60_000 });
  await app.evaluate(({ app: electron }) => electron.quit()).catch(() => undefined);
  await closed;
};

export { expect };
