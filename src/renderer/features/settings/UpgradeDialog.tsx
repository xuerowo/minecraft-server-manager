import { useCallback, useState } from 'react';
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

const parts = (version: string): number[] => version.split('.').map(Number);

const isAtLeast = (version: string, minimum: string): boolean => {
  const [a, b] = [parts(version), parts(minimum)];
  for (let index = 0; index < 3; index++) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return true;
};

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
  const [version, setVersion] = useState('');
  const isRelease = /^\d+\.\d+(\.\d+)?$/.test(server.version);
  const worldIsNewer =
    worldVersion !== undefined && isRelease && !isAtLeast(server.version, worldVersion);
  const minimum = worldIsNewer ? worldVersion : isRelease ? server.version : undefined;
  const accept = useCallback(
    (candidate: string) => minimum === undefined || isAtLeast(candidate, minimum),
    [minimum],
  );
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
        kind={kind}
        value={version}
        accept={accept}
        preferred={worldIsNewer ? worldVersion : undefined}
        onChange={setVersion}
        hint={worldIsNewer ? t('upgrade.worldNeeds', { version: worldVersion }) : undefined}
      />
      {hasMods(server) && <p className={page.warn}>{t('upgrade.modsWarning')}</p>}
      <Button tone="primary" large disabled={!version || unchanged} onClick={() => void submit()}>
        {unchanged ? t('upgrade.same') : t('upgrade.submit', { version })}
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
