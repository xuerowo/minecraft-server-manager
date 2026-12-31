import { Ban, Ellipsis, LogOut, ShieldAlert, Undo2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import type { PlayerRecord, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useFormat } from '../../lib/format';
import { useBusy, useCall, useStamp } from '../../lib/hooks';
import { useText } from '../../lib/i18n';
import { attempt, say } from '../../lib/store';
import page from '../../styles/page.module.css';
import {
  Button,
  classes,
  Field,
  IconButton,
  Input,
  Menu,
  Segments,
  Switch,
  type MenuEntry,
} from '../../ui/controls';
import { Dialog } from '../../ui/Dialog';
import { Empty, Failed, Loading } from '../../ui/states';
import css from './Players.module.css';

const tint = (name: string): string => {
  const hash = [...name].reduce((sum, letter) => (sum * 137 + letter.charCodeAt(0) * 53) % 360, 7);
  return `oklch(0.8 0.085 ${hash})`;
};

type ReasonAction = 'ban' | 'banIp' | 'kick';

const ReasonDialog = (props: {
  action: ReasonAction;
  name: string;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) => {
  const t = useText();
  const [reason, setReason] = useState('');
  const label = t(`players.${props.action}`);
  return (
    <Dialog
      title={t(`players.${props.action}Title`, { name: props.name })}
      lead={t(`players.${props.action}Lead`)}
      onClose={props.onClose}
      actions={
        <>
          <Button tone="quiet" onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            tone={props.action === 'kick' ? 'primary' : 'danger'}
            onClick={() => props.onSubmit(reason)}
          >
            {label}
          </Button>
        </>
      }
    >
      <Field label={t('players.reason')}>
        {id => (
          <Input
            id={id}
            value={reason}
            maxLength={200}
            onChange={event => setReason(event.target.value)}
          />
        )}
      </Field>
    </Dialog>
  );
};

export const Players = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const format = useFormat();
  const { id, state } = server;
  const online = server.players.map(player => player.name).join();
  const { data, error, reload } = useCall('players.list', { id }, `${online}${useStamp(id)}`);
  const [name, setName] = useState('');
  const [ip, setIp] = useState('');
  const [filter, setFilter] = useState<'all' | 'banned'>('all');
  const [asking, setAsking] = useState<{ action: ReasonAction; name: string } | null>(null);
  const [busy, run] = useBusy();
  const settled = state === 'running' || state === 'stopped';

  const apply = (work: Promise<unknown>): Promise<void> =>
    run(async () => {
      await attempt(work);
      await reload();
    });

  const submitReason = (action: ReasonAction, target: string, reason: string): Promise<void> => {
    if (action === 'ban') return apply(call('players.ban', { id, name: target, reason }));
    if (action === 'kick') return apply(call('players.kick', { id, name: target, reason }));
    return apply(call('players.ban-ip', { id, ip: target, reason }).then(() => setIp('')));
  };

  const add = (): Promise<void> =>
    run(async () => {
      const wanted = name.trim();
      if (
        !wanted ||
        !(await attempt(call('players.whitelist', { id, name: wanted, listed: true })))
      )
        return;
      say(t('players.added', { name: wanted }));
      setName('');
      await reload();
    });

  const everyone = (): Promise<void> =>
    run(async () => {
      await attempt(
        call('players.whitelist-everyone', { id }).then(count =>
          say(t('players.everyoneAdded', { count })),
        ),
      );
      await reload();
    });

  const menu = (player: PlayerRecord): MenuEntry[] => [
    ...(player.online
      ? [
          {
            label: t('players.kick'),
            icon: LogOut,
            onSelect: () => setAsking({ action: 'kick', name: player.name }),
          },
        ]
      : []),
    player.ban
      ? {
          label: t('players.unban'),
          icon: Undo2,
          disabled: !settled,
          onSelect: () => void apply(call('players.ban', { id, name: player.name, reason: null })),
        }
      : {
          label: t('players.ban'),
          icon: Ban,
          danger: true,
          disabled: !settled,
          onSelect: () => setAsking({ action: 'ban', name: player.name }),
        },
  ];

  const banned = data?.players.filter(player => player.ban) ?? [];
  const shown =
    filter === 'banned'
      ? banned
      : [...(data?.players ?? [])].sort((a, b) => Number(b.online) - Number(a.online));

  return (
    <main className={page.page}>
      {data && !data.whitelistEnabled && (
        <div className={page.callout}>
          <ShieldAlert size={19} />
          <p>{t('players.whitelistOff')}</p>
          <Button disabled={!settled || busy} onClick={() => void everyone()}>
            {t('players.whitelistKnown')}
          </Button>
        </div>
      )}
      <section className={page.section}>
        <div className={page.head}>
          <h2>{t('tab.players')}</h2>
          {data && (
            <label className={css.toggle}>
              {t('players.whitelistOnly')}
              <Switch
                label={t('players.whitelistOnly')}
                checked={data.whitelistEnabled}
                disabled={!settled || busy}
                onChange={enabled => void apply(call('players.whitelist-enabled', { id, enabled }))}
              />
            </label>
          )}
          <Segments
            label={t('players.filter')}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: t('players.all') },
              {
                value: 'banned',
                label: t('players.banned', { count: banned.length + (data?.ipBans.length ?? 0) }),
              },
            ]}
          />
        </div>
        <form
          className={page.head}
          onSubmit={event => {
            event.preventDefault();
            if (filter === 'banned') setAsking({ action: 'banIp', name: ip.trim() });
            else void add();
          }}
        >
          {filter === 'banned' ? (
            <>
              <Input
                className={css.search ?? ''}
                value={ip}
                placeholder={t('players.ipPlaceholder')}
                aria-label={t('players.ipPlaceholder')}
                onChange={event => setIp(event.target.value)}
              />
              <Button type="submit" icon={Ban} busy={busy} disabled={!ip.trim() || !settled}>
                {t('players.banIp')}
              </Button>
            </>
          ) : (
            <>
              <Input
                className={css.search ?? ''}
                value={name}
                placeholder={t('players.namePlaceholder')}
                aria-label={t('players.namePlaceholder')}
                onChange={event => setName(event.target.value)}
              />
              <Button type="submit" icon={UserPlus} busy={busy} disabled={!name.trim() || !settled}>
                {t('players.add')}
              </Button>
            </>
          )}
        </form>
        {error && !data ? (
          <Failed error={error} onRetry={() => void reload()} />
        ) : !data ? (
          <Loading />
        ) : shown.length === 0 && (filter === 'all' || data.ipBans.length === 0) ? (
          <Empty>{t(filter === 'all' ? 'players.none' : 'players.noneBanned')}</Empty>
        ) : (
          <ul className={page.rows}>
            {shown.map(player => (
              <li key={`${player.uuid}${player.name}`} className={classes(page.row, css.row)}>
                <span
                  className={css.face}
                  style={{ ['--tint' as string]: tint(player.name) }}
                  aria-hidden
                >
                  {player.name.slice(0, 1).toUpperCase()}
                </span>
                <div className={page.main}>
                  <b className="selectable">{player.name}</b>
                  <span className={page.meta}>
                    {player.ban ? (
                      <span className={page.bad}>
                        {player.ban.reason
                          ? t('players.bannedFor', { reason: player.ban.reason })
                          : t('players.isBanned')}
                        {player.ban.expires &&
                          ` ${t('players.until', { time: format.full(player.ban.expires) })}`}
                      </span>
                    ) : player.online ? (
                      <span className={page.good}>{t('players.online')}</span>
                    ) : (
                      <span>
                        {player.lastSeen
                          ? t('players.lastSeen', { time: format.moment(player.lastSeen) })
                          : t('players.neverSeen')}
                      </span>
                    )}
                  </span>
                </div>
                <label className={css.toggle}>
                  {t('players.whitelist')}
                  <Switch
                    checked={player.whitelisted}
                    disabled={!settled || busy}
                    label={t('players.whitelistFor', { name: player.name })}
                    onChange={listed =>
                      void apply(call('players.whitelist', { id, name: player.name, listed }))
                    }
                  />
                </label>
                <label className={css.toggle}>
                  {t('players.op')}
                  <Switch
                    checked={player.op !== undefined}
                    disabled={!settled || busy}
                    label={t('players.opFor', { name: player.name })}
                    onChange={op => void apply(call('players.op', { id, name: player.name, op }))}
                  />
                </label>
                <Menu
                  entries={menu(player)}
                  trigger={<IconButton icon={Ellipsis} label={t('common.more')} />}
                />
              </li>
            ))}
            {filter === 'banned' &&
              data.ipBans.map(ban => (
                <li key={ban.ip} className={classes(page.row, css.ip)}>
                  <div className={page.main}>
                    <b className="num selectable">{ban.ip}</b>
                    <span className={page.meta}>{ban.reason || t('players.isBanned')}</span>
                  </div>
                  <Button
                    disabled={!settled || busy}
                    onClick={() => void apply(call('players.pardon-ip', { id, ip: ban.ip }))}
                  >
                    {t('players.unban')}
                  </Button>
                </li>
              ))}
          </ul>
        )}
      </section>
      {asking && (
        <ReasonDialog
          {...asking}
          onClose={() => setAsking(null)}
          onSubmit={reason => {
            setAsking(null);
            void submitReason(asking.action, asking.name, reason);
          }}
        />
      )}
    </main>
  );
};
