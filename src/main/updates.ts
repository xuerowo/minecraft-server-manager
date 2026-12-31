import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateState } from '@shared/types';

const CHECK_INTERVAL_MS = 12 * 60 * 60_000;

export class UpdateService {
  private current: UpdateState = { state: 'idle' };
  private readonly updater = electronUpdater.autoUpdater;
  private version = '';

  constructor(private readonly onChange: () => void) {
    this.updater.autoDownload = true;
    this.updater.autoInstallOnAppQuit = true;
    this.updater.logger = null;
    this.updater.on('update-available', info => {
      this.version = info.version;
      this.set({ state: 'available', version: info.version });
    });
    this.updater.on('update-not-available', () => this.set({ state: 'current' }));
    this.updater.on('download-progress', progress =>
      this.set({ state: 'downloading', version: this.version, fraction: progress.percent / 100 }),
    );
    this.updater.on('update-downloaded', info =>
      this.set({ state: 'ready', version: info.version }),
    );
    this.updater.on('error', () => this.set({ state: 'unavailable' }));
  }

  get state(): UpdateState {
    return this.current;
  }

  private set(state: UpdateState): void {
    this.current = state;
    this.onChange();
  }

  schedule(): void {
    if (!app.isPackaged) return;
    void this.check();
    setInterval(() => void this.check(), CHECK_INTERVAL_MS).unref();
  }

  async check(): Promise<void> {
    if (!app.isPackaged) return this.set({ state: 'unavailable' });
    if (this.current.state === 'downloading' || this.current.state === 'ready') return;
    this.set({ state: 'checking' });
    await this.updater.checkForUpdates().catch(() => this.set({ state: 'unavailable' }));
  }

  install(): void {
    this.updater.quitAndInstall(true, true);
  }
}
