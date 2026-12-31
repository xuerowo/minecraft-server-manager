import { useId, useState, type KeyboardEvent } from 'react';
import { useFormat } from '../../lib/format';
import { useText } from '../../lib/i18n';
import css from './Chart.module.css';

export interface Point {
  at: number;
  value: number;
}

const nearest = (points: Point[], at: number): number =>
  points.reduce(
    (best, point, index) =>
      Math.abs(point.at - at) < Math.abs((points[best]?.at ?? 0) - at) ? index : best,
    0,
  );

export const Chart = (props: {
  title: string;
  points: Point[];
  ceiling: number;
  show: (value: number) => string;
  note?: string;
  waiting: string;
}) => {
  const { title, points, ceiling, show, note, waiting } = props;
  const t = useText();
  const format = useFormat();
  const titleId = useId();
  const [seenAt, setSeenAt] = useState<number | null>(null);
  const last = points.at(-1);
  const first = points[0];
  const span = Math.max(1, (last?.at ?? 0) - (first?.at ?? 0));
  const place = ({ at, value }: Point): { x: number; y: number } => ({
    x: ((at - (first?.at ?? 0)) / span) * 100,
    y: 100 - Math.min(1, value / ceiling) * 100,
  });
  const line = points.map(point => {
    const { x, y } = place(point);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const plotted = points.length > 1;
  const newest = points.length - 1;
  const index = seenAt === null ? newest : nearest(points, seenAt);
  const focused = plotted && seenAt !== null ? points[index] : undefined;
  const spot = focused && place(focused);

  const describe = ({ at, value }: Point): string => `${show(value)} ${format.clock(at)}`;

  const browse = (event: KeyboardEvent): void => {
    const targets: Record<string, number> = {
      ArrowLeft: Math.max(0, index - 1),
      ArrowRight: Math.min(newest, index + 1),
      Home: 0,
      End: newest,
    };
    const target = targets[event.key];
    if (event.key === 'Escape') setSeenAt(null);
    else if (target !== undefined) {
      event.preventDefault();
      setSeenAt(points[target]?.at ?? null);
    }
  };

  return (
    <section className={css.chart} aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      <div className={`${css.value} num`}>
        {last ? show(last.value) : '–'}
        {note && <small>{note}</small>}
      </div>
      <div
        className={css.plot}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = (first?.at ?? 0) + ((event.clientX - box.left) / box.width) * span;
          setSeenAt(points[nearest(points, at)]?.at ?? null);
        }}
        onPointerLeave={() => setSeenAt(null)}
        {...(plotted &&
          last && {
            tabIndex: 0,
            role: 'slider',
            'aria-labelledby': titleId,
            'aria-description': t('metric.browse'),
            'aria-valuemin': 0,
            'aria-valuemax': newest,
            'aria-valuenow': index,
            'aria-valuetext': describe(focused ?? last),
            onKeyDown: browse,
            onFocus: event => {
              if (event.currentTarget.matches(':focus-visible')) setSeenAt(last.at);
            },
            onBlur: () => setSeenAt(null),
          })}
      >
        {plotted ? (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <polygon
              points={`0,100 ${line.join(' ')} 100,100`}
              fill="var(--accent)"
              opacity="0.16"
            />
            <polyline
              points={line.join(' ')}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        ) : (
          <div className={css.empty}>{waiting}</div>
        )}
        {focused && spot && (
          <>
            <div className={css.cursor} style={{ left: `${spot.x}%` }}>
              <i style={{ top: `${spot.y}%` }} />
            </div>
            <div
              className={`${css.tip} num`}
              style={{ left: `${Math.min(82, Math.max(18, spot.x))}%` }}
            >
              {show(focused.value)}
              <span>{format.clock(focused.at)}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
