import { tr } from '../i18n/language.js';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { rate } from '../lib/format.js';
import { niceScale } from '../lib/chartScale.js';
import { textWidth, useBox } from '../lib/measure.js';
import { Swatch, ago, format } from './chartParts.jsx';

// The live chart. Samples land every couple of seconds, but the picture never steps: it is drawn
// every frame from a "head", the moment of the recording shown at the right edge, which slides
// along at the rate samples arrive. The head trails the newest sample by one interval, so the
// line runs on into each new value instead of jumping to it, and the history drifts left
// continuously. The value axis, the grid and the labels glide to new values in the same way.
//
// What it draws is still only what was measured: the curve is the same monotone cubic as the
// fixed chart (it never overshoots a sample), and pointing at it pauses the slide and reads the
// nearest real sample.

const NS = 'http://www.w3.org/2000/svg';
const KEEP = 60; // samples kept beyond the window, so a paused chart still has its whole width
const f = (n) => n.toFixed(1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, u) => a + (b - a) * u;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Fritsch–Butland tangents on evenly spaced samples (one unit apart), in the samples' own units.
// A missing sample breaks the line, and the points beside it take a one-sided slope.
function tangents(v) {
  const n = v.length,
    m = [],
    t = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) m[i] = v[i + 1] - v[i];
  for (let i = 0; i < n; i++) {
    const a = m[i - 1],
      b = m[i],
      fa = Number.isFinite(a),
      fb = Number.isFinite(b);
    t[i] = fa && fb ? (a * b <= 0 ? 0 : 2 / (1 / a + 1 / b)) : fa ? a : fb ? b : 0;
  }
  return t;
}

function median(list) {
  const s = [...list].sort((a, b) => a - b);
  return s[s.length >> 1];
}

export function LivePlot({ lines, times, unit, height, interval, limit, mirror }) {
  const uid = useId().replace(/:/g, '');
  const box = useRef(null);
  const { width: W, height: H } = useBox(box);
  const [hover, setHover] = useState(null);
  const timer = useRef(null);
  const dom = useRef({});
  const ref = (name) => (e) => (dom.current[name] = e);
  const st = useRef(null);
  st.current ??= { t: [], v: [], first: 0, tan: [], show: [], h: null, lastT: null, grid: new Map(), peaks: [] };
  const S = st.current;
  S.cfg = { unit, interval, limit, mirror, names: lines.map((l) => l.label) };
  S.hover = hover;

  // Take in the samples that are new since the last render. A list that no longer contains the
  // last sample seen is another source (another device was picked): start over.
  useLayoutEffect(() => {
    const L = times.length;
    if (!L || times[L - 1] === S.lastT) return;
    let k = S.lastT == null ? -1 : times.lastIndexOf(S.lastT);
    if (S.lastT != null && k < 0) {
      Object.assign(S, { t: [], v: [], first: 0, show: [], h: null, peaks: [] });
      k = -1;
    }
    for (let i = k + 1; i < L; i++) {
      S.t.push(times[i]);
      lines.forEach((l, s) => (S.v[s] ??= []).push(Number(l.values[i])));
    }
    S.lastT = times[L - 1];
    const cut = S.t.length - (limit + KEEP);
    if (cut > 0) {
      S.t.splice(0, cut);
      S.v.forEach((v) => v.splice(0, cut));
      S.show = S.show.map((t) => t.slice(cut));
      S.first += cut;
    }
    // Only the newest sample's slope changes when another arrives; the drawn one eases to it, so
    // the curve behind the head never twitches.
    S.tan = S.v.map(tangents);
    S.show = S.tan.map((t, s) => t.map((x, i) => S.show[s]?.[i] ?? x));
    const gaps = [];
    for (let i = Math.max(1, S.t.length - 6); i < S.t.length; i++) gaps.push(S.t[i] - S.t[i - 1]);
    S.period = clamp(gaps.length ? median(gaps) : interval * 1000, interval * 500, interval * 2000);
  });

  // The frame loop: runs while the chart is on screen, and writes straight to the SVG.
  useEffect(() => {
    if (!W || !H) return undefined;
    const d = dom.current;
    const font = getComputedStyle(box.current).fontFamily;
    const widths = new Map();
    const measure = (text, weight = 400) => {
      const key = weight + text;
      if (!widths.has(key)) widths.set(key, textWidth(text, `${weight} 11.5px ${font}`));
      return widths.get(key);
    };
    const motion = !still();
    let raf,
      seen = true,
      last = performance.now();
    const watch = new IntersectionObserver(([e]) => (seen = e.isIntersecting));
    watch.observe(box.current);
    if (S.grid.el !== d.grid) S.grid = new Map();
    S.grid.el = d.grid;
    let gridReady = false;

    const frame = (now) => {
      const dt = clamp((now - last) / 1000, 0, 0.1);
      last = now;
      const ease = (tau) => (motion ? 1 - Math.exp(-dt / tau) : 1);
      const { cfg, t: T, v: V, first } = S;
      const L = T.length,
        N = first + L;
      if (L < 2) return;
      const top = 10,
        bottom = H - 26;

      // The head.
      const period = S.period || cfg.interval * 1000;
      const target = N - 2 + clamp((now - T[L - 1]) / period, 0, 1);
      if (S.h == null) S.h = target;
      if (!motion) S.h = N - 1;
      else if (S.hover == null) {
        if (target - S.h > 12) S.h = target - 12;
        const speed = clamp(1 + 1.6 * (target - S.h), 0, 14) / (period / 1000);
        S.h = Math.min(N - 1, S.h + speed * dt);
      }
      const h = (S.h = clamp(S.h, first, N - 1));
      const lo = Math.max(first, h - (cfg.limit - 1));
      const span = Math.max(h - lo, 1);
      const j0 = Math.floor(lo),
        jh = Math.floor(h);
      const at = (s, n) => V[s][n - first];

      // Settle the newest slopes.
      const a = ease(0.3);
      for (let s = 0; s < V.length; s++)
        for (let i = Math.max(0, L - 3); i < L; i++) S.show[s][i] += (S.tan[s][i] - S.show[s][i]) * a;

      // The value axis, from what is on screen. Mirrored, each half has its own round scale
      // (upload is often a tenth of download and would be a hairline on a shared one), and
      // download keeps the larger share of the height.
      const grid = new Map();
      let yOf;
      const zero = cfg.mirror ? top + (bottom - top) * 0.58 : bottom;
      if (cfg.mirror) {
        const halves = [0, 1].map((s) => {
          let m = 0;
          for (let n = j0; n <= Math.min(N - 1, jh + 1); n++) if (at(s, n) > m) m = at(s, n);
          const sc = niceScale([m * 1.25], cfg.unit),
            step = sc.ticks[1]?.value || 1,
            steps = Math.max(1, Math.ceil((m * 1.25) / step - 1e-9));
          const label = sc.ticks.find((t) => Math.abs(t.value - steps * step) < step / 100)?.label;
          for (let j = 1; j <= steps; j++)
            grid.set((s ? 'd' : 'u') + j * step + (j === steps ? 'o' : ''), {
              side: s ? -1 : 1,
              value: j * step,
              label: j === steps && (label ?? format(j * step, cfg.unit)),
            });
          return steps * step;
        });
        S.up = S.up == null ? halves[0] : S.up + (halves[0] - S.up) * ease(0.35);
        S.down = S.down == null ? halves[1] : S.down + (halves[1] - S.down) * ease(0.35);
        const ku = (zero - top) / (S.up || 1),
          kd = (bottom - zero) / (S.down || 1);
        yOf = (s, v) => (s ? zero + v * kd : zero - v * ku);
      } else {
        const vals = [];
        for (let s = 0; s < V.length; s++) for (let n = j0; n <= Math.min(N - 1, jh + 1); n++) vals.push(at(s, n));
        const sc = niceScale(vals, cfg.unit);
        S.min = S.min == null ? sc.min : S.min + (sc.min - S.min) * ease(0.35);
        S.max = S.max == null ? sc.max : S.max + (sc.max - S.max) * ease(0.35);
        sc.ticks.forEach((t, i) => grid.set('v' + t.value + (i ? '' : 'b'), { side: 0, value: t.value, label: t.label, base: !i }));
        const k = (bottom - top) / (S.max - S.min || 1);
        yOf = (s, v) => bottom - (v - S.min) * k;
      }

      // Room for the axis labels on the right, which glides too when it changes.
      let gutter = 0;
      for (const g of grid.values()) if (g.label) gutter = Math.max(gutter, measure(g.label));
      const right0 = Math.max(40, W - Math.ceil(gutter) - 12);
      S.right = S.right == null ? right0 : S.right + (right0 - S.right) * ease(0.3);
      const right = S.right;
      const xOf = (n) => ((n - lo) / span) * right;

      // Grid lines fade in and out by value, and slide with the axis.
      const ga = ease(0.22);
      for (const [key, g] of grid)
        if (!S.grid.has(key)) {
          const node = document.createElementNS(NS, 'g');
          const line = document.createElementNS(NS, 'line');
          line.setAttribute('class', g.base ? 'chart__base' : 'chart__grid');
          line.setAttribute('x1', '0');
          node.append(line);
          let text = null;
          if (g.label) {
            text = document.createElementNS(NS, 'text');
            text.setAttribute('class', 'chart__tick');
            text.setAttribute('text-anchor', 'end');
            text.textContent = g.label;
            node.append(text);
          }
          d.grid.append(node);
          S.grid.set(key, { ...g, node, line, text, o: gridReady ? 0 : 1 });
        }
      gridReady = true;
      for (const [key, g] of S.grid) {
        if (key === 'el') continue;
        const on = grid.has(key);
        g.o += ((on ? 1 : 0) - g.o) * ga;
        if (!on && g.o < 0.02) {
          g.node.remove();
          S.grid.delete(key);
          continue;
        }
        const y = g.side ? yOf(g.side > 0 ? 0 : 1, g.value) : yOf(0, g.value);
        g.node.setAttribute('opacity', g.o.toFixed(3));
        g.line.setAttribute('x2', f(right));
        g.line.setAttribute('y1', f(y));
        g.line.setAttribute('y2', f(y));
        if (g.text) {
          g.text.setAttribute('x', W);
          g.text.setAttribute('y', f(y + 4));
        }
      }
      if (d.zero) {
        d.zero.setAttribute('x2', f(right));
        d.zero.setAttribute('y1', f(zero));
        d.zero.setAttribute('y2', f(zero));
      }

      // The lines, and where each meets the head.
      const heads = [];
      for (let s = 0; s < V.length; s++) {
        const tn = S.show[s];
        const Y = (v) => yOf(s, v);
        let line = '',
          area = '',
          run = '',
          start = 0,
          prev = null,
          head = null;
        const close = () => {
          if (run && prev) area += run + 'L' + f(prev[0]) + ' ' + f(zero) + 'L' + f(start) + ' ' + f(zero) + 'Z';
          line += run;
          run = '';
          prev = null;
        };
        for (let n = j0; n <= jh; n++) {
          const v = at(s, n);
          if (!Number.isFinite(v)) {
            close();
            continue;
          }
          const x = xOf(n),
            y = Y(v);
          if (!prev) {
            run = 'M' + f(x) + ' ' + f(y);
            start = x;
          } else {
            const p = at(s, n - 1),
              dx = (x - prev[0]) / 3;
            run +=
              'C' + f(prev[0] + dx) + ' ' + f(Y(p + tn[n - 1 - first] / 3)) +
              ' ' + f(x - dx) + ' ' + f(Y(v - tn[n - first] / 3)) +
              ' ' + f(x) + ' ' + f(y);
          }
          prev = [x, y];
          head = { x, y, v };
        }
        // The part of the next segment the head has reached: the same cubic, cut at the head.
        const u = h - jh,
          next = at(s, jh + 1);
        if (prev && u > 1e-4 && jh + 1 < N && Number.isFinite(next)) {
          const p0 = at(s, jh),
            p1 = p0 + tn[jh - first] / 3,
            p2 = next - tn[jh + 1 - first] / 3,
            q1 = lerp(p0, p1, u),
            m = lerp(p1, p2, u),
            q2 = lerp(q1, m, u),
            q3 = lerp(q2, lerp(m, lerp(p2, next, u), u), u),
            x0 = xOf(jh),
            step = xOf(jh + 1) - x0;
          run +=
            'C' + f(x0 + (step * u) / 3) + ' ' + f(Y(q1)) +
            ' ' + f(x0 + (step * 2 * u) / 3) + ' ' + f(Y(q2)) +
            ' ' + f(x0 + step * u) + ' ' + f(Y(q3));
          prev = [x0 + step * u, Y(q3)];
          head = { x: prev[0], y: prev[1], v: q3 };
        } else if (!Number.isFinite(at(s, jh))) head = null;
        close();
        d['line' + s]?.setAttribute('d', line);
        d['glow' + s]?.setAttribute('d', line);
        d['area' + s]?.setAttribute('d', area);
        heads[s] = head;
      }

      // The head: a hairline at "now", a dot where each line meets it, and the series names.
      const headX = xOf(h);
      S.ho = (S.ho ?? 1) + ((S.hover == null ? 1 : 0) - (S.ho ?? 1)) * ease(0.12);
      d.now?.setAttribute('x', f(headX - 0.5));
      d.now?.setAttribute('y', top);
      d.now?.setAttribute('height', Math.max(0, bottom - top));
      d.now?.setAttribute('opacity', S.ho.toFixed(3));
      const tags = [];
      heads.forEach((p, s) => {
        const g = d['head' + s];
        if (!g) return;
        g.setAttribute('opacity', p ? S.ho.toFixed(3) : 0);
        if (p) g.setAttribute('transform', `translate(${f(p.x)} ${f(p.y)})`);
        if (p) tags.push({ s, y: cfg.mirror ? (s ? p.y + 17 : p.y - 9) : p.y - 9, w: measure(cfg.names[s], 500) });
      });
      if (cfg.mirror) {
        for (const t of tags) t.y = t.s ? clamp(t.y, zero + 14, bottom - 2) : clamp(t.y, top + 9, zero - 5);
      } else {
        tags.sort((p, q) => p.y - q.y);
        for (let i = 0; i < tags.length; i++) tags[i].y = Math.max(tags[i].y, i ? tags[i - 1].y + 15 : top + 9);
        for (let i = tags.length - 1; i >= 0; i--)
          tags[i].y = Math.min(tags[i].y, i < tags.length - 1 ? tags[i + 1].y - 15 : bottom - 4);
      }
      S.tagY ??= [];
      for (const t of tags) {
        const g = d['tag' + t.s];
        if (!g) continue;
        // Names glide after the line rather than shaking with every small wiggle.
        S.tagY[t.s] = S.tagY[t.s] == null ? t.y : S.tagY[t.s] + (t.y - S.tagY[t.s]) * ease(0.18);
        g.setAttribute('transform', `translate(${f(headX - 12)} ${f(S.tagY[t.s])})`);
        g.setAttribute('opacity', (clamp((headX - t.w - 30) / 40, 0, 1) * S.ho).toFixed(3));
        g.firstChild.setAttribute('cx', f(-t.w - 8));
      }
      for (let s = 0; s < V.length; s++) if (!tags.some((t) => t.s === s)) d['tag' + s]?.setAttribute('opacity', 0);

      // The highest point on screen, for download and upload. It fades out and back in when
      // a new peak takes over, and stays hidden near the head, where the dot already is.
      if (cfg.mirror)
        for (let s = 0; s < 2; s++) {
          const g = d['peak' + s];
          if (!g) continue;
          let best = null;
          for (let n = Math.ceil(lo); n <= jh; n++) if (at(s, n) > 0 && (best == null || at(s, n) >= at(s, best))) best = n;
          const pk = (S.peaks[s] ??= { n: null, o: 0 });
          const show = best != null && best <= jh - 3 && xOf(best) > 24 && S.hover == null;
          if (best !== pk.n) {
            pk.o = motion ? Math.max(0, pk.o - dt * 5) : 0;
            if (!pk.o) {
              pk.n = best;
              if (best != null) g.lastChild.textContent = tr('峰值') + ' ' + format(at(s, best), cfg.unit);
            }
          } else {
            const goal = show ? 1 : 0;
            pk.o = !motion ? goal : goal > pk.o ? Math.min(goal, pk.o + dt * 3) : Math.max(goal, pk.o - dt * 5);
          }
          if (pk.n == null || pk.n < first) {
            g.setAttribute('opacity', 0);
            continue;
          }
          const x = xOf(pk.n),
            y = yOf(s, at(s, pk.n)),
            w = measure(g.lastChild.textContent);
          g.setAttribute('opacity', pk.o.toFixed(3));
          g.setAttribute('transform', `translate(${f(x)} ${f(y)})`);
          g.lastChild.setAttribute('x', f(clamp(x, w / 2 + 2, right - w / 2 - 20) - x));
          g.lastChild.setAttribute('y', f(s ? Math.min(15, bottom + 4 - y) : Math.max(-8, top + 1 - y)));
        }

      // The time under each end.
      const tAt = (n) => {
        const i = clamp(n - first, 0, L - 1),
          i0 = Math.floor(i);
        return lerp(T[i0], T[Math.min(L - 1, i0 + 1)], i - i0);
      };
      const left = ago((now - tAt(lo)) / 1000),
        rightText = S.hover == null ? tr('现在') : ago((now - tAt(h)) / 1000);
      if (d.capL && d.capL.textContent !== left) d.capL.textContent = left;
      if (d.capR) {
        if (d.capR.textContent !== rightText) d.capR.textContent = rightText;
        d.capR.setAttribute('x', f(right));
      }
      d.clip?.setAttribute('width', f(right + 1));
      S.view = { lo, h, span, right, first, N };

      // The reading under the pointer.
      if (d.cursor) {
        const n = S.hover;
        const ok = n != null && n >= first && n < N;
        d.cursor.setAttribute('opacity', ok ? 1 : 0);
        if (ok) {
          const x = xOf(n);
          S.cx = S.cx == null || !motion ? x : S.cx + (x - S.cx) * ease(0.06);
          d.cursorLine.setAttribute('x1', f(S.cx));
          d.cursorLine.setAttribute('x2', f(S.cx));
          d.cursorLine.setAttribute('y1', top);
          d.cursorLine.setAttribute('y2', f(bottom));
          for (let s = 0; s < V.length; s++) {
            const c = d['mark' + s];
            if (!c) continue;
            const v = at(s, n);
            c.setAttribute('opacity', Number.isFinite(v) ? 1 : 0);
            if (Number.isFinite(v)) {
              c.setAttribute('cx', f(S.cx));
              c.setAttribute('cy', f(yOf(s, v)));
            }
          }
          if (d.tip) {
            d.tip.style.left = f(S.cx) + 'px';
            d.tip.dataset.side = S.cx > right / 2 ? 'left' : 'right';
          }
        } else S.cx = null;
      }
    };

    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (seen) frame(now);
    };
    raf = requestAnimationFrame(loop);
    frame(performance.now());
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, [W, H, S]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // Pointing: the nearest sample on screen. The slide pauses meanwhile and catches up after.
  const read = (e) => {
    clearTimeout(timer.current);
    const v = S.view;
    if (!v) return;
    const r = e.currentTarget.getBoundingClientRect(),
      n = Math.round(v.lo + (clamp(e.clientX - r.left, 0, v.right) / v.right) * v.span);
    setHover(clamp(n, Math.ceil(v.lo), Math.floor(v.h)));
  };
  const sample = (s, n) => S.v[s]?.[n - S.first];
  const when = (n) => ago((performance.now() - S.t[n - S.first]) / 1000);
  const shown = hover != null && hover >= S.first && hover < S.first + S.t.length;

  return (
    <div
      ref={box}
      className="chart__plot chart__plot--live"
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
      onFocus={() => setHover((n) => n ?? (S.view ? Math.floor(S.view.h) : null))}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return setHover(null);
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || !S.view) return;
        clearTimeout(timer.current);
        e.preventDefault();
        const v = S.view;
        setHover((n) => clamp((n ?? Math.floor(v.h)) + (e.key === 'ArrowLeft' ? -1 : 1), Math.ceil(v.lo), Math.floor(v.h)));
      }}
    >
      {W > 0 && H > 0 && (
        <svg width={W} height={H} aria-hidden="true" className={'live' + (mirror ? ' live--mirror' : '')}>
          <defs>
            {lines.map((_, s) => (
              <linearGradient
                key={s}
                id={uid + 'g' + s}
                x1="0"
                x2="0"
                y1={mirror && s ? 1 : 0}
                y2={mirror && s ? 0 : 1}
              >
                <stop offset="0" className={'live__stop-a series-' + s} />
                <stop offset="1" className={'live__stop-b series-' + s} />
              </linearGradient>
            ))}
            <linearGradient id={uid + 'fade'} gradientUnits="userSpaceOnUse" x1="0" x2="64" y1="0" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="1" stopColor="#fff" stopOpacity="1" />
            </linearGradient>
            <mask id={uid + 'm'} maskUnits="userSpaceOnUse" x="-20" y="-20" width={W + 40} height={H + 40}>
              <rect x="-20" y="-20" width={W + 40} height={H + 40} fill={`url(#${uid}fade)`} />
            </mask>
            <clipPath id={uid + 'c'}>
              <rect ref={ref('clip')} x="0" y="-20" width={W} height={H + 40} />
            </clipPath>
            <linearGradient id={uid + 'now'} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" className="live__now-edge" />
              <stop offset=".5" className="live__now-mid" />
              <stop offset="1" className="live__now-edge" />
            </linearGradient>
          </defs>
          <g ref={ref('grid')} />
          {mirror && <line ref={ref('zero')} className="live__zero" x1="0" />}
          <rect ref={ref('now')} className="live__now" width="1" fill={`url(#${uid}now)`} />
          <g clipPath={`url(#${uid}c)`} mask={`url(#${uid}m)`}>
            {lines.map((_, s) => (
              <g key={s} className={'series-' + s}>
                <path ref={ref('area' + s)} className="live__area" fill={`url(#${uid}g${s})`} />
                <path ref={ref('glow' + s)} className="live__glow" />
                <path ref={ref('line' + s)} className="live__line" />
              </g>
            ))}
          </g>
          {mirror &&
            lines.map((_, s) => (
              <g key={s} ref={ref('peak' + s)} className={'live__peak series-' + s} opacity="0">
                <circle r="3" />
                <text textAnchor="middle" />
              </g>
            ))}
          {lines.map((_, s) => (
            <g key={s} ref={ref('head' + s)} className={'live__head series-' + s} opacity="0">
              <circle className="live__halo" r="9" />
              <circle className="live__pulse" r="7" style={{ animationDelay: s * 0.35 + 's' }} />
              <circle className="live__dot" r="3.5" />
            </g>
          ))}
          {lines.map((l, s) => (
            <g key={s} ref={ref('tag' + s)} className={'live__tag series-' + s} opacity="0">
              <circle r="3" cy="-4" />
              <text textAnchor="end">{l.label}</text>
            </g>
          ))}
          <text ref={ref('capL')} className="chart__caption" x="0" y={H - 6} />
          <text ref={ref('capR')} className="chart__caption" y={H - 6} textAnchor="end" />
          <g ref={ref('cursor')} opacity="0">
            <line ref={ref('cursorLine')} className="chart__cursor" />
            {lines.map((_, s) => (
              <circle key={s} ref={ref('mark' + s)} className={'chart__mark line-' + s} r="3.5" />
            ))}
          </g>
        </svg>
      )}
      {shown && W > 0 && (
        <div ref={ref('tip')} className="chart__tip" data-side="right" style={{ left: S.cx ?? 0 }}>
          <span className="chart__when">{when(hover)}</span>
          {lines.map((l, s) => {
            const v = sample(s, hover);
            return (
              <span key={s} className="chart__row">
                <Swatch look={s} />
                {l.label}
                <b>{Number.isFinite(v) ? format(v, unit) : '—'}</b>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

// A rate whose digits change in place: only the characters that differ move, one step each,
// rising when the rate went up and falling when it went down, so a small change is one quiet
// swap of the last digit rather than a count through every value in between. Places are matched
// from the right, so the units digit stays the units digit when the number grows a place.
function Glyph({ ch, dir, fresh }) {
  const [list, setList] = useState(() => [{ ch, id: 0, still: fresh }]);
  const seq = useRef(0);
  useLayoutEffect(() => {
    setList((l) => {
      const cur = l[l.length - 1];
      return cur.ch === ch ? l : [{ ...cur, out: true }, { ch, id: ++seq.current }];
    });
  }, [ch]);
  return (
    <span className="odo" data-dir={dir}>
      {list.map((g) => (
        <span
          key={g.id}
          className="odo__d"
          data-in={!g.out && !g.still ? '' : undefined}
          data-out={g.out ? '' : undefined}
          aria-hidden={g.out || undefined}
          onAnimationEnd={g.out ? () => setList((l) => l.filter((x) => x.id !== g.id)) : undefined}
        >
          {g.ch}
        </span>
      ))}
    </span>
  );
}

export function RateTicker({ value = 0 }) {
  const v = Number.isFinite(value) ? value : 0;
  const last = useRef(v),
    dir = useRef('up'),
    mounted = useRef(false);
  if (v !== last.current) {
    dir.current = v > last.current ? 'up' : 'down';
    last.current = v;
  }
  useEffect(() => {
    mounted.current = true;
  }, []);
  const r = rate(v),
    chars = [...r.value];
  return (
    <>
      <b>
        {chars.map((c, i) => (
          <Glyph key={chars.length - i} ch={c} dir={dir.current} fresh={!mounted.current} />
        ))}
      </b>
      <span>
        <Glyph ch={r.unit} dir={dir.current} fresh={!mounted.current} />
      </span>
    </>
  );
}
