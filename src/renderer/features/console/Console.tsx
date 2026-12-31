import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ChevronRight, Copy, FileText, Search } from 'lucide-react';
import {
  useDeferredValue,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { complete, suggest } from '@shared/commandHints';
import type { ConsoleLine, ServerSummary } from '@shared/types';
import { call } from '../../lib/api';
import { useFormat } from '../../lib/format';
import { useText } from '../../lib/i18n';
import { attempt, rememberCommand, useStore } from '../../lib/store';
import page from '../../styles/page.module.css';
import { Button, classes, IconButton, Input, Segments } from '../../ui/controls';
import { copyText } from '../overview/Overview';
import css from './Console.module.css';

type Filter = 'all' | 'chat' | 'players' | 'problems';

interface Row {
  line: ConsoleLine;
  traces: ConsoleLine[];
}

const NO_LINES: ConsoleLine[] = [];
const UNSIGNED = /^\[Not Secure\] /;
const SPEAKER = /^<[^>]*> ?/;
const NO_COMMANDS: string[] = [];
const UPWARD_KEYS = ['ArrowUp', 'PageUp', 'Home'];

const matches = (line: ConsoleLine, filter: Filter): boolean => {
  switch (filter) {
    case 'all':
      return true;
    case 'chat':
      return line.kind === 'chat';
    case 'players':
      return ['join', 'leave', 'advancement', 'death'].includes(line.kind);
    case 'problems':
      return line.level !== 'info';
  }
};

const group = (lines: ConsoleLine[]): Row[] => {
  const rows: Row[] = [];
  for (const line of lines) {
    const previous = rows.at(-1);
    if (line.kind === 'trace' && previous) previous.traces.push(line);
    else rows.push({ line, traces: [] });
  }
  return rows;
};

const lineClass = (line: ConsoleLine): string | undefined => {
  if (line.level === 'error') return css.errorLine;
  if (line.level === 'warn') return css.warnLine;
  if (line.kind === 'chat') return css.chat;
  if (['join', 'leave', 'advancement', 'death'].includes(line.kind)) return css.player;
  if (line.kind === 'command') return css.command;
  return line.kind === 'ready' ? css.ready : undefined;
};

const LineText = ({ row, open, onToggle }: { row: Row; open: boolean; onToggle: () => void }) => {
  const t = useText();
  const { line, traces } = row;
  return (
    <span className={css.text}>
      {line.kind === 'chat' && line.player ? (
        <>
          <b>{line.player}</b>　{line.text.replace(UNSIGNED, '').replace(SPEAKER, '')}
        </>
      ) : line.kind === 'command' ? (
        `› ${line.text}`
      ) : (
        line.text.replace(UNSIGNED, '')
      )}
      {traces.length > 0 && (
        <button type="button" className={css.fold} aria-expanded={open} onClick={onToggle}>
          {t(open ? 'console.collapse' : 'console.expand', { count: traces.length })}
        </button>
      )}
      {open && <span className={css.trace}>{traces.map(trace => `\n${trace.raw}`).join('')}</span>}
    </span>
  );
};

const LogView = ({ rows, raw, blank }: { rows: Row[]; raw: boolean; blank: string }) => {
  const t = useText();
  const format = useFormat();
  const scroll = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(true);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 26,
    overscan: 14,
    getItemKey: index => rows[index]?.line.seq ?? index,
  });
  const last = rows.at(-1)?.line.seq;

  useLayoutEffect(() => {
    if (pinned && rows.length > 0) virtual.scrollToIndex(rows.length - 1, { align: 'end' });
  }, [pinned, last, rows.length, raw, virtual]);

  const toggle = (seq: number): void => {
    setPinned(false);
    setOpen(current => {
      const next = new Set(current);
      if (!next.delete(seq)) next.add(seq);
      return next;
    });
  };

  return (
    <div className={css.log}>
      <div
        ref={scroll}
        className={css.scroll}
        role="log"
        tabIndex={0}
        aria-label={t('tab.console')}
        onWheel={event => event.deltaY < 0 && setPinned(false)}
        onKeyDown={event => {
          if (UPWARD_KEYS.includes(event.key) || (event.key === ' ' && event.shiftKey))
            setPinned(false);
        }}
        onScroll={event => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          if (scrollHeight - scrollTop - clientHeight < 8) setPinned(true);
        }}
        onPointerDown={event => {
          const onScrollbar = event.nativeEvent.offsetX > event.currentTarget.clientWidth;
          if (onScrollbar) setPinned(false);
        }}
      >
        <div className={css.lines} style={{ height: virtual.getTotalSize() + 20 }}>
          {virtual.getVirtualItems().map(item => {
            const row = rows[item.index];
            if (!row) return null;
            return (
              <div
                key={item.key}
                ref={virtual.measureElement}
                data-index={item.index}
                className={classes(css.line, raw ? css.raw : lineClass(row.line))}
                style={{ transform: `translateY(${item.start + 10}px)` }}
              >
                {raw ? (
                  <span className={css.text}>{row.line.raw}</span>
                ) : (
                  <>
                    <time className="num">{row.line.at > 0 && format.clock(row.line.at)}</time>
                    <LineText
                      row={row}
                      open={open.has(row.line.seq)}
                      onToggle={() => toggle(row.line.seq)}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {rows.length === 0 && <div className={css.blank}>{blank}</div>}
      {!pinned && rows.length > 0 && (
        <Button className={css.jump ?? ''} icon={ArrowDown} onClick={() => setPinned(true)}>
          {t('console.latest')}
        </Button>
      )}
    </div>
  );
};

const Prompt = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const [text, setText] = useState('');
  const [cursor, setCursor] = useState(0);
  const [typing, setTyping] = useState(false);
  const [marked, setMarked] = useState(0);
  const listId = useId();
  const enabled = server.state === 'running' || server.state === 'starting';
  const past = useStore(state => state.commands[server.id]) ?? NO_COMMANDS;
  const hints = typing
    ? suggest(
        text,
        server.players.map(player => player.name),
      )
    : [];
  const open = hints.length > 0;

  const edit = (value: string, suggesting: boolean): void => {
    setText(value);
    setTyping(suggesting);
    setMarked(0);
  };

  const send = async (): Promise<void> => {
    const command = text.trim().replace(/^\//, '');
    if (!command || !(await attempt(call('server.command', { id: server.id, command })))) return;
    rememberCommand(server.id, command);
    edit('', false);
    setCursor(0);
  };

  const recall = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) void send();
    if (open && event.key === 'Escape') setTyping(false);
    const choice = hints[marked];
    if (choice && event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      edit(complete(text, choice), true);
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    if (open) {
      const step = event.key === 'ArrowUp' ? -1 : 1;
      setMarked((marked + step + hints.length) % hints.length);
      return;
    }
    const next = Math.min(past.length, Math.max(0, cursor + (event.key === 'ArrowUp' ? 1 : -1)));
    setCursor(next);
    edit(next === 0 ? '' : (past.at(-next) ?? ''), false);
  };

  return (
    <div className={css.prompt}>
      <ChevronRight size={17} />
      {open && (
        <ul id={listId} role="listbox" aria-label={t('console.hints')} className={css.hints}>
          {hints.map((hint, index) => (
            <li
              key={hint}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === marked}
              onPointerDown={event => {
                event.preventDefault();
                edit(complete(text, hint), true);
              }}
            >
              {hint}
              {index === marked && <kbd>Tab</kbd>}
            </li>
          ))}
        </ul>
      )}
      <Input
        value={text}
        disabled={!enabled}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${marked}` : undefined}
        onBlur={() => setTyping(false)}
        aria-label={t('console.command')}
        placeholder={t(enabled ? 'console.placeholder' : 'console.disabled')}
        onChange={event => edit(event.target.value, true)}
        onKeyDown={recall}
      />
      <Button tone="primary" disabled={!enabled || !text.trim()} onClick={() => void send()}>
        {t('console.send')}
      </Button>
    </div>
  );
};

export const Console = ({ server }: { server: ServerSummary }) => {
  const t = useText();
  const lines = useStore(state => state.lines[server.id]) ?? NO_LINES;
  const [filter, setFilter] = useState<Filter>('all');
  const [mode, setMode] = useState<'tidy' | 'raw'>('tidy');
  const [query, setQuery] = useState('');
  const needle = useDeferredValue(query.trim().toLowerCase());
  const raw = mode === 'raw';

  const rows = useMemo(() => {
    const source = raw
      ? lines.filter(line => line.kind !== 'command').map(line => ({ line, traces: [] }))
      : group(lines);
    return source.filter(
      row =>
        matches(row.line, filter) &&
        (!needle ||
          [row.line, ...row.traces].some(line => line.raw.toLowerCase().includes(needle))),
    );
  }, [lines, raw, filter, needle]);

  const copy = (): Promise<void> =>
    copyText(
      rows
        .flatMap(row => [row.line, ...row.traces])
        .map(line => line.raw)
        .join('\n'),
      t('console.copied'),
    );

  return (
    <main className={classes(page.page, page.fixed)}>
      <div className={css.bar}>
        <Segments
          label={t('console.filter')}
          value={filter}
          onChange={setFilter}
          options={(['all', 'chat', 'players', 'problems'] as const).map(value => ({
            value,
            label: t(`console.${value}`),
          }))}
        />
        <div className={css.search}>
          <Search size={16} />
          <Input
            value={query}
            placeholder={t('console.search')}
            aria-label={t('console.search')}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
        <div className={css.tools}>
          <Segments
            label={t('console.view')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'tidy', label: t('console.tidy') },
              { value: 'raw', label: t('console.raw') },
            ]}
          />
          <IconButton
            icon={Copy}
            label={t('console.copy')}
            disabled={rows.length === 0}
            onClick={() => void copy()}
          />
          <IconButton
            icon={FileText}
            label={t('overview.logFile')}
            onClick={() => void attempt(call('server.reveal', { id: server.id, file: 'log' }))}
          />
        </div>
      </div>
      <LogView
        key={`${server.id}${filter}${mode}`}
        rows={rows}
        raw={raw}
        blank={t(lines.length === 0 ? 'console.empty' : 'console.noMatch')}
      />
      <Prompt key={server.id} server={server} />
    </main>
  );
};
