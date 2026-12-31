import { Check, LocateFixed, Minus, Plus, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { tileUrl } from '@shared/ipc';
import type { Dimension, MapPlayer, MapView, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { attempt, say } from '../../lib/store';
import { Button, classes, IconButton, Segments } from '../../ui/controls';
import {
  cameraFromCover,
  COVER_HEIGHT,
  COVER_WIDTH,
  coverFromCamera,
  toScreen,
  toWorld,
  visibleTiles,
  zoomAt,
  type Camera,
  type Size,
} from './geometry';
import css from './Stage.module.css';

const POLL_MS = 4_000;
const TILE_MEMORY = 160;

type Picture = HTMLImageElement | 'missing';

const useTiles = (onChange: () => void) => {
  const cache = useRef(new Map<string, Picture>());
  return useCallback(
    (url: string): HTMLImageElement | null => {
      const known = cache.current.get(url);
      if (known) {
        cache.current.delete(url);
        cache.current.set(url, known);
        return known !== 'missing' && known.complete ? known : null;
      }
      const image = new Image();
      image.onload = onChange;
      image.onerror = () => cache.current.set(url, 'missing');
      image.src = url;
      cache.current.set(url, image);
      const [oldest] = cache.current.keys();
      if (cache.current.size > TILE_MEMORY && oldest) cache.current.delete(oldest);
      return null;
    },
    [onChange],
  );
};

const useSize = (target: React.RefObject<HTMLElement | null>): Size => {
  const [size, setSize] = useState<Size>({ width: window.innerWidth, height: window.innerHeight });
  useLayoutEffect(() => {
    const element = target.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);
  return size;
};

export const Explorer = (props: {
  server: ServerSummary;
  view: MapView;
  grab: { x: number; y: number } | null;
  onClose: () => void;
}) => {
  const { server, view, grab, onClose } = props;
  const t = useText();
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useSize(surface);
  const [camera, setCamera] = useState<Camera>(() =>
    cameraFromCover(view.coverCenter, { width: window.innerWidth, height: window.innerHeight }),
  );
  const [dimension, setDimension] = useState<Dimension>('overworld');
  const [pointer, setPointer] = useState<{ left: number; top: number } | null>(null);
  const [players, setPlayers] = useState<MapPlayer[]>([]);
  const [revision, setRevision] = useState(0);
  const drag = useRef(grab);
  const redraw = useCallback(() => setRevision(value => value + 1), []);
  const tileAt = useTiles(redraw);
  const cover = useMemo(() => {
    if (!server.cover.url || server.cover.origin !== 'map') return null;
    const image = new Image();
    image.src = server.cover.url;
    return image;
  }, [server.cover.url, server.cover.origin]);

  useEffect(() => {
    let active = true;
    const refresh = (): void => {
      call('map.players', { id: server.id }).then(
        list => active && setPlayers(list),
        () => undefined,
      );
    };
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [server.id, server.state]);

  useLayoutEffect(() => {
    const target = canvas.current;
    const context = target?.getContext('2d');
    if (!target || !context) return;
    const ratio = window.devicePixelRatio;
    const width = Math.round(size.width * ratio);
    const height = Math.round(size.height * ratio);
    if (target.width !== width || target.height !== height) {
      target.width = width;
      target.height = height;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.imageSmoothingEnabled = camera.scale < 1;
    context.fillStyle = '#0f1411';
    context.fillRect(0, 0, size.width, size.height);
    if (cover?.complete && dimension === 'overworld') {
      const { x, z, scale } = view.coverCenter;
      const factor = camera.scale / scale;
      const center = toScreen(camera, size, x, z);
      const w = COVER_WIDTH * factor;
      const h = COVER_HEIGHT * factor;
      context.drawImage(cover, center.left - w / 2, center.top - h / 2, w, h);
    }
    for (const tile of visibleTiles(camera, size)) {
      const image = tileAt(
        tileUrl(server.id, dimension, tile.level, tile.x, tile.z, view.revision),
      );
      if (image)
        context.drawImage(
          image,
          tile.left,
          tile.top,
          tile.right - tile.left,
          tile.bottom - tile.top,
        );
    }
  }, [camera, size, dimension, revision, cover, server.id, tileAt, view]);

  const position = useCallback((event: { clientX: number; clientY: number }) => {
    const box = surface.current?.getBoundingClientRect();
    return { left: event.clientX - (box?.left ?? 0), top: event.clientY - (box?.top ?? 0) };
  }, []);

  useEffect(() => {
    const move = (event: globalThis.PointerEvent): void => {
      const from = drag.current;
      if (!from) return;
      drag.current = { x: event.clientX, y: event.clientY };
      setCamera(current => ({
        ...current,
        x: current.x - (event.clientX - from.x) / current.scale,
        z: current.z - (event.clientY - from.y) / current.scale,
      }));
    };
    const release = (): void => {
      drag.current = null;
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('keydown', escape);
    };
  }, [onClose]);

  const press = (event: PointerEvent): void => {
    if (event.button === 0) drag.current = { x: event.clientX, y: event.clientY };
  };

  const zoom = (factor: number, at = { left: size.width / 2, top: size.height / 2 }): void =>
    setCamera(current => zoomAt(current, size, at.left, at.top, factor));

  const steer = (event: React.KeyboardEvent): void => {
    const step = 90 / camera.scale;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const shift = moves[event.key];
    if (shift)
      setCamera(current => ({ ...current, x: current.x + shift[0], z: current.z + shift[1] }));
    else if (event.key === '+' || event.key === '=') zoom(1.5);
    else if (event.key === '-') zoom(1 / 1.5);
  };

  const spot = toWorld(
    camera,
    size,
    pointer?.left ?? size.width / 2,
    pointer?.top ?? size.height / 2,
  );
  const shown = players.filter(player => player.dimension === dimension);
  const spawn = toScreen(camera, size, view.spawn.x, view.spawn.z);

  const saveCover = async (): Promise<void> => {
    if (
      await attempt(call('map.set-cover', { id: server.id, view: coverFromCamera(camera, size) }))
    ) {
      say(t('explore.coverSaved'));
      onClose();
    }
  };

  const goHome = (): void => {
    setDimension('overworld');
    setCamera(current => ({ ...current, x: view.spawn.x, z: view.spawn.z }));
  };

  return (
    <>
      <div
        ref={surface}
        className={css.surface}
        tabIndex={0}
        role="application"
        aria-label={t('explore.label')}
        onPointerDown={press}
        onPointerMove={event => setPointer(position(event))}
        onPointerLeave={() => setPointer(null)}
        onWheel={event => zoom(event.deltaY < 0 ? 1.25 : 0.8, position(event))}
        onKeyDown={steer}
      >
        <canvas ref={canvas} />
        {dimension === 'overworld' && (
          <div className={classes(css.marker, css.spawn)} style={spawn}>
            <span>{t('explore.spawn')}</span>
          </div>
        )}
        {shown.map(player => (
          <div
            key={player.name}
            className={classes(css.marker, !player.live && css.away)}
            style={toScreen(camera, size, player.x, player.z)}
          >
            <span>{player.name}</span>
          </div>
        ))}
      </div>
      <div className={css.hud}>
        <Button tone="primary" icon={X} onClick={onClose}>
          {t('explore.leave')}
        </Button>
        <div className={classes(css.readout, 'num')}>
          <span>
            <b>X</b>
            {Math.floor(spot.x)}
          </span>
          <span>
            <b>Z</b>
            {Math.floor(spot.z)}
          </span>
        </div>
        {view.dimensions.length > 1 && (
          <div className={css.group}>
            <Segments
              label={t('explore.dimension')}
              value={dimension}
              onChange={setDimension}
              options={view.dimensions.map(value => ({ value, label: t(`dimension.${value}`) }))}
            />
          </div>
        )}
        <div className={css.group}>
          <IconButton icon={Minus} label={t('explore.zoomOut')} onClick={() => zoom(1 / 1.6)} />
          <IconButton icon={Plus} label={t('explore.zoomIn')} onClick={() => zoom(1.6)} />
          <IconButton icon={LocateFixed} label={t('explore.toSpawn')} onClick={goHome} />
        </div>
        {dimension === 'overworld' && (
          <Button
            tone="glass"
            icon={Check}
            className={css.push ?? ''}
            onClick={() => void saveCover()}
          >
            {t('explore.useAsCover')}
          </Button>
        )}
      </div>
    </>
  );
};
