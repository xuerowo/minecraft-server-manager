import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { AppError, toErrorInfo } from '@shared/errors';
import type { MapPlayer, MapView } from '@shared/types';
import { call } from '../../lib/api';
import type { Size } from './geometry';

const RETRY_MS = 4_000;

export const useFrameState = <Value>(
  initial: () => Value,
): [Value, (change: (value: Value) => Value) => void] => {
  const [value, setValue] = useState(initial);
  const latest = useRef(value);
  const frame = useRef(0);
  const change = useCallback((next: (value: Value) => Value) => {
    latest.current = next(latest.current);
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      flushSync(() => setValue(latest.current));
    });
  }, []);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );
  return [value, change];
};

export const useElementSize = (
  target: RefObject<HTMLElement | null>,
  onResize: (size: Size) => void,
): void => {
  const report = useEffectEvent(onResize);
  useLayoutEffect(() => {
    const element = target.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      report({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);
};

export const usePlayers = (
  id: string,
  stamp: string,
  { delay, interval }: { delay: number; interval: number },
): MapPlayer[] => {
  const [players, setPlayers] = useState<MapPlayer[]>([]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const show = (list: MapPlayer[], next: number): void => {
      if (!active) return;
      setPlayers(list);
      timer = setTimeout(refresh, next);
    };
    const refresh = (): void => {
      call('map.players', { id }).then(
        list => show(list, interval),
        () => show([], Math.min(interval, RETRY_MS)),
      );
    };
    timer = setTimeout(refresh, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id, stamp, delay, interval]);
  return players;
};

export interface KnownMap {
  cover: string;
  view: MapView | null;
}

export const useMapView = (
  id: string | undefined,
  cover: string,
  onFail: (error: unknown) => void,
): { known: KnownMap | null; fresh: boolean; reload: () => void } => {
  const [known, setKnown] = useState<KnownMap | null>(null);
  const [round, setRound] = useState(0);
  const fail = useEffectEvent(onFail);
  useEffect(() => {
    if (id === undefined) return;
    let active = true;
    call('map.view', { id }).then(
      view => {
        if (!active) return;
        const mapped = view.dimensions.length > 0;
        setKnown({ cover, view: mapped ? view : null });
        if (!mapped) fail(new AppError('map-no-terrain'));
      },
      (error: unknown) => {
        if (!active) return;
        if (toErrorInfo(error).code !== 'cancelled') setKnown(null);
        fail(error);
      },
    );
    return () => {
      active = false;
    };
  }, [id, cover, round]);
  return {
    known: id === undefined ? null : known,
    fresh: known?.cover === cover,
    reload: () => setRound(value => value + 1),
  };
};
