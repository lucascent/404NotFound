// What signing in (arrival.js) and signing out (departure.js) share: one glide, one frost, one way
// for content to come in. Each plays on a copy of the page that is going ("ghost", as in
// ui/dissolve.js), laid over the page that is coming, whose surfaces are held clear until the
// glide lets them through (arrival.css).

export const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
export const GLIDE_EASE = [0.66, 0, 0.2, 1];
export const GLIDE_CSS = `cubic-bezier(${GLIDE_EASE.join(', ')})`;

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const mix = (a, b, p) => a + (b - a) * p;
export const box = (el) => el.getBoundingClientRect();
export const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
// The text itself, not the block holding it: the sign-in clock's block is as wide as its column.
export const inkBox = (el) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  return r.width ? r : box(el);
};

export function bezier([x1, y1, x2, y2]) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t;
  const Y = (t) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) {
      const e = X(t) - x;
      if (Math.abs(e) < 1e-5) break;
      if (e > 0) hi = t;
      else lo = t;
      t = (lo + hi) / 2;
    }
    return Y(t);
  };
}
export const glideEase = bezier(GLIDE_EASE);

export const lerpRect = (a, b, p) => {
  const left = mix(a.left, b.left, p), top = mix(a.top, b.top, p);
  const width = mix(a.width, b.width, p), height = mix(a.height, b.height, p);
  return { left, top, width, height, right: left + width, bottom: top + height };
};

// Content arriving, a few px behind where it settles. `translate`, not `transform`, so whatever
// places itself by transform (the nav pill) stays where it is.
export function riseIn(els, { from, delay = 0, step = 30, max = 14, duration = 560 }) {
  els.slice(0, max + 1).forEach((el, i) => {
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(
      [
        { opacity: 0, translate: `${from.x}px ${from.y}px` },
        { opacity: 1, translate: '0 0' },
      ],
      { duration, delay: delay + Math.min(i, max) * step, easing: SETTLE, fill: 'backwards' },
    );
  });
}

// Content going: it lifts a little and blurs away, one after another.
export function meltAway(els, { delay = 0, step = 34, duration = 380, lift = -10 } = {}) {
  els.forEach((el, i) =>
    el.animate(
      [
        { opacity: 1, transform: 'none', filter: 'blur(0)' },
        { opacity: 0, transform: `translateY(${lift}px)`, filter: 'blur(6px)' },
      ],
      { duration, delay: delay + i * step, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'forwards' },
    ),
  );
}

// Glass fades by its own --presence, never by opacity on something holding it, which would cut it
// off from the picture.
export const fadeGlass = (el, { dy = 0, delay = 0, duration = 420, to = 0 } = {}) =>
  el?.animate(
    [
      { '--presence': to ? 0 : 1, transform: to ? `translateY(${dy}px)` : 'none' },
      { '--presence': to, transform: to ? 'none' : `translateY(${dy}px)` },
    ],
    { duration, delay, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: to ? 'backwards' : 'forwards' },
  );

export const contentOf = (glass) => {
  const parts = glass.querySelectorAll(':scope > .tile__head, :scope > .tile__body > *');
  return parts.length ? [...parts] : [...glass.children].filter((el) => !el.classList.contains('glass__body'));
};

// Show a surface of the coming page in the very frame its copy goes, with no fade between them;
// it gets its own fade back a moment later, for whatever it does next.
export function showNow(el) {
  el.style.transition = 'none';
  el.dataset.landed = '';
  getComputedStyle(el).getPropertyValue('--presence');
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = ''; }));
}

// The overlay the going page's copy is laid in, with the frost drawn between that copy and the
// gliding card.
export function makeOverlay(className) {
  const overlay = document.createElement('div');
  overlay.className = `arrival ${className}`;
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;
  const canvas = document.createElement('canvas');
  canvas.className = 'arrival__dust';
  return { overlay, canvas };
}

// Lift the card out of its page's copy, leaving a hole the same size in the same grid cell so
// nothing else moves, and place it over the copy where it was. `live`: the card on the page.
export function liftCard(card, from, live) {
  const hold = document.createElement('div');
  hold.className = 'arrival__hold';
  const cs = getComputedStyle(live);
  Object.assign(hold.style, {
    width: `${from.width}px`,
    height: `${from.height}px`,
    gridColumn: `${cs.gridColumnStart} / ${cs.gridColumnEnd}`,
    gridRow: `${cs.gridRowStart} / ${cs.gridRowEnd}`,
    justifySelf: cs.justifySelf,
    alignSelf: cs.alignSelf,
  });
  card.replaceWith(hold);
  card.removeAttribute('data-glare');
  card.classList.add('arrival__card');
  const place = (r, lean, rad) =>
    Object.assign(card.style, {
      left: `${r.left.toFixed(2)}px`,
      top: `${r.top.toFixed(2)}px`,
      width: `${r.width.toFixed(2)}px`,
      height: `${r.height.toFixed(2)}px`,
      borderRadius: `${rad.toFixed(2)}px`,
      rotate: `${lean.toFixed(3)}deg`,
    });
  return place;
}

// Frost: grains of the glass, drawn in two tones (the surface's ink, so they read against the
// picture, and a pale frost). A grain may be pulled towards a moving card and taken in by it.
export function frost(canvas, ink) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const tones = [`rgb(${ink.split(/\s+/).join(',')})`, 'rgb(238, 242, 250)'];
  const grains = [];

  const add = (x, y, vx, vy, pulled = false) =>
    grains.push({
      x, y, vx, vy, pulled,
      size: rand(0.8, 2.3),
      life: pulled ? rand(0.8, 1.3) : rand(0.55, 1.15),
      age: 0,
      alpha: rand(0.4, 0.9),
      tone: Math.random() < 0.4 ? 0 : 1,
      seed: rand(0, 6.28),
    });

  // Shed from the back edges of a card moving at v, weighted by how squarely each faces away.
  function shed(r, v, dt, rad) {
    if (Math.hypot(v.x, v.y) < 30) return;
    const wx = Math.abs(v.x) * r.height, wy = Math.abs(v.y) * r.width;
    const due = (dt * (wx + wy)) / 520;
    const count = Math.min(90, Math.floor(due) + (Math.random() < due % 1 ? 1 : 0));
    for (let i = 0; i < count; i++) {
      let x, y;
      if (Math.random() * (wx + wy) < wx) {
        x = v.x < 0 ? r.right : r.left;
        y = rand(r.top + rad * 0.6, r.bottom - rad * 0.6);
      } else {
        y = v.y < 0 ? r.bottom : r.top;
        x = rand(r.left + rad * 0.6, r.right - rad * 0.6);
      }
      const k = rand(0.06, 0.3);
      add(x + rand(-3, 3), y + rand(-3, 3), v.x * k + rand(-24, 24), v.y * k + rand(-30, 14));
    }
  }

  // Advance and draw. `into`: the rect of the card that pulled grains fly into.
  function step(dt, into) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let tone = 0; tone < 2; tone++) {
      ctx.fillStyle = tones[tone];
      for (const g of grains) {
        if (g.tone !== tone) continue;
        const k = 1 - g.age / g.life;
        ctx.globalAlpha = g.alpha * k * k;
        const s = g.size * (0.6 + 0.4 * k);
        ctx.fillRect(g.x, g.y, s, s);
      }
    }
    ctx.globalAlpha = 1;
    const c = into && center(into);
    for (let i = grains.length - 1; i >= 0; i--) {
      const g = grains[i];
      g.age += dt;
      if (g.pulled && c) {
        // Drawn in, faster the further it is; once inside the card it is taken in quickly.
        g.vx += (c.x - g.x) * 7 * dt;
        g.vy += (c.y - g.y) * 7 * dt;
        g.vx *= 1 - 2.2 * dt;
        g.vy *= 1 - 2.2 * dt;
        if (g.x > into.left && g.x < into.right && g.y > into.top && g.y < into.bottom) g.age += dt * 2.5;
      } else {
        g.vy -= 26 * dt;
        g.vx *= 1 - 1.6 * dt;
        g.vy *= 1 - 1.2 * dt;
      }
      g.vx += Math.sin(g.age * 5 + g.seed) * 50 * dt;
      g.vy += Math.cos(g.age * 4 + g.seed) * 36 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      if (g.age >= g.life) {
        grains[i] = grains.at(-1);
        grains.pop();
      }
    }
  }

  return { add, shed, step, get count() { return grains.length; } };
}
