import { join } from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { EVENT_CHANNEL, type AppEvents, type EventName } from '@shared/ipc';

const TITLE_BAR = { color: '#00000000', symbolColor: '#e8ece9', height: 44 };

export const APP_ORIGIN = 'worldstead://app';

export interface MainWindow {
  readonly browser: BrowserWindow;
  send<Name extends EventName>(name: Name, payload: AppEvents[Name]): void;
  reveal(): void;
}

export const createMainWindow = (icon: string, hidden: boolean): MainWindow => {
  const browser = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 560,
    show: false,
    backgroundColor: '#0d100f',
    title: app.getName(),
    icon,
    titleBarStyle: 'hidden',
    titleBarOverlay: TITLE_BAR,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  browser.removeMenu();
  if (!hidden) browser.once('ready-to-show', () => browser.show());

  const allowed = process.env.ELECTRON_RENDERER_URL ?? `${APP_ORIGIN}/`;
  browser.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(allowed)) event.preventDefault();
  });
  browser.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/modrinth\.com\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  browser.webContents.session.setPermissionRequestHandler((_contents, permission, decide) =>
    decide(permission === 'clipboard-sanitized-write'),
  );
  void browser.loadURL(process.env.ELECTRON_RENDERER_URL ?? `${APP_ORIGIN}/index.html`);

  return {
    browser,
    send: (name, payload) => {
      if (!browser.isDestroyed()) browser.webContents.send(EVENT_CHANNEL, name, payload);
    },
    reveal: () => {
      if (browser.isMinimized()) browser.restore();
      browser.show();
      browser.focus();
    },
  };
};
