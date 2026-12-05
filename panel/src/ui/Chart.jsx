import { tr } from '../i18n/language.js';
import { useEffect, useId, useRef, useState } from 'react';
import { niceScale } from '../lib/chartScale.js';
import { textWidth, useBox } from '../lib/measure.js';
import { Swatch, ago, format } from './chartParts.jsx';
import { LivePlot } from './LiveChart.jsx';

const f = (n) => n.toFixed(1);

// A monotone cubic through the points (Fritsch–Butland tangents): smooth, but never overshoots a
// sample, so a peak on the chart is a peak that was measured. Dense data (more points than
// pixels) is thinned and drawn straight.
function curve(pts, room) {
  if (pts.length > room) {
    const stride = Math.ceil(pts.length / room);
    pts = pts.filter((_, i) => i % stride === 0 || i === pts.length - 1);
    return pts.map(([x, y], i) => (i ? 'L' : 'M') + f(x) + ' ' + f(y)).join('');
  }
  const n = pts.length,
    dx = [],
    m = [],
    t = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6;
    m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++)
    t[i] =
      m[i - 1] * m[i] <= 0
        ? 0
        : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d +=
      'C' + f(pts[i][0] + h) + ' ' + f(pts[i][1] + h * t[i]) +
      ' ' + f(pts[i + 1][0] - h) + ' ' + f(pts[i + 1][1] - h * t[i + 1]) +
      ' ' + f(pts[i + 1][0]) + ' ' + f(pts[i + 1][1]);
  }
  return d;
}

// Up to three lines. Live data (`interval` = seconds between samples) runs newest-on-the-right;
// until `window` samples have arrived the lines span the whole width and the caption under the
// plot says how far back they reach, so a fresh chart is never a sliver at the edge. Fixed data
// passes `at`, the x value of every sample, and `xFormat` to label it.
//
// Live data that also passes `times` (when each sample arrived, from performance.now()) runs on
// LivePlot instead: it glides at sixty frames a second rather than stepping once per sample.
// `layout="mirror"` (two series only) sets the first above a centre line and the second below
// it, for download and upload.
export function Chart({
  series,
  window: limit = 90,
  unit = '',
  height = 200,
  interval,
  at,
  times,
  layout,
  xFormat = String,
  legend,
}) {
  const live = Boolean(interval && times && !at);
  legend ??= !live && series.length > 1;
  const lines = series
    .slice(0, 3)
    .map((s, i) => ({ ...s, look: i, values: at || live ? s.values : s.values.slice(-limit) }));
  const count = at ? at.length : live ? times.length : Math.max(0, ...lines.map((s) => s.values.length));
  return (
    <div className="chart">
      {legend && (
        <ul className="chart__legend">
          {lines.map((s) => (
            <li key={s.look}>
              <Swatch look={s.look} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      {count < 2 ? (
        <p className="chart-empty" style={{ minHeight: height }} role="status">
          {tr('正在采集数据…')}
        </p>
      ) : (
        live ? (
          <LivePlot
            {...{ lines, times, unit, height, interval, limit }}
            mirror={layout === 'mirror' && lines.length === 2}
          />
        ) : (
          <Plot {...{ lines, count, unit, height, interval, at, xFormat }} />
        )
      )}
    </div>
  );
}

function Plot({ lines, count, unit, height, interval, at, xFormat }) {
  const fill = useId().replace(/:/g, '');
  const box = useRef(null);
  const { width: W, height: H } = useBox(box);
  const [hover, setHover] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const xs = at || [...Array(count).keys()];
  const value = (s, i) => (at ? s.values[i] : s.values[i - (count - s.values.length)]);
  const scale = niceScale(lines.flatMap((s) => s.values), unit);
  const caption = Boolean(interval || at);
  const font = W ? '11.5px ' + getComputedStyle(box.current).fontFamily : '';
  const right = W ? Math.max(40, W - Math.ceil(Math.max(...scale.ticks.map((t) => textWidth(t.label, font)))) - 12) : 0,
    top = 8,
    bottom = H - (caption ? 24 : 6);
  const x = (v) => ((v - xs[0]) / (xs.at(-1) - xs[0] || 1)) * right;
  const y = (v) => bottom - ((v - scale.min) / (scale.max - scale.min || 1)) * (bottom - top);
  const index = hover == null ? null : Math.min(count - 1, Math.max(0, hover));
  const when = (i) => (at ? xFormat(xs[i]) : interval ? ago((count - 1 - i) * interval) : null);

  const traces =
    W > 0 && H > 0
      ? lines.map((s) => {
          // A missing RRD interval is a gap, including when recording was paused.
          const segments = [];
          let segment;
          for (let i = 0; i < count; i++) {
            const v = value(s, i);
            if (Number.isFinite(v)) {
              if (!segment) { segment = []; segments.push(segment); }
              segment.push([x(xs[i]), y(v)]);
            } else segment = null;
          }
          if (!segments.length) return null;
          let line = '', area = '';
          for (const points of segments) {
            if (points.length < 2) continue;
            const part = curve(points, right);
            line += part;
            area += part + 'L' + f(points.at(-1)[0]) + ' ' + f(bottom) + 'L' + f(points[0][0]) + ' ' + f(bottom) + 'Z';
          }
          return { s, line, area, dots: segments.filter(points => points.length === 1).map(points => points[0]),
            last: segments.at(-1).at(-1) };
        })
      : [];
  const main = traces[0];

  const read = (e) => {
    clearTimeout(timer.current);
    const r = e.currentTarget.getBoundingClientRect(),
      want = xs[0] + (Math.min(right, Math.max(0, e.clientX - r.left)) / right) * (xs.at(-1) - xs[0]);
    let lo = 0,
      hi = count - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < want) lo = mid;
      else hi = mid;
    }
    setHover(want - xs[lo] <= xs[hi] - want ? lo : hi);
  };

  return (
    <div
      ref={box}
      className="chart__plot"
      style={{ minHeight: height }}
      tabIndex={0}
      role="group"
      aria-label={tr('{0}趋势，方向键查看采样', lines.map((s) => s.label).join(tr('、')))}
      onPointerDown={read}
      onPointerMove={read}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setHover(null);
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse') {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setHover(null), 2000);
        }
      }}
      onPointerCancel={() => {
        clearTimeout(timer.current);
        setHover(null);
      }}
      onFocus={() => setHover((i) => i ?? count - 1)}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return setHover(null);
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        clearTimeout(timer.current);
        e.preventDefault();
        setHover(Math.max(0, Math.min(count - 1, (index ?? count - 1) + (e.key === 'ArrowLeft' ? -1 : 1))));
      }}
    >
      {W > 0 && H > 0 && (
        <svg width={W} height={H} aria-hidden="true">
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="spark__stop-a" />
              <stop offset="1" className="spark__stop-b" />
            </linearGradient>
          </defs>
          {scale.ticks.map((t, i) => (
            <g key={t.value}>
              <line className={i ? 'chart__grid' : 'chart__base'} x1="0" x2={right} y1={y(t.value)} y2={y(t.value)} />
              <text className="chart__tick" x={W} y={y(t.value) + 4} textAnchor="end">
                {t.label}
              </text>
            </g>
          ))}
          {main?.area && <path className="chart__area" d={main.area} fill={'url(#' + fill + ')'} />}
          {traces.map(t => t && <g key={t.s.look}>
            {t.line && <path className={'chart__line line-' + t.s.look} d={t.line} />}
            {t.dots.map(([cx, cy]) => <circle key={cx} className={'chart__mark line-' + t.s.look} cx={cx} cy={cy} r="2.5" />)}
          </g>)}
          {main && !at && index == null && (
            <g className="chart__live" transform={`translate(${f(main.last[0])} ${f(main.last[1])})`}>
              <circle className="chart__pulse" r="7" />
              <circle className="chart__dot" r="3.5" />
            </g>
          )}
          {caption && (
            <>
              <text className="chart__caption" x="0" y={H - 6}>
                {when(0)}
              </text>
              <text className="chart__caption" x={right} y={H - 6} textAnchor="end">
                {when(count - 1)}
              </text>
            </>
          )}
          {index != null && (
            <>
              <line className="chart__cursor" x1={x(xs[index])} x2={x(xs[index])} y1={top} y2={bottom} />
              {lines.map((s) => {
                const v = value(s, index);
                return (
                  Number.isFinite(v) && (
                    <circle key={s.look} className={'chart__mark line-' + s.look} cx={x(xs[index])} cy={y(v)} r="3.5" />
                  )
                );
              })}
            </>
          )}
        </svg>
      )}
      {index != null && W > 0 && (
        <div
          className="chart__tip"
          data-side={x(xs[index]) > right / 2 ? 'left' : 'right'}
          style={{ left: x(xs[index]) }}
        >
          {when(index) && <span className="chart__when">{when(index)}</span>}
          {lines.map((s) => {
            const v = value(s, index);
            return (
              <span key={s.look} className="chart__row">
                <Swatch look={s.look} />
                {s.label}
                <b>{Number.isFinite(v) ? format(v, unit) : '—'}</b>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
