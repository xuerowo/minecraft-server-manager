import { Check, LocateFixed, Minus, Plus, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { tileUrl } from '@shared/ipc';
import type { Dimension, MapView, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useText } from '../../lib/i18n';
import { attempt, say } from '../../lib/store';
import { Button, classes, IconButton, Segments } from '../../ui/controls';
import { Face } from '../../ui/Face';
import {
  cameraFromCover,
  COVER_HEIGHT,
  COVER_WIDTH,
  between,
  coverFromCamera,
  dragged,
  gridLines,
  isOnScreen,
  levelFor,
  tilesAround,
  tileSpot,
  toScreen,
  toWorld,
  wheelFactor,
  zoomAt,
  type Camera,
  type Move,
  type Point,
  type Size,
} from './geometry';
import { useElementSize, useFrameState, usePlayers } from './hooks';
import css from './Stage.module.css';
import { PictureShelf } from './tiles';

const KEY_STEP = 90;
const PRELOAD_MARGIN = 256;
const GLIDE_MS = 70;
const RETURN_MS = 320;
const POLLING = { delay: 0, interval: 4_000 };

interface Scene {
  camera: Camera;
  size: Size;
  dimension: Dimension;
  pointer: { left: number; top: number } | null;
  pictures: number;
  gliding: boolean;
}

interface Glide {
  rest: number;
  left: number;
  top: number;
  frame: number;
  at: number;
}

const placeOf = (dimension: Dimension, level: number, x: number, z: number): string =>
  `${dimension}/${level}/${x}/${z}`;

const cachedTiles = (shelf: PictureShelf, dimension: Dimension, current: number) =>
  [...shelf.loaded()]
    .flatMap(([place, image]) => {
      const [name, level, x, z] = place.split('/');
      return name === dimension && z !== undefined
        ? [{ image, level: Number(level), x: Number(x), z: Number(z) }]
        : [];
    })
    .sort(
      (a, b) =>
        Math.abs(b.level - current) - Math.abs(a.level - current) || Number(a.level > b.level),
    );

export const Explorer = (props: {
  server: ServerSummary;
  view: MapView;
  cover: string;
  moves: Move[];
  holdRef: RefObject<Point | null>;
  onClose: () => void;
}) => {
  const { server, view, cover, moves, holdRef, onClose } = props;
  const t = useText();
  const keysId = useId();
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, change] = useFrameState<Scene>(() => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    const start = cameraFromCover(view.coverCenter, size);
    return {
      camera: moves.reduce((camera, move) => move(camera, size), start),
      size,
      dimension: 'overworld',
      pointer: null,
      pictures: 0,
      gliding: false,
    };
  });
  const { camera, size, dimension, pointer, pictures, gliding } = scene;
  const [shelf] = useState(
    () => new PictureShelf(() => change(now => ({ ...now, pictures: now.pictures + 1 }))),
  );
  const players = usePlayers(server.id, server.state, POLLING);
  const move = useCallback(
    (step: Move) => change(now => ({ ...now, camera: step(now.camera, now.size) })),
    [change],
  );
  useElementSize(surface, next => change(now => ({ ...now, size: next })));
  useEffect(() => surface.current?.focus(), []);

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
    const overview = cover !== '' && dimension === 'overworld';
    const backdrop = overview ? shelf.get(cover, cover) : null;
    context.clearRect(0, 0, size.width, size.height);
    if (!overview || backdrop) {
      context.fillStyle = '#0f1411';
      context.fillRect(0, 0, size.width, size.height);
      context.fillStyle = '#1f2a23';
      const { columns, rows } = gridLines(camera, size);
      for (const left of columns) context.fillRect(left, 0, 1, size.height);
      for (const top of rows) context.fillRect(0, top, size.width, 1);
    }
    if (backdrop) {
      const { x, z, scale } = view.coverCenter;
      const factor = camera.scale / scale;
      const center = toScreen(camera, size, x, z);
      const w = COVER_WIDTH * factor;
      const h = COVER_HEIGHT * factor;
      context.drawImage(backdrop, center.left - w / 2, center.top - h / 2, w, h);
    }
    if (!gliding)
      for (const { level, x, z } of tilesAround(camera, size, PRELOAD_MARGIN))
        shelf.get(
          placeOf(dimension, level, x, z),
          tileUrl(server.id, dimension, level, x, z, view.revision),
        );
    for (const { image, level, x, z } of cachedTiles(shelf, dimension, levelFor(camera))) {
      const spot = tileSpot(camera, size, level, x, z);
      if (isOnScreen(spot, size))
        context.drawImage(
          image,
          spot.left,
          spot.top,
          spot.right - spot.left,
          spot.bottom - spot.top,
        );
    }
  }, [camera, size, dimension, pictures, gliding, cover, server.id, shelf, view]);

  const glide = useRef<Glide>({ rest: 0, left: 0, top: 0, frame: 0, at: 0 });
  const zoomTo = useCallback(
    (factor: number, left: number, top: number) => {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (still) return move((from, area) => zoomAt(from, area, left, top, factor));
      const now = glide.current;
      Object.assign(now, { left, top, rest: now.rest + Math.log(factor) });
      const advance = (at: number): void => {
        const share = 1 - Math.exp(-(at - now.at) / GLIDE_MS);
        const step = Math.abs(now.rest) < 0.01 ? now.rest : now.rest * share;
        now.rest -= step;
        now.at = at;
        now.frame = now.rest === 0 ? 0 : requestAnimationFrame(advance);
        change(scene => ({
          ...scene,
          gliding: now.rest !== 0,
          camera: zoomAt(scene.camera, scene.size, now.left, now.top, Math.exp(step)),
        }));
      };
      if (now.frame !== 0) return;
      now.at = performance.now();
      now.frame = requestAnimationFrame(advance);
    },
    [change, move],
  );
  useEffect(() => {
    const now = glide.current;
    return () => {
      cancelAnimationFrame(now.frame);
      now.frame = 0;
    };
  }, []);

  const [leaving, setLeaving] = useState(false);
  const leave = useCallback(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || leaving || dimension !== 'overworld') return onClose();
    setLeaving(true);
    const now = glide.current;
    cancelAnimationFrame(now.frame);
    const from = camera;
    const startedAt = performance.now();
    const advance = (at: number): void => {
      const share = Math.min(1, Math.max(0, (at - startedAt) / RETURN_MS));
      if (share === 1) return onClose();
      now.frame = requestAnimationFrame(advance);
      change(scene => ({
        ...scene,
        gliding: true,
        camera: between(from, cameraFromCover(view.coverCenter, scene.size), 1 - (1 - share) ** 3),
      }));
    };
    now.frame = requestAnimationFrame(advance);
  }, [leaving, dimension, camera, change, onClose, view]);

  const position = useCallback((event: { clientX: number; clientY: number }) => {
    const box = surface.current?.getBoundingClientRect();
    return { left: event.clientX - (box?.left ?? 0), top: event.clientY - (box?.top ?? 0) };
  }, []);

  useEffect(() => {
    const follow = (event: globalThis.PointerEvent): void => {
      const from = holdRef.current;
      if (!from) return;
      const to = { x: event.clientX, y: event.clientY };
      holdRef.current = to;
      move(dragged(from, to));
    };
    const escape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) leave();
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('keydown', escape);
    };
  }, [holdRef, move, leave]);

  const press = (event: PointerEvent): void => {
    if (event.button === 0) holdRef.current = { x: event.clientX, y: event.clientY };
  };

  const zoom = (factor: number): void => zoomTo(factor, size.width / 2, size.height / 2);

  const steer = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    const shifts: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    };
    const shift = shifts[event.key];
    if (shift) move(dragged({ x: shift[0], y: shift[1] }, { x: 0, y: 0 }));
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

  const goHome = (): void =>
    change(now => ({
      ...now,
      dimension: 'overworld',
      camera: { ...now.camera, x: view.spawn.x, z: view.spawn.z },
    }));

  return (
    <>
      <div
        ref={surface}
        className={css.surface}
        data-asleep={server.state !== 'running'}
        data-leaving={leaving}
        tabIndex={0}
        role="application"
        aria-label={t('explore.label')}
        aria-describedby={keysId}
        onPointerDown={press}
        onPointerMove={event => {
          const at = position(event);
          change(now => ({ ...now, pointer: at }));
        }}
        onPointerLeave={() => change(now => ({ ...now, pointer: null }))}
        onWheel={event => {
          const { left, top } = position(event);
          if (event.deltaY !== 0) zoomTo(wheelFactor(event.deltaY), left, top);
        }}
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
            <span>
              <Face uuid={player.uuid} name={player.name} size={24} />
              {player.live ? player.name : t('explore.away', { name: player.name })}
            </span>
          </div>
        ))}
      </div>
      <div className={css.hud} onKeyDown={steer}>
        <Button tone="primary" icon={X} onClick={leave}>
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
              onChange={value => change(now => ({ ...now, dimension: value }))}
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
        {shelf.broken && (
          <p className={css.broken} role="status">
            {t('explore.broken')}
          </p>
        )}
        <p id={keysId} className={css.keys}>
          {t('explore.keys')}
        </p>
      </div>
    </>
  );
};
