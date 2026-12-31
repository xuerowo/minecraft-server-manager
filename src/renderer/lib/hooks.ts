import { useCallback, useEffect, useRef, useState } from 'react';
import { toErrorInfo, type ErrorInfo } from '@shared/errors';
import type { CommandInput, CommandName, CommandOutput } from '@shared/ipc';
import type { ServerSummary } from '@shared/types';
import { call } from './api';
import { keepDraft, useStore } from './store';

export const useSelected = (): ServerSummary | undefined =>
  useStore(state => (state.selected ? state.servers[state.selected] : undefined));

export const useServer = (id: string): ServerSummary | undefined =>
  useStore(state => state.servers[id]);

export const useStamp = (id: string): number => useStore(state => state.stamps[id] ?? 0);

export interface Loaded<T> {
  data: T | undefined;
  error: ErrorInfo | undefined;
  loading: boolean;
  reload: () => Promise<void>;
  replace: (data: T) => void;
}

export const useCall = <Name extends CommandName>(
  name: Name,
  input: CommandInput<Name>,
  stamp: string | number = '',
): Loaded<CommandOutput<Name>> => {
  const [state, setState] = useState<{
    key: string;
    data?: CommandOutput<Name>;
    error?: ErrorInfo;
    loading: boolean;
  }>({
    key: '',
    loading: true,
  });
  const serialized = JSON.stringify(input);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++latest.current;
    const key = name + serialized;
    setState(previous =>
      previous.key === key ? { ...previous, loading: true } : { key, loading: true },
    );
    try {
      const data = await call(name, JSON.parse(serialized) as CommandInput<Name>);
      if (ticket === latest.current) setState({ key, data, loading: false });
    } catch (error) {
      if (ticket === latest.current) {
        setState(previous => ({ ...previous, key, error: toErrorInfo(error), loading: false }));
      }
    }
  }, [name, serialized]);

  useEffect(() => {
    void reload();
  }, [reload, stamp]);

  const replace = useCallback((data: CommandOutput<Name>) => {
    latest.current++;
    setState(previous => ({ key: previous.key, data, loading: false }));
  }, []);

  return { data: state.data, error: state.error, loading: state.loading, reload, replace };
};

export const useDraft = <T>(
  id: string,
  part: string,
): [T | undefined, (draft: T | undefined) => void] => {
  const draft = useStore(state => state.drafts[id]?.[part]) as T | undefined;
  const keep = useCallback((next: T | undefined) => keepDraft(id, part, next), [id, part]);
  return [draft, keep];
};

export const useNow = (interval: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
};

export const useBusy = (): [boolean, (work: () => Promise<unknown>) => Promise<void>] => {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }, []);
  return [busy, run];
};
