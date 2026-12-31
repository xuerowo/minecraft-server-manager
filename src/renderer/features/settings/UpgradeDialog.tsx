import { useState } from 'react';
import type { CreatableKind, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useCall } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, closeDialog, hasMods, say } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import { Failed, Loading } from '../../ui/states';
import { KindField, VersionField } from '../create/fields';
import { isAtLeast, isRelease, useVersionChoice } from '../create/versions';

const UpgradeForm = ({
  server,
  kinds,
  worldVersion,
}: {
  server: ServerSummary;
  kinds: CreatableKind[];
  worldVersion: string | undefined;
}) => {
  const t = useText();
  const [kind, setKind] = useState<CreatableKind>(
    kinds.find(value => value === server.kind) ?? kinds[0] ?? 'vanilla',
  );
  const known = isRelease(server.version);
  const worldIsNewer =
    worldVersion !== undefined && known && !isAtLeast(server.version, worldVersion);
  const choice = useVersionChoice(kind, {
    preferred: worldIsNewer ? worldVersion : undefined,
    minimum: worldIsNewer ? worldVersion : known ? server.version : undefined,
  });
  const { version } = choice;
  const unchanged = version === server.version && kind === server.kind;

  const submit = async (): Promise<void> => {
    closeDialog();
    if (await attempt(call('server.upgrade', { id: server.id, kind, version }))) {
      say(t('upgrade.done', { name: server.name, version }));
    }
  };

  return (
    <>
      <KindField value={kind} onChange={setKind} allowed={kinds} />
      <VersionField
        choice={choice}
        hint={worldIsNewer ? t('upgrade.worldNeeds', { version: worldVersion }) : undefined}
      />
      {hasMods(server) && (
        <p className={page.warn}>
          {t('upgrade.modsWarning', {
            tab: t(server.kind === 'paper' ? 'tab.plugins' : 'tab.mods'),
          })}
        </p>
      )}
      <Button tone="primary" large disabled={!version || unchanged} onClick={() => void submit()}>
        {!version
          ? t(choice.loading ? 'common.loading' : 'create.noVersion')
          : unchanged
            ? t('upgrade.same')
            : t('upgrade.submit', { version })}
      </Button>
    </>
  );
};

export const UpgradeDialog = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const { id } = server;
  const kinds = useCall('server.upgrade-kinds', { id });
  const worlds = useCall('worlds.list', { id });
  const error = kinds.error ?? worlds.error;
  return (
    <Dialog
      title={t('upgrade.title', { name: server.name })}
      lead={t('upgrade.lead')}
      onClose={closeDialog}
    >
      {error ? (
        <Failed error={error} onRetry={() => void Promise.all([kinds.reload(), worlds.reload()])} />
      ) : !kinds.data || !worlds.data ? (
        <Loading />
      ) : kinds.data.length === 0 ? (
        <p>{t('upgrade.unsupported', { kind: t(`kind.${server.kind}`) })}</p>
      ) : (
        <UpgradeForm
          server={server}
          kinds={kinds.data}
          worldVersion={worlds.data.find(world => world.active)?.version}
        />
      )}
    </Dialog>
  );
};
