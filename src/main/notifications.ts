import { Notification } from 'electron';
import type { Translate } from '@shared/i18n';
import type { AppSettings, ServerSummary } from '@shared/types';

export type Notice =
  { kind: 'crash' } | { kind: 'join'; player: string } | { kind: 'backupFailed' };

export interface NotifierContext {
  settings: () => AppSettings;
  translate: () => Translate;
  isVisible: () => boolean;
  open: (id: string) => void;
}

export const createNotifier =
  ({ settings, translate, isVisible, open }: NotifierContext) =>
  (server: ServerSummary, notice: Notice): void => {
    if (isVisible() || !settings().notifications[notice.kind] || !Notification.isSupported())
      return;
    const t = translate();
    const params = { server: server.name, player: notice.kind === 'join' ? notice.player : '' };
    const notification = new Notification({
      title: t(`notice.${notice.kind}.title`, params),
      body: t(`notice.${notice.kind}.body`, params),
      silent: true,
    });
    notification.on('click', () => open(server.id));
    notification.show();
  };
