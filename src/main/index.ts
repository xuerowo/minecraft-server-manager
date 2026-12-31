import { appendFile, mkdir, realpath, rename, stat } from 'node:fs/promises';
import { freemem, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron';
import { AppError, toErrorInfo } from '@shared/errors';
import { createTranslator, type Translate } from '@shared/i18n';
import { CALL_CHANNEL, type CommandName, type Result } from '@shared/ipc';
import type { AppSettings, AppStatus } from '@shared/types';
import { isDirectory, isWithin } from '@lib/files';
import { createHandlers } from './handlers';
import { createNotifier } from './notifications';
import { declareScheme, serveAssets } from './protocol';
import { createServices, type Services } from './services';
import { SettingsStore } from './settings';
import { TrayIcon } from './tray';
import { UpdateService } from './updates';
import { APP_ORIGIN, createMainWindow, type MainWindow } from './window';

const APP_ID = 'io.github.xuerowo.worldstead';
const LOG_LIMIT_BYTES = 2 * 1024 * 1024;
const HIDDEN_FLAG = '--hidden';
const MEGABYTE = 1024 * 1024;

declareScheme();
app.setName('Worldstead');
app.setAppUserModelId(APP_ID);
nativeTheme.themeSource = 'dark';
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(process.env.LOCALAPPDATA ?? app.getPath('appData'), 'Worldstead'));
}

const EXIT_GRACE_MS = 5_000;
const logFolder = join(app.getPath('userData'), 'logs');
const icon = join(import.meta.dirname, '../../resources/icon.ico');

const writeLog = async (context: string, error: unknown): Promise<void> => {
  const file = join(logFolder, 'worldstead.log');
  await mkdir(logFolder, { recursive: true });
  const size = await stat(file).then(
    info => info.size,
    () => 0,
  );
  if (size > LOG_LIMIT_BYTES) await rename(file, join(logFolder, 'worldstead.old.log'));
  const cause =
    error instanceof Error && error.cause instanceof Error ? `\n  cause: ${error.cause.stack}` : '';
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  await appendFile(file, `${new Date().toISOString()} [${context}] ${detail}${cause}\n`);
};

const report = (context: string, error: unknown): void => {
  writeLog(context, error).catch((failure: unknown) => console.error(context, error, failure));
};

process.on('unhandledRejection', error => report('unhandled', error));
process.on('uncaughtException', error => report('uncaught', error));

class Application {
  private window!: MainWindow;
  private tray!: TrayIcon;
  private readonly updates = new UpdateService(() => this.announceStatus());
  private quitting = false;
  private finished = false;

  constructor(private readonly services: Services) {}

  private get settings(): AppSettings {
    return this.services.settings.current;
  }

  private translate = (): Translate => createTranslator(this.settings.language);

  private status = (): AppStatus => ({
    version: app.getVersion(),
    settings: this.settings,
    totalMemoryMb: Math.round(totalmem() / MEGABYTE),
    freeMemoryMb: Math.round(freemem() / MEGABYTE),
    update: this.updates.state,
  });

  private announceStatus(): void {
    this.window.send('app.status', this.status());
  }

  async start(): Promise<void> {
    const { manager, covers, maps, network, faces } = this.services;
    serveAssets(join(import.meta.dirname, '../renderer'), {
      cover: (id, thumbnail) => covers.file(manager.get(id), thumbnail),
      tile: ({ id, dimension, zoom, x, z }, signal) =>
        maps.tile(manager.get(id).worldDirectory, dimension, zoom, x, z, signal),
      face: uuid => faces.file(uuid),
    });
    this.window = createMainWindow(icon, process.argv.includes(HIDDEN_FLAG));
    this.tray = new TrayIcon(icon, {
      open: id => this.show(id),
      quit: () => void this.quit(),
    });
    this.registerCommands();
    this.relayEvents();
    this.guardWindow();

    await manager.scan().catch((error: unknown) => report('scan', error));
    this.renderTray();
    void network.releaseLeftovers();
    void manager.startMarked();
    this.updates.schedule();
  }

  reveal(): void {
    this.window.reveal();
  }

  private show(id?: string): void {
    this.window.reveal();
    if (id !== undefined) this.window.send('app.select', { id });
  }

  private registerCommands(): void {
    const handlers = createHandlers(this.services, {
      window: () => this.window.browser,
      translate: this.translate,
      status: this.status,
      applySettings: change => this.applySettings(change),
      hide: () => this.window.browser.hide(),
      quit: () => void this.quit(),
      checkUpdate: () => this.updates.check(),
      installUpdate: () => void this.quit(true),
      logFolder,
    });
    const allowed = process.env.ELECTRON_RENDERER_URL ?? APP_ORIGIN;
    ipcMain.handle(
      CALL_CHANNEL,
      async (event, name: CommandName, input: unknown): Promise<Result<unknown>> => {
        try {
          if (!event.senderFrame?.url.startsWith(allowed))
            throw new AppError('permission-denied', { file: '' });
          if (!Object.hasOwn(handlers, name)) throw new Error(`unknown command: ${name}`);
          const handler = handlers[name];
          const run = handler.run as (value: unknown) => unknown;
          return { ok: true, value: await run(handler.input.parse(input ?? null)) };
        } catch (error) {
          const info = toErrorInfo(error);
          if (info.code !== 'cancelled') report(name, error);
          return { ok: false, error: info };
        }
      },
    );
  }

  private relayEvents(): void {
    const { manager, backups, network, covers } = this.services;
    const { window } = this;
    const notify = createNotifier({
      settings: () => this.settings,
      translate: this.translate,
      isVisible: () => window.browser.isVisible() && !window.browser.isMinimized(),
      open: id => this.show(id),
    });
    manager.on('changed', summary => {
      window.send('server.changed', summary);
      this.renderTray();
    });
    manager.on('removed', id => {
      window.send('server.removed', { id });
      this.renderTray();
    });
    let drawing = Promise.resolve();
    manager.on('scanned', server => {
      drawing = drawing
        .then(() => covers.refresh(server))
        .catch((error: unknown) => report('cover', error));
    });
    manager.on('lines', (id, lines) => window.send('server.lines', { id, lines }));
    manager.on('metric', (id, sample) => window.send('server.metric', { id, sample }));
    manager.on('fault', (context, error) => report(context, error));
    manager.on('stop-slow', id => {
      window.reveal();
      window.send('server.stop-slow', { id });
    });
    manager.on('event', (id, event) => {
      window.send('server.event', { id, event });
      const server = manager.summary(manager.get(id));
      if (event.kind === 'join')
        notify(server, { kind: 'join', player: String(event.params.player ?? '') });
      if (event.kind === 'start-failed') notify(server, { kind: 'startFailed' });
    });
    manager.on('exit', (server, exit) => {
      if (exit.outcome === 'crashed') notify(manager.summary(server), { kind: 'crash' });
      covers.render(server).catch((error: unknown) => report('cover', error));
    });
    manager.tasks.on('change', task => window.send('task.changed', task));
    backups.on('changed', id => window.send('backups.changed', { id }));
    backups.on('failed', (server, error) => {
      report('backup', error);
      notify(manager.summary(server), { kind: 'backupFailed' });
    });
    network.on('changed', id => window.send('network.changed', { id }));
    covers.on('changed', server => window.send('map.changed', { id: server.id }));
  }

  private renderTray(): void {
    this.tray.render(this.translate(), this.services.manager.list());
  }

  private guardWindow(): void {
    const { browser } = this.window;
    browser.on('close', event => {
      if (this.finished) return;
      event.preventDefault();
      if (this.quitting) return;
      if (!this.services.manager.isBusy()) void this.quit();
      else if (this.settings.closeHintShown) browser.hide();
      else this.window.send('app.close-hint', null);
    });
    browser.on('query-session-end', event => {
      if (this.finished || !this.services.manager.isBusy()) return;
      event.preventDefault();
      void this.quit();
    });
    app.on('before-quit', event => {
      if (this.finished) return;
      event.preventDefault();
      void this.quit();
    });
  }

  private async applySettings(change: Partial<AppSettings>): Promise<void> {
    const { manager, backups, settings } = this.services;
    const chosen = [change.serversPath, change.backupsPath].filter(path => path !== undefined);
    for (const path of chosen)
      if (!(await isDirectory(path))) throw new AppError('directory-unavailable', { path });
    if (chosen.length > 0) {
      const { serversPath, backupsPath } = { ...this.settings, ...change };
      if (isWithin(await locationOf(serversPath), await locationOf(backupsPath)))
        throw new AppError('backups-inside-servers');
      const program = dirname(app.getPath('exe'));
      const locations = await Promise.all(chosen.map(locationOf));
      if (locations.some(path => isWithin(program, path))) throw new AppError('inside-program');
    }
    const movesBackups =
      change.backupsPath !== undefined && change.backupsPath !== this.settings.backupsPath;
    if (movesBackups && manager.tasks.isRunning('backup', 'restore', 'upgrade'))
      throw new AppError('server-busy');
    if (change.serversPath && change.serversPath !== this.settings.serversPath)
      await manager.relocate(change.serversPath);
    if (movesBackups && change.backupsPath) backups.relocate(change.backupsPath);
    if (change.launchAtLogin !== undefined) {
      app.setLoginItemSettings({ openAtLogin: change.launchAtLogin, args: [HIDDEN_FLAG] });
    }
    await settings.update(change);
    this.renderTray();
    this.announceStatus();
  }

  async quit(installUpdate = false): Promise<void> {
    if (this.quitting) return;
    this.quitting = true;
    const { manager, backups, network, maps } = this.services;
    if (manager.isBusy()) this.window.send('app.quitting', null);
    const steps = [
      () => manager.tasks.cancelAll(),
      () => manager.stopAll(),
      () => manager.tasks.finished(),
      () => network.dispose(),
    ];
    for (const step of steps) await step().catch((error: unknown) => report('quit', error));
    backups.dispose();
    maps.dispose();
    this.finished = true;
    this.tray.destroy();
    setTimeout(() => process.kill(process.pid), EXIT_GRACE_MS);
    if (installUpdate) this.updates.install();
    else app.quit();
  }
}

const locationOf = (path: string): Promise<string> => realpath(path).catch(() => path);

const main = async (): Promise<void> => {
  if (!app.requestSingleInstanceLock()) {
    app.exit();
    return;
  }
  await app.whenReady();
  const settings = await SettingsStore.load(
    join(app.getPath('userData'), 'settings.json'),
    join(app.getPath('appData'), 'minecraft-server-manager', 'settings.json'),
    app.getLocale(),
  );
  const application = new Application(createServices(settings));
  app.on('second-instance', () => application.reveal());
  app.on('window-all-closed', () => undefined);
  await application.start();
};

main().catch((error: unknown) => {
  report('startup', error);
  if (BrowserWindow.getAllWindows().length === 0) app.exit(1);
});
