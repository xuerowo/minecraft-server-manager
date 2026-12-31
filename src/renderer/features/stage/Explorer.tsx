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
import {
  cameraFromCover,
  COVER_HEIGHT,
  COVER_WIDTH,
  coverFromCamera,
  dragged,
  toScreen,
  toWorld,
  visibleTiles,
  wheeled,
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
const POLLING = { delay: 0, interval: 4_000 };

interface Scene {
  camera: Camera;
  size: Size;
  dimension: Dimension;
  pointer: { left: number; top: number } | null;
  pictures: number;
}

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
    };
  });
  const { camera, size, dimension, pointer, pictures } = scene;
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
    context.fillStyle = '#0f1411';
    context.fillRect(0, 0, size.width, size.height);
    const backdrop = cover && dimension === 'overworld' ? shelf.get(cover, cover) : null;
    if (backdrop) {
      const { x, z, scale } = view.coverCenter;
      const factor = camera.scale / scale;
      const center = toScreen(camera, size, x, z);
      const w = COVER_WIDTH * factor;
      const h = COVER_HEIGHT * factor;
      context.drawImage(backdrop, center.left - w / 2, center.top - h / 2, w, h);
    }
    for (const tile of visibleTiles(camera, size)) {
      const image = shelf.get(
        `${dimension}/${tile.level}/${tile.x}/${tile.z}`,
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
  }, [camera, size, dimension, pictures, cover, server.id, shelf, view]);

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
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('keydown', escape);
    };
  }, [holdRef, move, onClose]);

  const press = (event: PointerEvent): void => {
    if (event.button === 0) holdRef.current = { x: event.clientX, y: event.clientY };
  };

  const zoom = (factor: number): void =>
    move((from, { width, height }) =>
      zoomAt(from, { width, height }, width / 2, height / 2, factor),
    );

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
          move(wheeled(event.deltaY, left, top));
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
            <span>{player.name}</span>
          </div>
        ))}
      </div>
      <div className={css.hud} onKeyDown={steer}>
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
        <p id={keysId} className={css.keys}>
          {t('explore.keys')}
        </p>
      </div>
    </>
  );
};
