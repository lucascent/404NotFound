// The settings search (SettingsSearch.jsx) in motion.
//
// Opening: the search pill in the page header lifts off and grows into the palette. A copy of
// its glass flies on a spring from the pill to where the palette sits, rounding off from a
// capsule into the palette's corners, and the lens rides along from the pill to the front of the
// search bar. The palette's bar, list and footer rise in over the copy as it nears its size; once
// it has landed the two cross-fade on --presence (never opacity, which would cut the glass off
// the picture). The field has focus from the first frame, so nothing typed early is lost.
//
// Closing (esc, outside, a result chosen, ⌘K again): the reverse. The content fades, the glass
// gathers itself back into the pill and the pill is there again as it lands. A change of mind
// mid-flight turns the same copy round from wherever it is, keeping its speed.
//
// Typing: the results reflow instead of being swapped. Rows still in the list glide from where
// they were to where they are now, new ones rise in a beat after one another, and those gone fade
// where they stood. The palette eases to its new height. (What is typed rises in letter by
// letter: components/controls.jsx Mirror.)
//
// Reduced motion, or no pill on screen to fly from: search.css's short fade instead.

const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const OUT = { k: 300, z: 0.78 }; // out of the pill: quick, overshooting its size by a hair
const HOME = { k: 360, z: 1 }; // back in: a capsule never shrinks past itself
const LONGEST = 1100; // ms: whatever is still flying by then lands
const FADE = 180; // ms: the copy and the real glass cross-fade
const HOLD = { duration: 1e7, fill: 'both', id: 'search-hold' };
const TAG = 'search-flight';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const boxOf = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const presenceOf = (el) => {
  const v = parseFloat(getComputedStyle(el).getPropertyValue('--presence'));
  return Number.isNaN(v) ? 1 : v;
};
const radiusOf = (el, box) => Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, box.h / 2, box.w / 2);
const content = (glass) => [...glass.children].filter((el) => !el.classList.contains('glass__body'));
const lensIn = (host) => host.querySelector(':scope > svg, :scope > .search__bar > svg');
const rgb = (s) => {
  const [r = 0, g = 0, b = 0, a = 1] = (s.match(/[\d.]+/g) || []).map(Number);
  return [r, g, b, a];
};
// The lens of a pill or a palette, from the top left of its glass. Where the bar is laid out, not
// where it is drawn: it may be rising in, and the copy must land where it will come to rest.
function lensAt(host) {
  const lens = lensIn(host);
  const holder = lens.parentElement;
  const h = holder.getBoundingClientRect(),
    r = lens.getBoundingClientRect();
  const [dx, dy] = holder === host ? [0, 0] : [holder.offsetLeft, holder.offsetTop];
  return { x: r.left - h.left + dx, y: r.top - h.top + dy, s: r.width, c: rgb(getComputedStyle(lens).color) };
}

// Somewhere to fly from or to: drawn, and on screen.
export function reachable(el) {
  if (!el?.isConnected || calm()) return false;
  const r = el.getBoundingClientRect();
  return (
    r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth &&
    getComputedStyle(el).visibility !== 'hidden'
  );
}

let flight = null; // the copy of the glass between the pill and the palette
let pillHold = null; // the pill is out of sight while it is the palette

// A bare copy of a piece of glass: its material and its frost, with only the lens on it.
function launch(source, glass) {
  const el = document.createElement('div');
  el.className = [...source.classList].filter((c) => c === 'glass' || c.startsWith('glass--')).join(' ') + ' search-flier';
  el.style.cssText = source.style.cssText;
  for (const { name, value } of source.attributes) if (name.startsWith('data-')) el.setAttribute(name, value);
  el.setAttribute('aria-hidden', 'true');
  el.append(source.querySelector(':scope > .glass__body').cloneNode(true));
  const lens = lensIn(source).cloneNode(true);
  Object.assign(lens.style, { position: 'absolute', left: '0', top: '0', display: 'block' });
  el.append(lens);
  // Under the palette, which shows nothing of its own glass until the copy lands, so the
  // palette's content rises in over the copy.
  glass.parentElement.insertBefore(el, glass);
  const box = boxOf(source);
  const lensNow = lensAt(source);
  return { el, lens, box, vel: { x: 0, y: 0, w: 0, h: 0 }, radius: radiusOf(source, box), lensNow, raf: 0, timer: 0, guard: 0 };
}

// Point the copy at a new goal from wherever it is now, keeping its speed.
function aim(f, { goal, radius, lens, spring, land }) {
  clearTimeout(f.guard);
  cancelAnimationFrame(f.raf);
  Object.assign(f, { from: { ...f.box }, radiusFrom: f.radius, lensFrom: f.lensNow, goal, radiusTo: radius, lensTo: lens, spring, land });
  draw(f, goal()); // in place before the first frame
  let last = null,
    start = null;
  const frame = (now) => {
    if (last == null) last = start = now;
    const dt = Math.min(now - last, 34) / 1000;
    last = now;
    const to = f.goal();
    const { k, z } = f.spring;
    const c = 2 * z * Math.sqrt(k);
    let still = true;
    for (const key of ['x', 'y', 'w', 'h']) {
      f.vel[key] += (k * (to[key] - f.box[key]) - c * f.vel[key]) * dt;
      f.box[key] += f.vel[key] * dt;
      if (Math.abs(to[key] - f.box[key]) > 1.5 || Math.abs(f.vel[key]) > 30) still = false;
    }
    if (still || now - start > LONGEST) {
      f.box = { ...to };
      draw(f, to);
      return touchdown(f);
    }
    draw(f, to);
    f.raf = requestAnimationFrame(frame);
  };
  f.raf = requestAnimationFrame(frame);
  // A tab in the background draws no frames: land anyway, so the palette can go.
  f.guard = setTimeout(() => f.raf && touchdown(f), LONGEST + 400);
}

function touchdown(f) {
  cancelAnimationFrame(f.raf);
  clearTimeout(f.guard);
  f.raf = 0;
  f.land();
}

function draw(f, to) {
  const b = f.box;
  // How far along: by whichever side changes most, so a jump in place still reads as one.
  const axis = Math.abs(to.h - f.from.h) >= Math.abs(to.w - f.from.w) ? 'h' : 'w';
  const p = clamp01((b[axis] - f.from[axis]) / (to[axis] - f.from[axis] || 1));
  f.radius = Math.min(lerp(f.radiusFrom, f.radiusTo, p), b.h / 2, b.w / 2);
  Object.assign(f.el.style, {
    left: b.x + 'px',
    top: b.y + 'px',
    width: Math.max(0, b.w) + 'px',
    height: Math.max(0, b.h) + 'px',
    borderRadius: Math.max(0, f.radius) + 'px',
  });
  const a = f.lensFrom,
    z = f.lensTo;
  const l = { x: lerp(a.x, z.x, p), y: lerp(a.y, z.y, p), s: lerp(a.s, z.s, p), c: a.c.map((v, i) => lerp(v, z.c[i], p)) };
  f.lensNow = l;
  Object.assign(f.lens.style, {
    width: l.s + 'px',
    height: l.s + 'px',
    transform: `translate(${l.x}px, ${l.y}px)`,
    color: `rgb(${l.c[0]} ${l.c[1]} ${l.c[2]} / ${l.c[3]})`,
  });
  // The palette's content is seen only inside the copy, never hanging past its edges.
  if (f.clip) {
    const g = f.clip.getBoundingClientRect();
    const cut = [b.y - g.top, g.right - b.x - b.w, g.bottom - b.y - b.h, b.x - g.left].map((v) => Math.max(0, v) + 'px');
    f.clip.style.clipPath = `inset(${cut.join(' ')} round ${Math.max(0, f.radius)}px)`;
  }
}
const unclip = (f) => {
  f.clip?.style.removeProperty('clip-path');
  f.clip = null;
};

// The copy that has landed and is cross-fading: done with at once.
function settleNow() {
  const f = flight;
  if (!f || f.raf) return;
  clearTimeout(f.timer);
  f.finish?.();
  f.el.remove();
  flight = null;
}

const hold = (el) => {
  el.getAnimations().forEach((a) => a.id === HOLD.id && a.cancel());
  return el.animate({ '--presence': [0, 0] }, HOLD);
};
// One lens only: the palette's own stays out of sight while the copy's travels, and takes over
// where the copy's lands on it.
const lensHold = (glass) => {
  const own = lensIn(glass);
  own.getAnimations().forEach((a) => a.id === HOLD.id && a.cancel());
  own.animate({ opacity: [0, 0] }, HOLD);
};
const lensBack = (glass) => lensIn(glass).getAnimations().forEach((a) => a.id === HOLD.id && a.cancel());

// The pill grows into the palette (or a copy on its way back to the pill turns round).
export function openFrom(pill, glass) {
  const shown = content(glass).map((el) => getComputedStyle(el).opacity);
  settleNow();
  let f = flight;
  const fresh = !f;
  if (fresh) {
    f = flight = launch(pill, glass);
    pillHold?.cancel();
    pillHold = hold(pill);
  }
  hold(glass);
  lensHold(glass);
  f.clip = glass;
  // The content rises over the copy as it reaches its size; turning round, it comes back from
  // however far it had faded.
  content(glass).forEach((el, i) =>
    el.animate(
      fresh
        ? [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'none' },
          ]
        : { opacity: [shown[i], 1] },
      { duration: fresh ? 340 : 200, delay: fresh ? 110 + i * 45 : 0, easing: EASE, fill: 'both', id: TAG },
    ),
  );
  aim(f, {
    goal: () => boxOf(glass),
    radius: radiusOf(glass, boxOf(glass)),
    lens: lensAt(glass),
    spring: OUT,
    land: () => {
      unclip(f);
      lensBack(glass);
      glass.getAnimations().forEach((a) => a.id === HOLD.id && a.cancel());
      glass.animate({ '--presence': [0, presenceOf(glass)] }, { duration: FADE, easing: 'ease-out', id: TAG });
      f.el.animate({ '--presence': [1, 0] }, { duration: FADE, easing: 'ease-in', fill: 'forwards' });
      f.finish = () => content(glass).forEach((el) => el.getAnimations().forEach((a) => a.id === TAG && a.cancel()));
      f.timer = setTimeout(settleNow, FADE + 20);
    },
  });
}

// The palette gathers itself back into the pill; `done` once the pill is there again.
export function closeInto(pill, glass, done) {
  const shown = content(glass).map((el) => getComputedStyle(el).opacity);
  settleNow();
  let f = flight;
  if (!f) f = flight = launch(glass, glass);
  if (!pillHold) pillHold = hold(pill);
  hold(glass);
  lensHold(glass);
  f.clip = glass;
  content(glass).forEach((el, i) =>
    el.animate({ opacity: [shown[i], 0] }, { duration: 160, easing: 'ease-out', fill: 'forwards', id: TAG }),
  );
  aim(f, {
    goal: () => boxOf(pill),
    radius: boxOf(pill).h / 2,
    lens: lensAt(pill),
    spring: HOME,
    land: () => {
      unclip(f);
      pillHold?.cancel();
      pillHold = null;
      pill.animate({ '--presence': [0, presenceOf(pill)] }, { duration: FADE, easing: 'ease-out' });
      f.el.animate({ '--presence': [1, 0] }, { duration: FADE, easing: 'ease-in', fill: 'forwards' });
      f.timer = setTimeout(() => {
        settleNow();
        done();
      }, FADE + 20);
    },
  });
}

// Everything at once: the palette is gone (or the shell with it).
export function stopFlight() {
  const f = flight;
  if (f) {
    cancelAnimationFrame(f.raf);
    clearTimeout(f.guard);
    clearTimeout(f.timer);
    unclip(f);
    f.el.remove();
    flight = null;
  }
  pillHold?.cancel();
  pillHold = null;
}

// Typing. Before the results change: where everything in the palette's body is now, by key
// (data-flip), and how tall the palette is.
export function snapshot(glass, body) {
  if (!glass || !body || calm()) return null;
  const b = body.getBoundingClientRect();
  const parts = new Map();
  for (const el of body.querySelectorAll('[data-flip]')) {
    const r = el.getBoundingClientRect();
    parts.set(el.dataset.flip, { el, x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height });
  }
  return { height: glass.getBoundingClientRect().height, parts, view: b.height };
}

const glides = new WeakMap();

// After: what stayed glides over, what is new rises in, what went fades where it was.
export function reflow(s, glass, body) {
  if (!s || !glass?.isConnected || !body) return;
  glides.get(glass)?.cancel();
  const parts = [...body.querySelectorAll('[data-flip]')];
  parts.forEach((el) => el.getAnimations().forEach((a) => a.id === 'reflow' && a.cancel()));
  const height = glass.getBoundingClientRect().height;
  const b = body.getBoundingClientRect();
  const view = Math.max(s.view, b.height) + 24;
  const seen = (y, h) => y + h > -24 && y < view;
  const kept = new Set();
  let fresh = 0;
  for (const el of parts) {
    const key = el.dataset.flip;
    const r = el.getBoundingClientRect();
    const y = r.top - b.top;
    const was = s.parts.get(key);
    if (was) kept.add(key);
    if (!seen(y, r.height) && !(was && seen(was.y, was.h))) continue;
    if (was) {
      const dy = was.y - y;
      if (Math.abs(dy) > 0.5)
        el.animate({ transform: [`translateY(${dy}px)`, 'none'] }, { duration: 380, easing: SETTLE, id: 'reflow' });
    } else {
      el.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 300, delay: Math.min(fresh++, 8) * 22, easing: EASE, fill: 'backwards', id: 'reflow' },
      );
    }
  }
  for (const [key, was] of s.parts) if (!kept.has(key) && seen(was.y, was.h)) fadeOut(was, body);

  if (Math.abs(height - s.height) < 1) return;
  glass.dataset.gliding = '';
  const a = glass.animate({ height: [s.height + 'px', height + 'px'] }, { duration: 380, easing: SETTLE });
  glides.set(glass, a);
  const end = () => {
    if (glides.get(glass) !== a) return;
    glides.delete(glass);
    delete glass.dataset.gliding;
  };
  a.onfinish = end;
  a.oncancel = end;
}

// React has already taken it out: a copy fades where it stood, under the rows gliding in.
function fadeOut(was, body) {
  const g = was.el.cloneNode(true);
  for (const n of [g, ...g.querySelectorAll('[id]')]) n.removeAttribute('id');
  ['data-flip', 'aria-selected', 'role'].forEach((attr) => g.removeAttribute(attr));
  g.setAttribute('aria-hidden', 'true');
  g.inert = true;
  g.classList.add('search__gone');
  Object.assign(g.style, { left: was.x + 'px', top: was.y + 'px', width: was.w + 'px', height: was.h + 'px' });
  body.append(g);
  g.animate({ opacity: [1, 0], transform: ['none', 'scale(.98)'] }, { duration: 160, easing: EASE, fill: 'forwards' });
  setTimeout(() => g.remove(), 190);
}
