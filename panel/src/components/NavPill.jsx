import { useLayoutEffect, useRef } from 'react';

// The highlight behind the current item of a list, drawn once and moved, so choosing another
// item slides it there instead of switching one item off and another on. It sits as the first
// child of a positioned scroll box and finds `<item><mark>` inside it; `className` gives it its
// look. `at` is the current item's key: a change of `at` glides, anything else (rows arriving,
// the pane resizing) snaps. `mark` is how the current item says so, for lists that mark it
// another way (buttons use aria-pressed). An item inside `[data-collapsed]` counts as hidden.
//
// `stretch` makes it a drop of liquid glass. Each of its four edges hangs on a spring: the edge
// facing the move is stiff and leaves at once, the far edge is soft and trails, so the drop
// reaches out, runs, and gathers itself in where it lands, a little squashed, then settles.
// It never stretches past a few items' length, so a long jump is a drop running, not a bar
// thrown across the row; while long it thins, while squashed it bulges. A second choice mid-run
// carries its speed into the new run instead of starting over.
//
// `lens`: the items the drop runs over get `--lens` (0–1), rising as it passes and easing back
// after, so the list ripples in its wake. CSS decides what an item does with it.
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const LEAD = { k: 460, z: 0.66 }; // quick, with a small overshoot: the drop lands, then gives
const TRAIL = { k: 190, z: 0.9 };
const EVEN = { k: 320, z: 0.86 };
const EDGES = ['l', 'r', 't', 'b'];

export function NavPill({ at, layout, item = '.nav__item', mark = '[aria-current]', className = 'nav__pill', stretch = false, lens = false }) {
  const ref = useRef(null);
  const last = useRef({ at: null, box: '' });
  // The drop: where each edge is (p), how fast it moves (v), where it is headed (goal), and how
  // stiffly it follows (spring). `rest` is the item's own size, which the stretch is measured against.
  const drop = useRef(null);

  useLayoutEffect(() => {
    const pill = ref.current;
    const box = pill?.parentElement;
    if (!box) return undefined;

    const draw = (p, rest) => {
      // Thin while long along the run, a little fuller while squashed, about the middle of the
      // other axis. A wide item thins less than a chip: it would read as shrinking, not stretching.
      let { l, r, t, b } = p;
      if (rest) {
        // Measured against the item it left and the one it is going to: between their lengths
        // the drop is at rest, so neither the start nor the landing jumps.
        const span = rest.axis === 'x' ? r - l : b - t;
        const length = rest.axis === 'x' ? rest.w : rest.h;
        const long = Math.max(length, rest.len0), short = Math.min(length, rest.len0);
        const along = span > long ? span / long : span < short ? span / short : 1;
        const across = rest.axis === 'x' ? rest.h : rest.w;
        const give = Math.min(1, (2 * length) / across);
        const f = 1 + (clamp(along ** -0.3, 0.78, 1.12) - 1) * give;
        if (rest.axis === 'x') {
          const mid = (t + b) / 2, half = ((b - t) / 2) * f;
          t = mid - half; b = mid + half;
        } else {
          const mid = (l + r) / 2, half = ((r - l) / 2) * f;
          l = mid - half; r = mid + half;
        }
      }
      pill.style.transform = `translate(${l}px, ${t}px)`;
      pill.style.width = `${Math.max(0, r - l)}px`;
      pill.style.height = `${Math.max(0, b - t)}px`;
    };

    const items = () => (lens ? [...box.querySelectorAll(item)] : []);
    const unlens = (d) => {
      d?.lensed?.forEach((v, el) => el.style.removeProperty('--lens'));
      if (d) d.lensed = new Map();
    };

    const stop = () => {
      const d = drop.current;
      if (!d) return;
      cancelAnimationFrame(d.raf);
      d.raf = 0;
      unlens(d);
    };

    const hide = () => {
      stop();
      pill.getAnimations?.().forEach(a => a.cancel());
      pill.classList.add('glide--still');
      pill.style.opacity = '0';
      last.current = { at: null, box: '' };
      drop.current = null;
    };

    // One frame of the drop. Small fixed steps keep the springs steady whatever the frame rate.
    const frame = (now) => {
      const d = drop.current;
      const dt = Math.min(now - d.time, 40) / 1000;
      d.time = now;
      for (let left = dt; left > 0; left -= 0.008) {
        const h = Math.min(0.008, left);
        for (const e of EDGES) {
          const { k, z } = d.spring[e];
          d.v[e] += (k * (d.goal[e] - d.p[e]) - 2 * z * Math.sqrt(k) * d.v[e]) * h;
          d.p[e] += d.v[e] * h;
        }
        // One drop, not two ends: the trailing edge is dragged along once the drop is as long
        // as it may get, and the two edges never cross.
        const [lo, hi, len] = d.rest.axis === 'x' ? ['l', 'r', d.rest.w] : ['t', 'b', d.rest.h];
        const most = Math.max(len, d.rest.len0) + d.reach, least = Math.min(len, d.rest.len0) * 0.55;
        const span = d.p[hi] - d.p[lo];
        if (span > most || span < least) {
          const keep = span > most ? most : least;
          const lead = d.lead === lo ? lo : hi, tail = lead === lo ? hi : lo;
          d.p[tail] = d.p[lead] + (tail === hi ? keep : -keep);
          d.v[tail] = d.v[lead];
        }
      }
      draw(d.p, d.rest);

      // The ripple: an item's lens follows how much of it the drop covers, times how fast the
      // drop is going; it rises at once and eases back over ~140ms.
      let rippling = false;
      if (lens) {
        const axis = d.rest.axis;
        const [a0, a1] = axis === 'x' ? [d.p.l, d.p.r] : [d.p.t, d.p.b];
        const speed = Math.abs(axis === 'x' ? d.v.l + d.v.r : d.v.t + d.v.b) / 2;
        const energy = clamp(speed / 900, 0, 1);
        const fall = 1 - Math.exp(-dt / 0.14);
        for (const it of d.items) {
          const cover = clamp((Math.min(a1, it.b) - Math.max(a0, it.a)) / (it.b - it.a), 0, 1);
          const want = cover * energy;
          const was = d.lensed.get(it.el) || { v: 0, shown: 0 };
          const next = want > was.v ? want : was.v + (want - was.v) * fall;
          if (next < 0.01) {
            if (was.v) { it.el.style.removeProperty('--lens'); d.lensed.delete(it.el); }
            continue;
          }
          rippling = true;
          let shown = was.shown;
          if (Math.abs(next - shown) > 0.004) it.el.style.setProperty('--lens', (shown = next).toFixed(3));
          d.lensed.set(it.el, { v: next, shown });
        }
      }

      const moving = EDGES.some(e => Math.abs(d.goal[e] - d.p[e]) > 0.25 || Math.abs(d.v[e]) > 6);
      if (moving || rippling) {
        d.raf = requestAnimationFrame(frame);
        return;
      }
      d.raf = 0;
      d.p = { ...d.goal };
      d.v = { l: 0, r: 0, t: 0, b: 0 };
      draw(d.p);
      unlens(d);
    };

    // Which edge leads on each axis: the one facing the move. An axis the drop isn't travelling
    // along (only resizing) moves both edges evenly.
    const aim = (d, fresh) => {
      const dx = (d.goal.l + d.goal.r - d.p.l - d.p.r) / 2;
      const dy = (d.goal.t + d.goal.b - d.p.t - d.p.b) / 2;
      const axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      // The length it set out with; a new choice mid-run keeps it, unless the run turns a corner.
      if (fresh || axis !== d.rest.axis || d.rest.len0 == null) d.rest.len0 = axis === 'x' ? d.p.r - d.p.l : d.p.b - d.p.t;
      d.rest.axis = axis;
      const pick = (dist, lo, hi) => {
        if (Math.abs(dist) < 0.5) { d.spring[lo] = EVEN; d.spring[hi] = EVEN; return null; }
        d.spring[dist > 0 ? hi : lo] = LEAD;
        d.spring[dist > 0 ? lo : hi] = TRAIL;
        return dist > 0 ? hi : lo;
      };
      const lx = pick(dx, 'l', 'r'), ly = pick(dy, 't', 'b');
      d.lead = d.rest.axis === 'x' ? lx : ly;
      const len = d.rest.axis === 'x' ? d.rest.w : d.rest.h;
      d.reach = clamp(len * 2.4, 72, 240);
      // Where each item lies along the run, for the ripple.
      d.items = items().map(el => {
        let a = 0;
        for (let e = el; e && e !== box; e = e.offsetParent) a += d.rest.axis === 'x' ? e.offsetLeft : e.offsetTop;
        return { el, a, b: a + (d.rest.axis === 'x' ? el.offsetWidth : el.offsetHeight) };
      }).filter(it => it.b > it.a);
    };

    const place = glide => {
      const el = box.querySelector(`${item}${mark}`);
      if (!el || el.closest('[data-collapsed]')) return hide();
      // Offsets, not client rects: the item scales a little while pressed, and a rect taken then
      // would differ from the next one and read as a move.
      let x = 0;
      let y = 0;
      for (let e = el; e && e !== box; e = e.offsetParent) {
        x += e.offsetLeft;
        y += e.offsetTop;
      }
      // Layout size, unrounded (rows wrap to fractional heights) and untouched by the press scale.
      const cs = getComputedStyle(el);
      const w = parseFloat(cs.width);
      const h = parseFloat(cs.height);
      const key = `${x},${y},${w},${h}`;
      // Re-renders and resize reports that leave the item where it was must not touch the pill:
      // marking it still mid-glide would cut the glide short.
      if (key === last.current.box) return;
      const moving = glide && last.current.at !== null;
      const goal = { l: x, r: x + w, t: y, b: y + h };
      pill.style.opacity = '1';
      last.current = { at, box: key };

      if (!stretch) {
        pill.classList.toggle('glide--still', !moving);
        draw(goal);
        return;
      }
      pill.classList.add('glide--still');
      const d = drop.current;
      // Mid-run, the drop is only given somewhere new to go: a group folding open under it
      // (the sidebar) moves the target every frame, and the springs follow.
      if (d?.raf) {
        d.goal = goal;
        d.rest.w = w;
        d.rest.h = h;
        if (glide) aim(d);
        return;
      }
      if (!moving || !d || reduced() || typeof requestAnimationFrame !== 'function') {
        stop();
        drop.current = { p: goal, v: { l: 0, r: 0, t: 0, b: 0 }, goal, rest: { w, h, axis: 'x', len0: null }, spring: {}, raf: 0, lensed: new Map() };
        draw(goal);
        return;
      }
      d.goal = goal;
      d.rest = { w, h, axis: 'x', len0: null };
      aim(d, true);
      d.time = performance.now();
      d.raf = requestAnimationFrame(frame);
    };

    place(last.current.at !== at);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    for (const child of box.children) if (child !== pill) ro.observe(child);
    return () => {
      ro.disconnect();
    };
  }, [at, layout, item, mark, stretch, lens]);

  // Stop the run only when the pill goes away; a new `at` takes the run over where it is.
  useLayoutEffect(() => () => {
    const d = drop.current;
    if (d?.raf) cancelAnimationFrame(d.raf);
    d?.lensed?.forEach((v, el) => el.style.removeProperty('--lens'));
  }, []);

  return <div ref={ref} className={`glide glide--still ${className}`} aria-hidden="true" />;
}
