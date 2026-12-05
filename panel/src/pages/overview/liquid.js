// The liquid in the 处理器 tile's core tubes (parts.jsx Cores), drawn frame by frame.
//
// A reading arrives every few seconds; between readings the liquid keeps moving so the tile never
// looks frozen or jumps. Each tube's level glides to its new reading on a spring that overshoots
// a touch and settles, and the jolt makes the surface slosh before it calms back to a ripple. The
// ripple runs faster on a busier core, a busy core fizzes with a few bubbles, and the colour warms
// from the accent to amber to red. The percentage under each tube counts to the new reading in
// the same frames.
//
// It draws only while the tile is on screen and the page is visible. With reduced motion the
// surface lies flat and each reading is shown at once.

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v) => Math.min(1, Math.max(0, v));
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// The spring that carries a level to its reading: arrives in about a second, overshoots once.
// (Critical damping would be 2√K ≈ 11.)
const K = 30;
const C = 7.5;
// Colour steps, each with a little hysteresis so a core sitting on a line doesn't flicker.
const WARM = 0.65;
const HOT = 0.88;
const GAP = 0.04;
const BUBBLES = 3;

function toneOf(goal, was) {
  const up = goal >= HOT ? 'hot' : goal >= WARM ? 'warm' : '';
  if (was === 'hot' && up !== 'hot') return goal >= HOT - GAP ? 'hot' : goal >= WARM ? 'warm' : '';
  if (was === 'warm' && up === '') return goal >= WARM - GAP ? 'warm' : '';
  return up;
}

// `list`: the <ol> of tubes; `goals()`: the current readings, one share (0–1, or null) per core.
// Returns `wake` (call after a new reading) and `stop`.
export function pour(list, goals) {
  if (!list) return { wake() {}, stop() {} };
  const first = goals();
  const tubes = [...list.querySelectorAll('.ov-core')].map((li, i) => {
    const start = finite(first[i]) ? clamp(first[i]) : 0;
    return {
      li,
      svg: li.querySelector('svg'),
      liquid: li.querySelector('.ov-core__liquid'),
      surface: li.querySelector('.ov-core__surface'),
      bubbles: [...li.querySelectorAll('.ov-core__bubbles circle')].map((el, b) => ({
        el,
        x: (b + 0.5) / BUBBLES,
        y: (b * 0.37 + i * 0.21) % 1,
        r: 0.9 + ((b + i) % 3) * 0.35,
      })),
      value: li.querySelector('.ov-core__value'),
      level: start,
      vel: 0,
      shown: start,
      slosh: 0,
      phase: i * 2.1,
      w: 0,
      h: 0,
      tone: null,
      text: null,
    };
  });
  const byTube = new Map(tubes.map((t) => [t.li.querySelector('.ov-core__tube'), t]));

  let frame = 0;
  let last = 0;
  let seen = true;
  let stopped = false;

  function draw(t, still) {
    const { w, h } = t;
    if (!w || !h) return;
    // Never quite empty: an idle core keeps a thin layer at the bottom.
    const fill = 0.04 + Math.min(1.02, Math.max(0, t.level)) * 0.96;
    const y0 = h * (1 - fill);
    // A slow swell and a quicker chop; smaller in a thin layer and in a narrow tube.
    const amp = still ? 0 : (0.7 + t.slosh * 3.6) * Math.min(1, fill * 5) * Math.min(1, w / 32);
    const n = Math.max(8, Math.round(w / 2.5));
    let top = '';
    for (let k = 0; k <= n; k++) {
      const x = (w * k) / n;
      const u = (k / n) * Math.PI * 2;
      const y = y0 + amp * Math.sin(u * 0.9 + t.phase) + amp * 0.45 * Math.sin(u * 2.1 - t.phase * 1.6);
      top += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(2);
    }
    t.liquid.setAttribute('d', `${top}L${w} ${h + 1}L0 ${h + 1}Z`);
    t.surface.setAttribute('d', top);
    return y0;
  }

  // Bubbles rise from the bottom to the surface, fewer and slower on a quieter core, and none
  // below a third.
  function fizz(t, goal, y0, dt, still) {
    const count = still ? 0 : goal < 0.33 ? 0 : goal < 0.6 ? 1 : goal < 0.8 ? 2 : 3;
    t.bubbles.forEach((b, i) => {
      if (i >= count || !t.w || !t.h) {
        b.el.setAttribute('opacity', '0');
        return;
      }
      const depth = t.h - y0;
      b.y += dt * (0.25 + goal * 0.55) * (1 + i * 0.18);
      if (b.y >= 1) b.y -= 1;
      const cy = t.h - 3 - b.y * Math.max(0, depth - 6);
      const cx = t.w * (0.22 + b.x * 0.56) + Math.sin(b.y * 9 + i) * 1.6;
      b.el.setAttribute('cx', cx.toFixed(1));
      b.el.setAttribute('cy', cy.toFixed(1));
      b.el.setAttribute('r', b.r.toFixed(2));
      // Fade in off the bottom and out at the surface.
      b.el.setAttribute('opacity', (Math.min(1, b.y * 5, (1 - b.y) * 4) * 0.7).toFixed(2));
    });
  }

  function step(now) {
    frame = 0;
    if (stopped) return;
    const dt = last ? Math.min(0.064, (now - last) / 1000) : 1 / 60;
    last = now;
    const still = calm();
    const want = goals();
    tubes.forEach((t, i) => {
      const known = finite(want[i]);
      const goal = known ? clamp(want[i]) : 0;
      if (still) {
        t.level = goal;
        t.vel = 0;
        t.shown = goal;
        t.slosh = 0;
      } else {
        t.vel += (K * (goal - t.level) - C * t.vel) * dt;
        t.level += t.vel * dt;
        t.slosh = Math.max(t.slosh * Math.exp(-1.8 * dt), Math.min(1, Math.abs(t.vel) * 1.6));
        t.phase += dt * (1.3 + goal * 4.6);
        t.shown += (goal - t.shown) * (1 - Math.exp(-5 * dt));
      }
      const tone = toneOf(goal, t.tone);
      if (tone !== t.tone) {
        t.tone = tone;
        if (tone) t.li.dataset.tone = tone;
        else delete t.li.dataset.tone;
      }
      const y0 = draw(t, still);
      if (y0 != null) fizz(t, goal, y0, dt, still);
      const text = known ? Math.round(clamp(t.shown) * 100) + '%' : '—';
      if (text !== t.text) t.value.textContent = t.text = text;
    });
    // With reduced motion there is nothing to animate until the next reading.
    if (!still) wake();
  }

  function wake() {
    if (stopped || frame || !seen || document.hidden) return;
    frame = requestAnimationFrame(step);
  }

  const sizes = new ResizeObserver((entries) => {
    for (const e of entries) {
      const t = byTube.get(e.target);
      if (!t) continue;
      t.w = e.contentRect.width;
      t.h = e.contentRect.height;
      t.svg.setAttribute('viewBox', `0 0 ${t.w} ${t.h}`);
    }
    wake();
  });
  byTube.forEach((_, el) => el && sizes.observe(el));
  const view = new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    last = 0;
    wake();
  });
  view.observe(list);
  const onVisible = () => {
    last = 0;
    wake();
  };
  document.addEventListener('visibilitychange', onVisible);
  wake();

  return {
    wake,
    stop() {
      stopped = true;
      if (frame) cancelAnimationFrame(frame);
      sizes.disconnect();
      view.disconnect();
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
