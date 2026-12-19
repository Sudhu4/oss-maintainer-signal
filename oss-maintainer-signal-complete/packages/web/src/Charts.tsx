import { useState, useId } from 'react';
import { ArrowUpRight, ArrowDownRight, CalendarDays, ChevronDown, Info } from 'lucide-react';
import { round1, type SignalReport } from '@oss-signal/core';
import { fmtDate, fmtTime, reviewRequired, runLabels, risk, stamp, version } from './reports';

const palette = ['#6155df', '#9089f5', '#23b4a3', '#ffa960', '#dce0ec'];
function pathFor(values: number[], xs: number[], max: number) {
  const ys = values.map((value) => 100 - (100 * value) / max);
  return ys
    .map((y, i) => {
      if (!i) return 'M' + xs[i] + ',' + y;
      const dx = (xs[i] - xs[i - 1]) / 3;
      function slope(k: number) {
        const a = (ys[k] - ys[k - 1]) / (xs[k] - xs[k - 1]),
          b = (ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]);
        return a * b > 0 ? (2 * a * b) / (a + b) : 0;
      }
      return (
        'C' +
        (xs[i - 1] + dx) +
        ',' +
        (ys[i - 1] + dx * slope(i - 1)) +
        ' ' +
        (xs[i] - dx) +
        ',' +
        (y - dx * slope(i)) +
        ' ' +
        xs[i] +
        ',' +
        y
      );
    })
    .join(' ');
}

export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="muted">—</span>;
  const low = Math.min(...values) - 5,
    high = Math.max(...values) + 5;
  return (
    <svg
      className="spark"
      aria-label="Recent signal scores"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      <path
        d={pathFor(
          values.map((v) => v - low),
          values.map((_, i) => (100 * i) / (values.length - 1)),
          high - low,
        )}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function HistoryPlot({ history }: { history: SignalReport[] }) {
  const gradient = useId();
  const [point, setPoint] = useState<number | null>(null);
  const vals = history.map((r) => r.composite.score!);
  const labels = runLabels(history);
  const ts = history.map(stamp);
  const xs = ts.map((t) => (100 * (t - ts[0])) / (ts.at(-1)! - ts[0]));
  const top = Math.min(100, Math.max(20, Math.ceil((Math.max(...vals) + 2) / 20) * 20));
  const line = pathFor(vals, xs, top);
  const y = (i: number) => 100 - (100 * vals[i]) / top + '%';
  const last = vals.length - 1;
  const ticks = [0];
  for (let i = 1; i < last; i++) {
    if (xs[i] - xs[ticks.at(-1)!] >= 30 && xs[i] <= 70) ticks.push(i);
  }
  ticks.push(last);
  const idx = point !== null && point <= last ? point : last;
  return (
    <div
      className="plot"
      role="group"
      tabIndex={0}
      aria-label="Risk over time. Arrow keys inspect dates."
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          setPoint(Math.min(last, Math.max(0, idx + (e.key === 'ArrowLeft' ? -1 : 1))));
        }
      }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 100;
        setPoint(xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(xs[best] - x) ? i : best), 0));
      }}
      onPointerLeave={() => setPoint(null)}
      onBlur={() => setPoint(null)}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="gridline" style={{ top: i * 25 + '%' }}>
          <span>{top - (i * top) / 4}</span>
        </div>
      ))}
      <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#7566fa" stopOpacity=".29" />
            <stop offset="1" stopColor="#8676ff" stopOpacity=".02" />
          </linearGradient>
        </defs>
        <path d={line + ' L100 100 L0 100 Z'} fill={'url(#' + gradient + ')'} />
        <path
          d={line}
          stroke="#6153e4"
          fill="none"
          strokeWidth="2.8"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {ticks.map((i) => (
        <span
          key={i}
          className={'axis ' + (i === 0 ? 'first' : i === last ? 'last' : 'inner')}
          style={{ left: xs[i] + '%' }}
        >
          {labels[i]}
        </span>
      ))}
      <i className="dot" style={{ left: xs[idx] + '%', top: y(idx) }} />
      {point !== null && (
        <>
          <div className="guide" style={{ left: xs[idx] + '%' }} />
          <span
            role="status"
            className="tooltip"
            style={{ left: Math.max(14, Math.min(86, xs[idx])) + '%', top: y(idx) }}
          >
            {labels[idx]} UTC · {vals[idx]}
          </span>
        </>
      )}
    </div>
  );
}
export function Capacity({ history, help }: { history: SignalReport[]; help: () => void }) {
  const [range, setRange] = useState(90);
  const current = history.at(-1)!;
  const rows = history.filter(
    (r) =>
      !reviewRequired(r) &&
      r.composite.score !== null &&
      r.composite.breakdown.length &&
      stamp(current) - stamp(r) <= range * 86400000,
  );
  const c = current.composite;
  const partial = reviewRequired(current);
  const delta = rows.length && c.score !== null ? round1(c.score - rows[0].composite.score!) : 0;
  return (
    <section className="card capacity">
      <div className="between">
        <h2>
          Capacity risk{' '}
          <button className="icon" aria-label="How scoring works" onClick={help}>
            <Info size={16} />
          </button>
        </h2>
        {history.length > 1 && (
          <label className="period">
            <CalendarDays size={15} />
            <select aria-label="History range" value={range} onChange={(e) => setRange(+e.target.value)}>
              {[30, 60, 90, 180, 365].map((n) => (
                <option value={n} key={n}>
                  Last {n} days
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
        )}
      </div>
      <div className="scoreline">
        <strong>{!partial && c.breakdown.length ? c.score : '—'}</strong>
        <span>/ 100</span>
        {partial ? (
          <span className="badge unavailable">Needs review</span>
        ) : (
          <span className={'badge ' + risk(c)}>{risk(c)}</span>
        )}
      </div>
      {partial ? (
        <div className="single">
          <p>Incomplete coverage. Run a complete scan to calculate risk and compare trends.</p>
        </div>
      ) : rows.length > 1 && c.breakdown.length > 0 ? (
        <>
          <div className="delta">
            <b className={delta > 0 ? 'up' : 'down'}>
              {delta !== 0 && (delta > 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />)}
              {Math.abs(delta)} pts
            </b>{' '}
            since {fmtDate(rows[0].collectedAt, false)} {fmtTime(rows[0].collectedAt)} UTC
          </div>
          <HistoryPlot history={rows} />
        </>
      ) : (
        <div className="single">
          <div className={version(current) === 1 ? 'bands' : 'bands current'}>
            {c.breakdown.length > 0 && <i style={{ left: c.score + '%' }} />}
          </div>
          <div className="between">
            <small>Healthy</small>
            <small>Watch</small>
            <small>Stressed</small>
            <small>Critical</small>
          </div>
          <p>
            {c.breakdown.length
              ? 'Import another report with the same analysis window and signal set to compare dates.'
              : 'No available signals in this report.'}
          </p>
        </div>
      )}
    </section>
  );
}
export function Drivers({ report, show }: { report: SignalReport; show: (id: string) => void }) {
  const parts = [...report.composite.breakdown].sort((a, b) => b.weighted - a.weighted);
  const groups = parts.slice(0, 4).map((p) => ({
    id: p.id,
    label: report.signals.find((s) => s.id === p.id)!.label,
    value: p.weighted,
  }));
  if (parts.length > 4)
    groups.push({
      id: '',
      label: 'Other signals',
      value: round1(parts.slice(4).reduce((n, b) => n + b.weighted, 0)),
    });
  return (
    <section className="card drivers">
      <h2>Risk drivers</h2>
      <p>
        {reviewRequired(report)
          ? 'Available signals only. No final score.'
          : 'Points contributed to the total score'}
      </p>
      <div className="stack">
        {groups.map(
          (p, i) => p.value > 0 && <div key={p.id} style={{ flex: p.value, background: palette[i] }} />,
        )}
      </div>
      {groups.map((p, i) => (
        <button
          className="driver"
          key={p.id}
          onClick={() =>
            p.id
              ? show(p.id)
              : document.querySelector('#signals')?.scrollIntoView({ behavior: 'smooth' })
          }
        >
          <i style={{ background: palette[i] }} />
          {p.label}
          <b>
            {p.value.toFixed(1)} <span>pts</span>
          </b>
        </button>
      ))}
      {!groups.length && <p>There are no measured signals to rank.</p>}
    </section>
  );
}
