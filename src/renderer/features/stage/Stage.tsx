import { Eye, Map as MapIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AppError } from '@shared/errors';
import type { MapView, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { attempt, showError } from '../../lib/store';
import { Button, classes, IconButton } from '../../ui/controls';
import { Backdrop, type Tone } from './Backdrop';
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

const POLLING = { delay: 600, interval: 30_000 };
const DRAG_START = 4;
const SAFE = { left: 340, right: 80, top: 130, bottom: 330 };

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), Math.max(low, high));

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
    const visit = `${player.name} ${since}`;
    if (since <= openedAt || landed.includes(visit)) return null;
    const shown = {
      left: clamp(spot.left, SAFE.left, size.width - SAFE.right),
      top: clamp(spot.top, SAFE.top, size.height - SAFE.bottom),
    };
    const inside = shown.left === spot.left && shown.top === spot.top;
    return (
      <div
        key={visit}
        className={classes(css.marker, css.dropping, !inside && css.offscreen)}
        style={shown}
        onAnimationEnd={() => setLanded(list => [...list, visit])}
      >
        <span>{player.name}</span>
      </div>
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
    const close = (): void => {
      setMoves(null);
      onExplore(false);
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) close();
    else document.startViewTransition(() => flushSync(close));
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

  return (
    <div className={classes(css.stage, exploring && css.exploring)}>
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

export const Stage = ({ solid, ...rest }: StageProps & { solid: boolean }) => {
  const { server } = rest;
  const tone: Tone = server?.cover.veiled
    ? 'veiled'
    : server?.state === 'running'
      ? 'awake'
      : 'asleep';
  return (
    <>
      <div className={css.ground}>
        <Backdrop url={server?.cover.url ?? ''} tone={tone} />
      </div>
      {solid ? <div className={css.solid} /> : <Scenery key={server?.id} {...rest} />}
    </>
  );
};
