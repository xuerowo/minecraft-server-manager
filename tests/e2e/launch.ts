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
import {
  CALL_CHANNEL,
  type CommandInput,
  type CommandName,
  type CommandOutput,
} from '../../src/shared/ipc';
import type { CreatableKind } from '../../src/shared/types';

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

type Launch = () => Promise<Opened>;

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
        if (name === 'server.start' || name === 'server.restart') {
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

const open = async (
  { executable, root, servers }: Workspace,
  onStart: (app: ElectronApplication) => void,
): Promise<Opened> => {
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
  onStart(app);
  const page = await app.firstWindow();
  await isolate(app, servers);
  await page.waitForSelector('nav');
  return { app, page };
};

export const test = base.extend<LaunchOptions & { workspace: Workspace; launch: Launch }>({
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
  launch: async ({ workspace }, use) => {
    const running = new Set<ElectronApplication>();
    await use(() =>
      open(workspace, app => {
        running.add(app);
        app.once('close', () => running.delete(app));
      }),
    );
    for (const app of running) await quit({ app }).catch(() => void app.process().kill());
  },
});

export const quit = async ({ app }: Pick<Opened, 'app'>): Promise<void> => {
  const closed = app.waitForEvent('close', { timeout: 60_000 });
  await app.evaluate(({ app: electron }) => electron.quit()).catch(() => undefined);
  await closed;
};

export const ask = async <Name extends CommandName>(
  page: Page,
  name: Name,
  input: CommandInput<Name>,
): Promise<CommandOutput<Name>> => {
  const result = await page.evaluate(([command, value]) => window.worldstead.call(command, value), [
    name,
    input,
  ] as const);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};

export const addServer = (
  page: Page,
  name: string,
  port: number,
  kind: CreatableKind = 'vanilla',
  version = '1.20.1',
): Promise<string> =>
  ask(page, 'servers.create', { name, kind, version, port, maxMemoryMb: 1024, acceptEula: true });

export const openTab = (page: Page, name: string): Promise<void> =>
  page.getByRole('tab', { name }).click();

export { expect };
