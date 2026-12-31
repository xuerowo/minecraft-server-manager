import { Eye, Map as MapIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { AppError } from '@shared/errors';
import type { MapView, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { attempt, showError } from '../../lib/store';
import { Button, classes, IconButton } from '../../ui/controls';
import { Explorer } from './Explorer';
import {
  cameraFromCover,
  dragged,
  toScreen,
  wheeled,
  type Move,
  type Point,
  type Size,
} from './geometry';
import { useMapView, usePlayers } from './hooks';
import css from './Stage.module.css';

const POLLING = { delay: 1_500, interval: 30_000 };
const DRAG_START = 4;

const useWindowSize = (): Size => {
  const [size, setSize] = useState<Size>({ width: window.innerWidth, height: window.innerHeight });
  useLayoutEffect(() => {
    const update = (): void => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return size;
};

const OnlineMarkers = ({ server, view }: { server: ServerSummary; view: MapView | null }) => {
  const size = useWindowSize();
  const [openedAt] = useState(() => Date.now());
  const [landed, setLanded] = useState<string[]>([]);
  const online = new Map(server.players.map(player => [player.name, player.since]));
  const located = usePlayers(server.id, [...online.keys()].join(), POLLING);
  if (!view) return null;

  const camera = cameraFromCover(view.coverCenter, size);
  return located.map(player => {
    const since = online.get(player.name);
    if (since === undefined || !player.live || player.dimension !== 'overworld') return null;
    const spot = toScreen(camera, size, player.x, player.z);
    const inside =
      spot.left > 300 &&
      spot.left < size.width - 40 &&
      spot.top > 90 &&
      spot.top < size.height - 360;
    const visit = `${player.name} ${since}`;
    const dropping = since > openedAt && !landed.includes(visit);
    return (
      inside && (
        <div key={player.name} className={css.marker} style={spot}>
          <span
            className={classes(dropping && css.dropping)}
            onAnimationEnd={() => setLanded(list => [...list, visit])}
          >
            {player.name}
          </span>
        </div>
      )
    );
  });
};

interface StageProps {
  server: ServerSummary | undefined;
  exploring: boolean;
  onExplore: (exploring: boolean) => void;
}

const Scenery = ({ server, exploring, onExplore }: StageProps) => {
  const t = useText();
  const cover = server?.cover;
  const open = server !== undefined && server.hasWorld && !cover?.veiled;
  const [moves, setMoves] = useState<Move[] | null>(null);
  const hold = useRef<Point | null>(null);
  const entrance = useRef<HTMLButtonElement>(null);
  const explored = useRef(false);
  const { known, fresh, reload } = useMapView(
    open ? server.id : undefined,
    cover?.url ?? '',
    error => {
      if (exploring || moves) showError(error);
      setMoves(null);
    },
  );
  const view = known?.view ?? null;
  const explorable = open && !(fresh && !view);

  const enter = (move?: Move): void => {
    if (!moves && !fresh) reload();
    setMoves(list => [...(list ?? []), ...(move ? [move] : [])]);
  };
  const leave = (): void => {
    setMoves(null);
    onExplore(false);
  };

  if (moves && !open) setMoves(null);

  const settle = useEffectEvent(() => {
    if (exploring && !view) {
      if (!server?.hasWorld) showError(new AppError('map-no-terrain'));
      onExplore(false);
    } else if (moves && fresh && view && !exploring) onExplore(true);
  });
  useEffect(() => settle(), [exploring, view, fresh, moves]);

  useEffect(() => {
    if (!exploring && explored.current) entrance.current?.focus();
    explored.current = exploring;
  }, [exploring]);

  useEffect(() => {
    const release = (): void => {
      hold.current = null;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, []);

  const asleep = server?.state !== 'running';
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
          aria-busy={moves !== null}
          onPointerDown={event => {
            if (event.button === 0) hold.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerMove={event => {
            const from = hold.current;
            const to = { x: event.clientX, y: event.clientY };
            if (!from || (!moves && Math.hypot(to.x - from.x, to.y - from.y) < DRAG_START)) return;
            hold.current = to;
            enter(dragged(from, to));
          }}
          onWheel={event => enter(wheeled(event.deltaY, event.clientX, event.clientY))}
        />
      )}
      {exploring && server && known && view && (
        <Explorer
          server={server}
          view={view}
          cover={cover?.origin === 'map' ? known.cover : ''}
          moves={moves ?? []}
          holdRef={hold}
          onClose={leave}
        />
      )}
      <div className={css.shade} />
      {!exploring && server && !cover?.veiled && (
        <OnlineMarkers server={server} view={fresh ? view : null} />
      )}
      {!exploring && explorable && (
        <IconButton
          ref={entrance}
          icon={MapIcon}
          label={t('explore.enter')}
          className={css.entrance}
          aria-busy={moves !== null}
          onClick={() => enter()}
        />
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

export const Stage = ({ solid, ...rest }: StageProps & { solid: boolean }) =>
  solid ? <div className={css.solid} /> : <Scenery key={rest.server?.id} {...rest} />;
