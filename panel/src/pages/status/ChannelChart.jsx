import { tr } from '../../i18n/language.js';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Empty } from '../../ui/Fields.jsx';
import { useMedia } from '../../lib/hooks.js';
import { textWidth } from '../../lib/measure.js';

// Channel numbers are 5 MHz apart in every band, so a 20 MHz channel spans ±2 numbers.
const FLOOR = -100;

// What a scanned network occupies, read from iwinfo's HT/VHT operation fields the way LuCI's
// channel_analysis.js reads them. HT reports 40 MHz as 2040 plus the side of the secondary
// channel; VHT reports the centre channel, and newer APs signal 160 and 80+80 MHz as "80" with
// a second centre (802.11-2016).
export function spanOf(n) {
  const ht = n.ht_operation,
    vht = n.vht_operation,
    side = ht?.secondary_channel_offset;
  let centers = [n.channel],
    width = 20;
  if (Number(ht?.channel_width) === 2040 && (side === 'above' || side === 'below')) {
    width = 40;
    centers = [n.channel + (side === 'above' ? 2 : -2)];
  }
  const kind = Number(vht?.channel_width),
    c1 = Number(vht?.center_freq_1),
    c2 = Number(vht?.center_freq_2);
  if (c1 && kind === 160) [width, centers] = [160, [c1]];
  else if (c1 && kind === 8080) [width, centers] = [80, c2 ? [c1, c2] : [c1]];
  else if (c1 && kind === 80) {
    if (c2 && Math.abs(c2 - c1) === 8) [width, centers] = [160, [c2]];
    else if (c2 && Math.abs(c2 - c1) > 16) [width, centers] = [80, [c1, c2]];
    else [width, centers] = [80, [c1]];
  }
  return { centers, half: width / 10, label: centers.length > 1 ? '80+80 MHz' : width + ' MHz' };
}

// This radio's own span. Without a centre channel the side of a wide channel is unknown, so only
// the primary 20 MHz is marked rather than a guess.
function ownSpan(info) {
  const width = Number(String(info.htmode || '').match(/(\d+)$/)?.[1]) || 20,
    c1 = Number(info.center_chan1),
    c2 = Number(info.center_chan2);
  if (!c1) return { centers: [info.channel], half: 2 };
  return { centers: c2 ? [c1, c2] : [c1], half: (c2 ? 80 : width) / 10 };
}

// Hues follow the SSID (so a rescan keeps every colour), from a hash that mixes well: similar
// names such as TP-LINK_3C1E and TP-LINK_3C1F must not land on neighbouring hues. Names that
// still collide on screen are turned by the golden angle until they stand apart.
function fnv(s) {
  let h = 0x811c9dc5;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 0x01000193);
  return h >>> 0;
}
function hues(names) {
  const out = new Map(),
    taken = [];
  const near = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 28;
  for (const name of [...new Set(names)].sort()) {
    let hue = fnv(name) % 360;
    for (let i = 0; i < 8 && taken.some((t) => near(t, hue)); i++) hue = (hue + 137.5) % 360;
    taken.push(hue);
    out.set(name, Math.round(hue));
  }
  return out;
}

const short = (s) => (s.length > 18 ? s.slice(0, 17) + '…' : s);

// A channel's occupancy: steep shoulders one channel (5 MHz) wide and a flat top at the signal.
// Left open at the base so the outline never runs along the floor; the fill closes it.
function mesa(xl, xr, top, base, shoulder) {
  const s = Math.min(Math.max(shoulder, (xr - xl) * 0.12), (xr - xl) / 2.5);
  const f = (n) => n.toFixed(1);
  return (
    `M${f(xl)} ${f(base)}C${f(xl + s * 0.55)} ${f(base)} ${f(xl + s * 0.45)} ${f(top)} ${f(xl + s)} ${f(top)}` +
    `L${f(xr - s)} ${f(top)}C${f(xr - s * 0.45)} ${f(top)} ${f(xr - s * 0.55)} ${f(base)} ${f(xr)} ${f(base)}`
  );
}

export function ChannelChart({ info, networks, frequencies }) {
  const channels = [...new Set([...frequencies.map((f) => f.channel), ...networks.map((n) => n.channel), info.channel])]
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!channels.length) return <Empty>{tr('没有可用信道')}</Empty>;
  return <Plot info={info} networks={networks} channels={channels} />;
}

function Plot({ info, networks, channels }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(null);
  const small = useMedia('(max-width: 560px)');
  const uid = useId().replace(/:/g, '');
  useLayoutEffect(() => {
    const el = box.current;
    const read = () => setWidth(Math.round(el.clientWidth));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const H = small ? 230 : 280,
    left = 42,
    right = 10,
    top = 30,
    base = H - 26,
    gap = 26;
  const body = width ? draw() : null;

  function draw() {
    const color = hues(networks.map((n) => n.ssid || n.bssid));
    const arcs = networks
      .filter((n) => Number.isFinite(n.channel) && Number.isFinite(n.signal))
      .map((n) => ({ n, name: n.ssid || tr('隐藏网络'), hue: color.get(n.ssid || n.bssid), ...spanOf(n) }))
      .sort((a, b) => b.n.signal - a.n.signal);
    const own = Number.isFinite(info.channel) ? ownSpan(info) : null;

    // Channels with nothing between them (5 GHz 64 → 100) are cut out of the axis, so the bands
    // that exist share the width instead of a wide empty stretch.
    const spans = [
      ...channels.map((c) => [c - 2, c + 2]),
      ...arcs.flatMap((a) => a.centers.map((c) => [c - a.half, c + a.half])),
      ...(own ? own.centers.map((c) => [c - own.half, c + own.half]) : []),
    ].sort((a, b) => a[0] - b[0]);
    const runs = [];
    for (const [a, b] of spans) {
      const last = runs.at(-1);
      if (last && a <= last[1] + 4) last[1] = Math.max(last[1], b);
      else runs.push([a, b]);
    }
    const unit = (width - left - right - gap * (runs.length - 1)) / runs.reduce((s, [a, b]) => s + b - a, 0);
    const starts = [];
    runs.reduce((at, [a, b]) => (starts.push(at), at + (b - a) * unit + gap), left);
    const x = (c) => {
      let i = runs.findIndex(([, b]) => c <= b);
      if (i < 0) i = runs.length - 1;
      return starts[i] + (Math.max(c, runs[i][0]) - runs[i][0]) * unit;
    };

    const strongest = Math.max(FLOOR, ...arcs.map((a) => a.n.signal));
    const ceil = Math.max(-20, Math.ceil((strongest + 6) / 10) * 10);
    const y = (d) => base - ((Math.min(ceil, Math.max(FLOOR, d)) - FLOOR) / (ceil - FLOOR)) * (base - top);
    const grid = [];
    for (let d = ceil; d > FLOOR; d -= 20) grid.push(d);

    // Name tags sit just above each top. Narrow networks go first (they have the fewest places
    // to go), then the strongest. A tag that would overlap one already placed slides along its own
    // arc, then up one row; past that it is left to the hover detail rather than drift away.
    const font = '500 11.5px ' + getComputedStyle(box.current).fontFamily;
    const placed = [];
    const ownX = own ? Math.min(width - right - 16, Math.max(left + 16, x(info.channel))) : null;
    if (own) placed.push([ownX - 20, ownX + 20, top - 24, top - 6]);
    const clear = (r) => !placed.some((p) => r[0] < p[1] + 6 && r[1] > p[0] - 6 && r[2] < p[3] && r[3] > p[2]);
    const tags = Array(arcs.length).fill(null);
    const queue = arcs.map((_, i) => i).sort((p, q) => arcs[p].half - arcs[q].half || arcs[q].n.signal - arcs[p].n.signal);
    for (const i of queue) {
      const a = arcs[i],
        w = textWidth(short(a.name), font) + 11,
        c = x(a.centers[0]),
        reach = (x(a.centers[0] + a.half) - x(a.centers[0] - a.half)) / 2;
      const spots = [c - w / 2];
      for (let d = 12; d <= reach; d += 12) spots.push(c - w / 2 + d, c - w / 2 - d);
      search: for (let row = 0; row < 2; row++) {
        const ty = y(a.n.signal) - 8 - row * 15;
        if (ty - 11 < 4) break;
        for (const at of spots) {
          const l = Math.min(width - right - w, Math.max(left, at)),
            r = [l, l + w, ty - 11, ty + 3];
          if (clear(r)) {
            placed.push(r);
            tags[i] = { x: l, y: ty };
            break search;
          }
        }
      }
    }

    const minGap = String(channels.at(-1)).length * 7 + 9;
    const labels = [];
    let last = -Infinity;
    for (const c of channels) {
      const cx = x(c);
      if (c === info.channel || (cx - last >= minGap && (ownX == null || Math.abs(cx - x(info.channel)) >= minGap))) {
        labels.push(c);
        last = cx;
      }
    }
    return { arcs, own, runs, starts, unit, x, y, grid, tags, labels, ownX };
  }

  const pick = (e) => {
    const el = e.target.closest?.('[data-arc]');
    setActive(el ? Number(el.dataset.arc) : null);
  };
  const order = body ? body.arcs.map((a, i) => i).sort((p, q) => body.arcs[p].centers[0] - body.arcs[q].centers[0]) : [];
  const step = (e) => {
    if (e.key === 'Escape') return setActive(null);
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || !order.length) return;
    e.preventDefault();
    const at = order.indexOf(active),
      next = at < 0 ? (e.key === 'ArrowLeft' ? order.length - 1 : 0) : at + (e.key === 'ArrowLeft' ? -1 : 1);
    setActive(order[(next + order.length) % order.length]);
  };
  const tip = body && active != null && body.arcs[active];

  return (
    <div
      ref={box}
      className="channel-chart"
      style={{ height: H }}
      tabIndex={0}
      role="group"
      aria-label={tr('各无线网络的信道和信号强度')}
      data-active={tip ? '' : undefined}
      onKeyDown={step}
      onBlur={() => setActive(null)}
    >
      {body && (
        <svg
          width={width}
          height={H}
          aria-hidden="true"
          onPointerMove={(e) => e.pointerType === 'mouse' && pick(e)}
          onPointerDown={pick}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
        >
          <defs>
            {[...new Set(body.arcs.map((a) => a.hue))].map((h) => (
              <linearGradient key={h} id={uid + h} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: `oklch(72% .13 ${h})`, stopOpacity: 0.36 }} />
                <stop offset="1" style={{ stopColor: `oklch(72% .13 ${h})`, stopOpacity: 0.03 }} />
              </linearGradient>
            ))}
          </defs>

          {body.grid.map((d) => (
            <g key={d}>
              <text className="channel-chart__axis" x={left - 8} y={body.y(d) + 4} textAnchor="end">
                {d}
              </text>
              {body.runs.map(([a, b], i) => (
                <line key={i} className="channel-chart__grid" x1={body.starts[i]} x2={body.starts[i] + (b - a) * body.unit} y1={body.y(d)} y2={body.y(d)} />
              ))}
            </g>
          ))}
          <text className="channel-chart__axis" x={left - 8} y={base + 4} textAnchor="end">
            {FLOOR}
          </text>
          <text className="channel-chart__axis" x={left - 8} y={top - 14} textAnchor="end">
            dBm
          </text>

          {body.own && (
            <g className="channel-own">
              {body.own.centers.map((c) => (
                <rect key={c} x={body.x(c - body.own.half)} width={body.x(c + body.own.half) - body.x(c - body.own.half)} y={top} height={base - top} />
              ))}
              <line x1={body.x(info.channel)} x2={body.x(info.channel)} y1={top - 4} y2={base} />
              <text x={body.ownX} y={top - 10} textAnchor="middle">
                {tr('本机')}
              </text>
            </g>
          )}

          {body.arcs.map((a, i) => (
            <g key={a.n.bssid + i} className="channel-arc" data-arc={i} data-on={active === i ? '' : undefined}>
              {a.centers.map((c) => (
                <path
                  key={c}
                  d={mesa(body.x(c - a.half), body.x(c + a.half), body.y(a.n.signal), base, body.unit)}
                  fill={`url(#${uid}${a.hue})`}
                  style={{ stroke: `oklch(64% .15 ${a.hue})`, animationDelay: i * 40 + 'ms' }}
                />
              ))}
            </g>
          ))}

          {body.runs.map(([a, b], i) => (
            <line key={i} className="channel-chart__base" x1={body.starts[i]} x2={body.starts[i] + (b - a) * body.unit} y1={base} y2={base} />
          ))}
          {body.runs.slice(1).map((_, i) => {
            const gx = body.starts[i + 1] - gap / 2;
            return <path key={i} className="channel-chart__break" d={`M${gx - 5} ${base + 4}l4 -8M${gx + 1} ${base + 4}l4 -8`} />;
          })}
          {channels.map((c) => (
            <line key={c} className="channel-chart__tick" x1={body.x(c)} x2={body.x(c)} y1={base} y2={base + 3} />
          ))}
          {body.labels.map((c) => (
            <text key={c} className="channel-chart__axis" data-own={c === info.channel ? '' : undefined} x={body.x(c)} y={H - 6} textAnchor="middle">
              {c}
            </text>
          ))}

          {body.tags.map(
            (t, i) =>
              t && (
                <g key={i} className="channel-tag" data-on={active === i ? '' : undefined} transform={`translate(${t.x.toFixed(1)} ${t.y.toFixed(1)})`}>
                  <circle cx="3.5" cy="-4" r="3.5" style={{ fill: `oklch(64% .15 ${body.arcs[i].hue})` }} />
                  <text x="11">{short(body.arcs[i].name)}</text>
                </g>
              ),
          )}
        </svg>
      )}
      {body && !body.arcs.length && <p className="channel-chart__note">{tr('未发现其他网络')}</p>}
      {tip && (
        <span
          className="badge channel-chart__tip"
          role="status"
          style={{
            left: Math.min(width - 130, Math.max(130, body.x(tip.centers[0]))),
            top: Math.max(0, body.y(tip.n.signal) - 12),
          }}
        >
          <i className="zone-dot" style={{ backgroundColor: `oklch(64% .15 ${tip.hue})` }} />
          <b>{tip.name}</b>
          <span>
            {tr('信道')} {tip.n.channel} · {tip.label} · {tip.n.signal} dBm
          </span>
        </span>
      )}
    </div>
  );
}
