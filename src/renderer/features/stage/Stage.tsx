import { Eye } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import type { MapPlayer, MapView, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { attempt, showError } from '../../lib/store';
import { Button, classes } from '../../ui/controls';
import { Explorer } from './Explorer';
import { cameraFromCover, toScreen, type Size } from './geometry';
import css from './Stage.module.css';

const REFRESH_MS = 30_000;
const SETTLE_MS = 1_500;

const useWindowSize = (): Size => {
  const [size, setSize] = useState<Size>({ width: window.innerWidth, height: window.innerHeight });
  useLayoutEffect(() => {
    const update = (): void => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return size;
};

const OnlineMarkers = ({ server, view }: { server: ServerSummary; view: MapView }) => {
  const size = useWindowSize();
  const [players, setPlayers] = useState<MapPlayer[]>([]);
  const names = server.players.map(player => player.name).join();

  useEffect(() => {
    let active = true;
    const refresh = (): void => {
      call('map.players', { id: server.id }).then(
        list =>
          active &&
          setPlayers(list.filter(player => player.live && player.dimension === 'overworld')),
        () => undefined,
      );
    };
    const first = setTimeout(refresh, SETTLE_MS);
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [server.id, names]);

  const camera = cameraFromCover(view.coverCenter, size);
  return players.map(player => {
    const spot = toScreen(camera, size, player.x, player.z);
    const inside =
      spot.left > 300 &&
      spot.left < size.width - 40 &&
      spot.top > 90 &&
      spot.top < size.height - 360;
    return (
      inside && (
        <div key={player.name} className={css.marker} style={spot}>
          <span className={css.dropping}>{player.name}</span>
        </div>
      )
    );
  });
};

export const Stage = (props: {
  server: ServerSummary | undefined;
  solid: boolean;
  exploring: boolean;
  onExplore: (exploring: boolean) => void;
}) => {
  const { server, solid, exploring, onExplore } = props;
  const t = useText();
  const [loaded, setLoaded] = useState<{ key: string; view: MapView } | null>(null);
  const [grab, setGrab] = useState<{ x: number; y: number } | null>(null);
  const id = server?.id;
  const cover = server?.cover;
  const explorable = server !== undefined && server.hasWorld && !cover?.veiled && !solid;

  const key = id && explorable ? `${id} ${cover?.url ?? ''}` : '';
  const view = loaded?.key === key ? loaded.view : null;

  useEffect(() => {
    if (!id || !key) return;
    let active = true;
    call('map.view', { id }).then(
      value => active && setLoaded({ key, view: value }),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [id, key]);

  if (solid) return <div className={css.solid} />;

  const asleep = server?.state === 'stopped';
  const enter = (at: { x: number; y: number } | null): void => {
    if (!explorable) return;
    if (!view) {
      if (id) call('map.view', { id }).then(value => setLoaded({ key, view: value }), showError);
      return;
    }
    setGrab(at);
    onExplore(true);
  };

  return (
    <div className={classes(css.stage, exploring && css.exploring)}>
      {cover?.url ? (
        <img
          key={cover.url}
          src={cover.url}
          alt=""
          draggable={false}
          className={classes(css.image, cover.veiled ? css.veiled : asleep && css.asleep)}
        />
      ) : (
        <div className={classes(css.fallback, asleep && css.asleep)} />
      )}
      {!exploring && explorable && (
        <div
          className={css.surface}
          title={t('explore.hint')}
          onPointerMove={event => {
            const dragged = event.buttons === 1 && Math.hypot(event.movementX, event.movementY) > 0;
            if (dragged) enter({ x: event.clientX, y: event.clientY });
          }}
          onWheel={() => enter(null)}
        />
      )}
      {exploring && server && view && (
        <Explorer server={server} view={view} grab={grab} onClose={() => onExplore(false)} />
      )}
      <div className={css.shade} />
      {!exploring && server && view && !cover?.veiled && server.players.length > 0 && (
        <OnlineMarkers server={server} view={view} />
      )}
      {server && cover?.veiled && (
        <div className={css.reveal}>
          <p>{t('explore.veiled')}</p>
          <Button
            tone="glass"
            icon={Eye}
            onClick={() => void attempt(call('map.unveil', { id: server.id }))}
          >
            {t('explore.unveil')}
          </Button>
        </div>
      )}
    </div>
  );
};
