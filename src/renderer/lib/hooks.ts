import { useCallback, useEffect, useRef, useState } from 'react';
import { toErrorInfo, type ErrorInfo } from '@shared/errors';
import type { CommandInput, CommandName, CommandOutput } from '@shared/ipc';
import type { ServerSummary } from '@shared/types';
import { answerTo, call, keepAnswer } from './api';
import { keepDraft, useStore } from './store';

export const useSelected = (): ServerSummary | undefined =>
  useStore(state => (state.selected ? state.servers[state.selected] : undefined));

export const useServer = (id: string): ServerSummary | undefined =>
  useStore(state => state.servers[id]);

export const useStamp = (id: string): number => useStore(state => state.stamps[id] ?? 0);

export const useBackupStamp = (): string =>
  useStore(state => {
    const { serversPath, backupsPath, backupLimitGb } = state.status?.settings ?? {};
    return JSON.stringify([state.backupChanges, serversPath, backupsPath, backupLimitGb]);
  });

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
  }>(() => ({ key: name + JSON.stringify(input), ...answerTo(name, input), loading: true }));
  const serialized = JSON.stringify(input);
  const latest = useRef(0);

  const key = name + serialized;
  if (state.key !== key) setState({ key, ...answerTo(name, input), loading: true });

  const load = useCallback(() => {
    const ticket = ++latest.current;
    const asked = JSON.parse(serialized) as CommandInput<Name>;
    const settle = (answer: { data?: CommandOutput<Name>; error?: ErrorInfo }): void => {
      if (ticket !== latest.current) return;
      keepAnswer(name, asked, answer.data);
      setState({ key, ...answer, loading: false });
    };
    return call(name, asked).then(
      data => settle({ data }),
      (error: unknown) => settle({ error: toErrorInfo(error) }),
    );
  }, [key, name, serialized]);

  useEffect(() => {
    void load();
  }, [load, stamp]);

  const reload = useCallback(() => {
    setState(previous => ({ ...previous, loading: true }));
    return load();
  }, [load]);

  const replace = useCallback(
    (data: CommandOutput<Name>) => {
      latest.current++;
      keepAnswer(name, JSON.parse(serialized) as CommandInput<Name>, data);
      setState(previous => ({ key: previous.key, data, loading: false }));
    },
    [name, serialized],
  );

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
