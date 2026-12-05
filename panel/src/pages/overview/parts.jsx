// Small pieces the overview's tiles share: a reading's states, the little trend line, number
// cells, the processor's core tubes and a network port.
import { useEffect, useId, useRef } from 'react';
import { tr } from '../../i18n/language.js';
import { Loading, ReadError } from '../../ui/Fields.jsx';
import { bytes } from '../../lib/format.js';
import { CELLULAR, defaultRoute } from '../../lib/overview/parse.js';
import { pour } from './liquid.js';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// One source's value, or why there is none: still reading, failed (with a retry), or not
// something this router can give.
export function Reading({ entry, children }) {
  if (entry.value !== undefined && entry.status !== 'unavailable') {
    return <>
      {entry.error && <p className="tile__note">{tr('刷新失败，以下为上次读数。')}</p>}
      {children(entry.value)}
    </>;
  }
  if (entry.status === 'unavailable') return <p className="tile__note">{tr('路由器没有提供这项数据')}</p>;
  if (entry.status === 'error') return <ReadError error={entry.error} retry={entry.refresh} />;
  return <Loading />;
}

// A line of recent values, newest at the right. `max` fixes the top (a share, 0–1); otherwise
// the line uses its own range, with room above.
export function Spark({ values, max, className = '' }) {
  const v = (values || []).map((x) => (finite(x) ? x : null));
  const known = v.filter((x) => x !== null);
  const W = 120;
  const H = 32;
  if (known.length < 2) return <svg className={'spark ' + className} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" />;
  const top = max ?? Math.max(...known) * 1.15;
  const low = max != null ? 0 : Math.min(0, ...known);
  const span = top - low || 1;
  const step = W / Math.max(1, v.length - 1);
  const pts = v.map((x, i) => (x === null ? null : [i * step, H - 2 - ((x - low) / span) * (H - 4)]));
  let line = '';
  let area = '';
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      line += 'M' + run.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L');
      area += `M${run[0][0].toFixed(1)} ${H}L` + run.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L') + `L${run.at(-1)[0].toFixed(1)} ${H}Z`;
    }
    run = [];
  };
  for (const p of pts) (p ? run.push(p) : flush());
  flush();
  return (
    <svg className={'spark ' + className} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="spark__area" d={area} />
      <path className="spark__line" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// A number with its unit and, below, its recent trend.
export function Figure({ label, value, unit, spark, max, tone, note }) {
  return (
    <div className="ov-figure" data-tone={tone}>
      <span className="ov-figure__label">{label}</span>
      <b className="ov-figure__value">
        {value ?? '—'}
        {value != null && unit && <small>{unit}</small>}
      </b>
      {note ? <small className="tile__note">{note}</small> : spark && <Spark values={spark} max={max} />}
    </div>
  );
}

// Each core's share of the last interval, as liquid in a glass tube (liquid.js moves it). React
// draws the tubes once; the liquid, bubbles, colour and the percentage under each tube are set
// frame by frame, so they glide between readings instead of jumping.
export function Cores({ usage, mhz }) {
  const list = useRef(null);
  const goals = useRef(usage);
  const liquid = useRef(null);
  goals.current = usage;
  const base = useId().replace(/[^\w-]/g, '');
  useEffect(() => {
    liquid.current = pour(list.current, () => goals.current);
    return () => liquid.current?.stop();
  }, [usage.length]);
  useEffect(() => liquid.current?.wake());
  return (
    <ol ref={list} className="ov-cores" aria-label={tr('各核心占用')}>
      {usage.map((u, i) => (
        <li
          key={i}
          className="ov-core"
          title={tr('核心 {0}', i)}
          role="meter"
          aria-label={tr('核心 {0}', i)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={finite(u) ? Math.round(u * 100) : undefined}
        >
          <span className="ov-core__tube">
            <svg aria-hidden="true">
              <defs>
                <linearGradient id={`${base}-${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" className="ov-core__top" />
                  <stop offset="1" className="ov-core__deep" />
                </linearGradient>
              </defs>
              <path className="ov-core__liquid" fill={`url(#${base}-${i})`} />
              <g className="ov-core__bubbles">
                <circle opacity="0" />
                <circle opacity="0" />
                <circle opacity="0" />
              </g>
              <path className="ov-core__surface" />
            </svg>
          </span>
          <span className="ov-core__value" aria-hidden="true" />
          {finite(mhz?.[i]) && <span className="ov-core__mhz">{(mhz[i] / 1000).toFixed(1)}G</span>}
        </li>
      ))}
    </ol>
  );
}

// A port's socket, drawn face-on: an RJ45 jack (metal shell, keyed opening, eight gold
// contacts, link and activity lights in the lower corners) or an SFP cage.
const PINS = [8.5, 11.1, 13.7, 16.3, 18.9, 21.5, 24.1, 26.7];
export function Socket({ medium, up, active }) {
  return (
    <svg
      className="ov-socket"
      viewBox="0 0 36 32"
      data-up={up ? '' : undefined}
      data-active={up && active ? '' : undefined}
      aria-hidden="true"
    >
      {medium === 'sfp' ? (
        <>
          <rect x="1.5" y="5" width="33" height="18" rx="2" className="ov-socket__body" />
          <rect x="5" y="9" width="26" height="10" rx="1" className="ov-socket__hole" />
          <path d="M14 5.6v2.2h8V5.6" className="ov-socket__edge" />
          <rect x="4" y="26" width="6" height="3" rx="1" className="ov-socket__led" />
          <rect x="26" y="26" width="6" height="3" rx="1" className="ov-socket__led ov-socket__led--act" />
        </>
      ) : (
        <>
          <rect x="1.5" y="1.5" width="33" height="29" rx="2.5" className="ov-socket__body" />
          <path d="M3.5 3.5h29" className="ov-socket__shine" />
          <path d="M6 6.5h24v13h-6v4.5H12v-4.5H6Z" className="ov-socket__hole" />
          <path d="M8 18.5h20" className="ov-socket__edge" />
          <path d={PINS.map((x) => `M${x} 7v4.5`).join('')} className="ov-socket__pins" />
          <rect x="4" y="25.5" width="5.5" height="3" rx=".8" className="ov-socket__led" />
          <rect x="26.5" y="25.5" width="5.5" height="3" rx=".8" className="ov-socket__led ov-socket__led--act" />
        </>
      )}
    </svg>
  );
}

// ── Readings the tiles need over and over ──────────────────────────────────────────────────

export const v4 = (iface) => iface?.['ipv4-address']?.[0] || null;
export const deviceOf = (iface) => iface?.l3_device || iface?.device || null;
export const isCellular = (iface) => CELLULAR.includes(iface?.proto);

// Follow the current default route; retain a known interface when its link drops.
export function wanOf(interfaces, caps) {
  return defaultRoute(interfaces, caps?.wanIface);
}

// The device the traffic of interface `name` flows through (the WAN's when no name is set).
export function trafficDevice(interfaces, caps, name) {
  const list = Array.isArray(interfaces) ? interfaces : [];
  const iface = name ? list.find((i) => i.interface === name) : wanOf(list, caps);
  return deviceOf(iface);
}

export const amount = (n) => (finite(n) ? bytes(n, 1) : '—');
export const rateText = (n) => (finite(n) ? bytes(n, 1) + '/s' : '—');

// "38 秒前", "5 分钟前"…, from an age in seconds.
export function ago(seconds) {
  if (!finite(seconds) || seconds < 0) return '—';
  if (seconds < 60) return tr('{0} 秒前', Math.round(seconds));
  if (seconds < 3600) return tr('{0} 分钟前', Math.floor(seconds / 60));
  if (seconds < 86400) return tr('{0} 小时前', Math.floor(seconds / 3600));
  return tr('{0} 天前', Math.floor(seconds / 86400));
}
