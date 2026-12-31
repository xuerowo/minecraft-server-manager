import { Menu, nativeImage, Tray } from 'electron';
import type { Translate } from '@shared/i18n';
import type { ServerSummary } from '@shared/types';

export interface TrayActions {
  open: (id?: string) => void;
  quit: () => void;
}

export class TrayIcon {
  private readonly tray: Tray;

  constructor(
    icon: string,
    private readonly actions: TrayActions,
  ) {
    this.tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
    this.tray.on('click', () => actions.open());
  }

  render(t: Translate, servers: ServerSummary[]): void {
    const active = servers.filter(server => server.state !== 'stopped');
    const online = active.reduce((sum, server) => sum + server.players.length, 0);
    this.tray.setToolTip(
      active.length === 0
        ? t('app.name')
        : t('tray.tooltip', { servers: active.length, players: online }),
    );
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: t('tray.open'), click: () => this.actions.open() },
        ...(active.length > 0 ? [{ type: 'separator' as const }] : []),
        ...active.map(server => ({
          label: `${server.name}  ${t(`state.${server.state}`)}`,
          click: () => this.actions.open(server.id),
        })),
        { type: 'separator' },
        { label: t('tray.quit'), click: () => this.actions.quit() },
      ]),
    );
  }

  destroy(): void {
    this.tray.destroy();
  }
}
