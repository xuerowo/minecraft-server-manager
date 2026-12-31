import { CircleCheck, Copy, ExternalLink, Globe, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { NetworkAddress, NetworkStatus, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useFormat } from '../../lib/format';
import { useBusy, useCall, useStamp } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, closeDialog, selectTab, showError } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, Input, Switch } from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import { Failed, Loading } from '../../ui/states';
import { copyText } from '../overview/Overview';
import css from './Connect.module.css';

const FINE = new Set(['reachable', 'open']);
const TUNNEL_HELPS = new Set([
  'port-closed',
  'cgnat',
  'double-nat',
  'unknown',
  'no-router',
  'refused',
]);

const Finding = ({ code, children }: { code: string; children: React.ReactNode }) => {
  const fine = FINE.has(code);
  const Icon = fine ? CircleCheck : TriangleAlert;
  return (
    <div className={classes(css.result, fine && css.fine)} role="status">
      <Icon size={18} />
      {children}
    </div>
  );
};

const AddressRow = ({
  address,
}: {
  address: Pick<NetworkAddress, 'kind' | 'label' | 'host' | 'port'>;
}) => {
  const t = useText();
  const text = `${address.host}:${address.port}`;
  return (
    <li>
      <b className={classes(css.host, 'num', 'selectable')}>{text}</b>
      <p>{t(`network.address.${address.kind}`, { name: address.label })}</p>
      <Button icon={Copy} onClick={() => void copyText(text, t('overview.copied'))}>
        {t('common.copy')}
      </Button>
    </li>
  );
};

const Tunnel = ({
  server,
  status,
  onChange,
}: {
  server: ServerSummary;
  status: NetworkStatus;
  onChange: () => void;
}) => {
  const t = useText();
  const [text, setText] = useState(status.tunnel.address ?? '');
  const [result, setResult] = useState<{ address: string; works: boolean } | null>(null);
  const [busy, run] = useBusy();
  const { installed, running } = status.tunnel;
  const presence = running ? 'running' : installed ? 'stopped' : 'missing';
  const params = { port: server.port };

  const save = (): Promise<void> =>
    run(async () => {
      try {
        const { reachable } = await call('network.set-tunnel', { id: server.id, address: text });
        setResult({ address: text.trim(), works: reachable });
        onChange();
      } catch (error) {
        showError(error);
      }
    });

  return (
    <div className={classes(css.block, css.panel)}>
      <h3>{t('network.tunnel.title')}</h3>
      <p>{t('network.tunnel.what')}</p>
      <p className={page.dim}>{t(`network.tunnel.status.${presence}`)}</p>
      <ol className={css.steps}>
        <li>
          <b>{t('network.tunnel.steps.install.title')}</b>
          <p>{t('network.tunnel.steps.install.body')}</p>
          <Button
            icon={ExternalLink}
            onClick={() => void attempt(call('app.open', { target: 'playit-download' }))}
          >
            {t('network.tunnel.steps.install.action')}
          </Button>
        </li>
        <li>
          <b>{t('network.tunnel.steps.login.title')}</b>
          <p>{t('network.tunnel.steps.login.body')}</p>
        </li>
        <li>
          <b>{t('network.tunnel.steps.create.title')}</b>
          <p>{t('network.tunnel.steps.create.body', params)}</p>
          <Button
            icon={ExternalLink}
            onClick={() => void attempt(call('app.open', { target: 'playit-tunnels' }))}
          >
            {t('network.tunnel.steps.create.action')}
          </Button>
        </li>
        <li>
          <b>{t('network.tunnel.steps.paste.title')}</b>
          <p>{t('network.tunnel.steps.paste.body')}</p>
          <div className={css.paste}>
            <Input
              value={text}
              aria-label={t('network.tunnel.steps.paste.title')}
              placeholder={t('network.tunnel.steps.paste.placeholder')}
              onChange={event => setText(event.target.value)}
            />
            <Button
              busy={busy}
              disabled={!text.trim() && !status.tunnel.address}
              onClick={() => void save()}
            >
              {t('connect.saveAddress')}
            </Button>
          </div>
        </li>
      </ol>
      {result && result.address !== '' && result.address === text.trim() && (
        <Finding code={result.works ? 'open' : 'fails'}>
          <p>{t(result.works ? 'network.tunnel.works' : 'network.tunnel.fails', params)}</p>
        </Finding>
      )}
      <p className={page.dim}>{t('network.tunnel.keepRunning')}</p>
    </div>
  );
};

export const ConnectDialog = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  const { id } = server;
  const { data: status, error, reload, replace } = useCall('network.status', { id }, useStamp(id));
  const [consent, setConsent] = useState<'check' | 'openPort' | null>(null);
  const [wantsTunnel, setWantsTunnel] = useState(false);
  const [checking, check] = useBusy();
  const [switching, change] = useBusy();
  const params = { port: server.port };

  const runCheck = (): Promise<void> =>
    check(async () => {
      try {
        replace(await call('network.check', { id }));
      } catch (failure) {
        showError(failure);
      }
    });

  const setPort = (open: boolean): Promise<void> =>
    change(async () => {
      try {
        replace(await call('network.set-port', { id, open }));
      } catch (failure) {
        showError(failure);
      }
    });

  if (consent) {
    return (
      <Dialog
        title={t(`network.consent.${consent}.title`)}
        lead={t(`network.consent.${consent}.body`)}
        onClose={() => setConsent(null)}
        actions={
          <>
            <Button tone="quiet" onClick={() => setConsent(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              tone="primary"
              onClick={() => {
                setConsent(null);
                void (consent === 'check' ? runCheck() : setPort(true));
              }}
            >
              {t(`network.consent.${consent}.accept`)}
            </Button>
          </>
        }
      />
    );
  }

  const running = server.state === 'running';
  const verdict = status?.reachability?.verdict;
  const needsHelp =
    status !== undefined && (TUNNEL_HELPS.has(verdict ?? '') || TUNNEL_HELPS.has(status.mapping));
  const showTunnel = wantsTunnel || needsHelp || status?.tunnel.address !== undefined;

  return (
    <Dialog wide title={t('connect.title')} lead={t('connect.lead')} onClose={closeDialog}>
      {error && !status ? (
        <Failed error={error} onRetry={() => void reload()} />
      ) : !status ? (
        <div className={css.waiting}>
          <Loading />
        </div>
      ) : (
        <>
          <ul className={css.addresses}>
            {status.tunnel.address && (
              <li>
                <b className={classes(css.host, 'selectable')}>{status.tunnel.address}</b>
                <p>
                  {t(
                    status.tunnel.reachable === false
                      ? 'network.address.failed'
                      : 'network.address.public',
                  )}
                </p>
                <Button
                  icon={Copy}
                  onClick={() => void copyText(status.tunnel.address ?? '', t('overview.copied'))}
                >
                  {t('common.copy')}
                </Button>
              </li>
            )}
            {status.addresses.map(address => (
              <AddressRow key={`${address.kind}${address.host}`} address={address} />
            ))}
          </ul>
          {status.firewallBlocked && (
            <div className={page.callout} style={{ marginBottom: 0 }}>
              <TriangleAlert size={18} />
              <p>
                <b>{t('network.blocked.title')}</b>
                <br />
                {t('network.blocked.body')}
              </p>
              <Button onClick={() => void attempt(call('app.open', { target: 'firewall' }))}>
                {t('network.blocked.action')}
              </Button>
            </div>
          )}
          {!status.whitelistEnabled && (
            <div className={page.callout} style={{ marginBottom: 0 }}>
              <TriangleAlert size={18} />
              <p>{t('network.reminder.whitelist')}</p>
              <Button
                onClick={() => {
                  closeDialog();
                  selectTab('players');
                }}
              >
                {t('connect.openPlayers')}
              </Button>
            </div>
          )}
          {!status.onlineMode && (
            <div className={page.callout} style={{ marginBottom: 0 }}>
              <TriangleAlert size={18} />
              <p>{t('network.reminder.offlineMode')}</p>
            </div>
          )}
          <div className={css.block}>
            <div className={css.line}>
              <h3>{t('connect.autoPort')}</h3>
              <Switch
                label={t('connect.autoPort')}
                checked={status.autoOpen}
                disabled={switching}
                onChange={open => (open ? setConsent('openPort') : void setPort(false))}
              />
            </div>
            {running && (status.autoOpen || status.mapping !== 'off') ? (
              <Finding code={status.mapping}>
                <b>{t(`network.mapping.${status.mapping}.title`)}</b>
                <p>{t(`network.mapping.${status.mapping}.what`, params)}</p>
                <p>{t(`network.mapping.${status.mapping}.next`, params)}</p>
              </Finding>
            ) : (
              <p className={page.dim}>
                {t(status.autoOpen ? 'connect.autoPortOn' : 'connect.autoPortOff')}
              </p>
            )}
            {status.leftoverPort !== undefined && (
              <Finding code="leftover">
                <p>{t('connect.leftoverPort', { port: status.leftoverPort })}</p>
              </Finding>
            )}
          </div>
          <div className={css.block}>
            <div className={css.line}>
              <h3>{t('connect.checkTitle')}</h3>
              <Button
                icon={Globe}
                busy={checking}
                disabled={!running}
                onClick={() => (status.allowCheck ? void runCheck() : setConsent('check'))}
              >
                {t(checking ? 'connect.checking' : 'connect.check')}
              </Button>
            </div>
            {!running && <p className={page.dim}>{t('connect.startFirst')}</p>}
            {status.reachability && !checking && (
              <Finding code={status.reachability.verdict}>
                <b>{t(`network.verdict.${status.reachability.verdict}.title`)}</b>
                <p>{t(`network.verdict.${status.reachability.verdict}.what`, params)}</p>
                <p>{t(`network.verdict.${status.reachability.verdict}.next`, params)}</p>
                <p className={page.dim}>
                  {t('connect.checkedAt', { time: format.moment(status.reachability.checkedAt) })}
                </p>
              </Finding>
            )}
          </div>
          {showTunnel ? (
            <Tunnel server={server} status={status} onChange={() => void reload()} />
          ) : (
            <Button tone="quiet" onClick={() => setWantsTunnel(true)}>
              {t('connect.useTunnel')}
            </Button>
          )}
        </>
      )}
    </Dialog>
  );
};
