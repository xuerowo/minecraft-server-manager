import { useId, useState } from 'react';
import { useFormat } from '../../lib/format';
import css from './Chart.module.css';

export interface Point {
  at: number;
  value: number;
}

export const Chart = (props: {
  title: string;
  points: Point[];
  ceiling: number;
  show: (value: number) => string;
  note?: string;
  waiting: string;
}) => {
  const { title, points, ceiling, show, note, waiting } = props;
  const format = useFormat();
  const titleId = useId();
  const [focus, setFocus] = useState<number | null>(null);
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
  const focused = focus === null ? undefined : points[focus];
  const spot = focused && place(focused);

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
          const nearest = points.reduce(
            (best, point, index) =>
              Math.abs(point.at - at) < Math.abs((points[best]?.at ?? 0) - at) ? index : best,
            0,
          );
          setFocus(points.length > 1 ? nearest : null);
        }}
        onPointerLeave={() => setFocus(null)}
      >
        {points.length > 1 ? (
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
