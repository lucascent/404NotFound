// Signing out: signing in played backwards, with the frost going the other way. The sidebar's
// contents melt off and the empty glass leaves its column, gliding back across the picture to
// where the sign-in card sits, easing from the sidebar's material back to the card's. The tiles
// it heads for evaporate as it nears them, a ragged edge running across each the way the card
// comes, and their frost is drawn into the card as it passes, as if it gathered the panel back
// into itself. The header's clock grows back into the big clock along an arc, the panel's name
// rides back to the top corner, and once the card has landed the sign-in form rises in it.
//
// The panel is gone from React the moment the session is dropped, so this plays on a copy of it
// laid over the sign-in page, which mounts underneath held clear (arrival.css) until the copies
// land on it. Without a sidebar (a phone, or the sidebar put away) the page's first tile is the
// card that goes back.
import { captureLayer } from '../ui/dissolve.js';
import {
  GLIDE_CSS, SETTLE, box, center, clamp01, contentOf, fadeGlass, frost, glideEase, inkBox, lerpRect,
  liftCard, makeOverlay, meltAway, mix, rand, reduced, showNow,
} from './motion.js';

const GLIDE_AT = 260; // the card's contents have mostly melted off
const GLIDE_MS = 900;
const CLOCK_AT = 160;
const CLOCK_MS = 1000;
const END_AT = 2300;
const LEAN = 1.4;
const LEAD = 140; // px ahead of the card at which a tile starts to evaporate
const SWEEP = 560; // ms for the edge to cross a tile
const BAND = 0.14; // how far the ragged edge reaches either way, as a share of the tile
const DENSITY = 1 / 110; // grains per px² of tile
const MAX_GRAINS = 2400; // per tile

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
// What makes up a surface's picture: its glass layers and its content. A clip goes on these one
// by one, never on the surface, which would cut its glass off from the picture (ui/dissolve.js).
const layersOf = (glass) =>
  [...glass.children].flatMap((el) => (el.classList.contains('glass__body') ? [...el.children] : [el]));

// Start the departure from the panel as it is now. Called as the user signs out, before React
// swaps the panel for the sign-in page. Returns null when there is nothing to play.
export function captureShell(scene) {
  if (reduced() || !Element.prototype.animate) return null;
  const shell = document.querySelector('.shell');
  if (!shell) return null;
  const side = shell.querySelector('.pane--side');
  const live =
    side && !shell.hasAttribute('data-side-hidden') && box(side).width
      ? side
      : shell.querySelector('.shell__page .glass--slab');
  const shot = live && captureLayer(shell);
  if (!shot) return null;
  // The copy is built node for node, so a node of the panel finds its copy by its place.
  const liveAll = [...shell.querySelectorAll('*')];
  const ghostAll = [...shot.ghost.querySelectorAll('*')];
  const twin = (el) => el && ghostAll[liveAll.indexOf(el)];

  const root = document.documentElement;
  const shellBox = box(shell);
  const from = box(live);
  const fromRadius = parseFloat(getComputedStyle(live).borderTopLeftRadius) || 28;
  const ink = getComputedStyle(live).getPropertyValue('--ink').trim() || '22 24 28';
  const isSide = live === side;

  const { overlay, canvas } = makeOverlay('arrival--out');
  const ghost = shot.ghost;
  ghost.classList.add('arrival__page');
  Object.assign(ghost.style, {
    left: `${shellBox.left}px`,
    top: `${shellBox.top}px`,
    width: `${shellBox.width}px`,
    height: `${shellBox.height}px`,
  });

  // The panel's name and the clock's time are lifted out of the copy, to travel on their own.
  const liveBrand = isSide ? live.querySelector('.side__brand') : null;
  let brand = null;
  if (liveBrand) {
    const b = box(liveBrand), cs = getComputedStyle(liveBrand);
    brand = twin(liveBrand).cloneNode(true);
    brand.querySelector('.side__close')?.remove();
    brand.classList.add('arrival__brand');
    Object.assign(brand.style, {
      left: `${b.left}px`, top: `${b.top}px`, height: `${b.height}px`,
      color: cs.color, font: cs.font, letterSpacing: cs.letterSpacing,
    });
    twin(liveBrand).style.visibility = 'hidden';
  }
  const liveTime = shell.querySelector('.shell__time');
  let time = null, timeFrom = null;
  if (liveTime) {
    const r = inkBox(liveTime), cs = getComputedStyle(liveTime);
    timeFrom = { ...center(r), size: parseFloat(cs.fontSize) };
    time = document.createElement('p');
    time.className = 'arrival__time';
    time.textContent = liveTime.textContent;
    Object.assign(time.style, { color: cs.color, fontSize: `${timeFrom.size}px`, left: `${timeFrom.x}px`, top: `${timeFrom.y}px` });
    twin(liveTime).style.visibility = 'hidden';
  }

  // The card, lifted out with its contents held at their width while it changes shape.
  const card = twin(live);
  const place = liftCard(card, from, live);
  [...live.children].forEach((child, i) => {
    const copy = card.children[i];
    if (copy && !copy.classList.contains('glass__body')) copy.style.width = `${child.offsetWidth}px`;
  });
  const tiles = [...live.closest('.shell').querySelectorAll('.shell__page .glass--slab')]
    .filter((el) => el !== live)
    .map((el) => ({ el: twin(el), r: box(el), going: false }));
  const others = [...ghost.querySelectorAll('.glass')].filter(
    (el) => el !== card && !tiles.some((t) => t.el === el) && !el.closest('.shell__page .glass--slab'),
  );

  overlay.append(ghost, canvas, card, ...[brand, time].filter(Boolean));
  document.body.appendChild(overlay);
  shot.fixes.forEach((fix) => fix());
  shell.style.visibility = 'hidden';
  root.dataset.departure = '';
  scene.register(card, 'slab', 'pane');
  place(from, 0, fromRadius);

  const t0 = performance.now();
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  // --- Letting go: what the card holds melts off, top to bottom, and everything that is not a
  // tile (the page's title, its tools, the dock) fades where it is.
  const inView = (el) => {
    const r = box(el);
    return r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  };
  const contents = isSide
    ? [...card.querySelectorAll('.nav__pill, .nav__head, .nav__item, .side__prefs, .me, .side__drawer')]
    : contentOf(card);
  // All of it gone in about the time the card takes to start moving, however much it holds.
  const melting = contents.filter(inView);
  meltAway(melting, { step: Math.min(12, 120 / Math.max(1, melting.length)), duration: 260 });
  others.forEach((el, i) => fadeGlass(el, { dy: el.classList.contains('dock') ? 12 : -6, delay: Math.min(i, 6) * 30, duration: 360 }));
  // A scrim left from the open account sheet would blur everything to the end, the sign-in page
  // underneath included.
  ghost.querySelectorAll('.dialog-scrim, .sheet-scrim').forEach((el) =>
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' }),
  );

  const dust = frost(canvas, ink);

  // --- The sign-in page underneath, held clear.
  let page = null;
  let target = null; // the sign-in card
  let toRadius = 35;
  let dir = null;
  let glideAt = 0; // when the glide began: once the sign-in page was there to glide to
  let prev = from;
  let landed = false;
  let raf = 0;
  let last = t0;
  let done = false;
  const sweeps = [];
  const shown = new Set();
  const show = (el) => {
    if (!el) return;
    showNow(el);
    shown.add(el);
  };
  const along = (p) => p.x * dir.x + p.y * dir.y;
  const reach = (r) => (Math.abs(dir.x) * r.width + Math.abs(dir.y) * r.height) / 2;

  // A tile evaporating: a ragged edge crosses it the way the card is coming, and the glass behind
  // the edge breaks into frost that the card draws in.
  function evaporate(t, now) {
    const b = box(t.el);
    const across = Math.abs(dir.x) >= Math.abs(dir.y);
    const sign = (across ? Math.sign(dir.x) : Math.sign(dir.y)) || 1;
    const len = across ? b.width : b.height;
    const lo = across ? b.top : b.left, hi = across ? b.bottom : b.right;
    const rows = Math.max(8, Math.round((hi - lo) / 12));
    const raw = Array.from({ length: rows + 1 }, () => rand(-1, 1));
    const jag = raw.map((v, i) => (v * 2 + (raw[i - 1] ?? v) + (raw[i + 1] ?? v)) / 4);
    const radius = parseFloat(getComputedStyle(t.el).borderTopLeftRadius) || 28;
    t.el.animate([{ boxShadow: getComputedStyle(t.el).boxShadow }, { boxShadow: 'none' }], {
      duration: SWEEP,
      easing: 'ease-in',
      fill: 'forwards',
    });
    sweeps.push({
      el: t.el, b, across, sign, len, lo, hi, rows, jag, radius, start: now, spawned: 0,
      step: (hi - lo) / rows,
      total: Math.min(MAX_GRAINS, Math.round(b.width * b.height * DENSITY)),
      layers: layersOf(t.el).map((el) => {
        const r = box(el);
        return { el, left: r.left, top: r.top };
      }),
    });
  }
  function sweepFrame(s, now) {
    const p = ease(Math.min(1, (now - s.start) / SWEEP));
    const band = s.len * BAND;
    // From the side the card comes from, across to the other.
    const e = -BAND + p * (1 + 2 * BAND);
    const near = s.sign > 0 ? (s.across ? s.b.left : s.b.top) : s.across ? s.b.right : s.b.bottom;
    const edge = near + s.sign * e * s.len;
    const edgeAt = (i) => edge + s.jag[i] * band * 0.4 + Math.sin(now / 90 + i * 2.3) * 3;
    const far = s.sign * 99999;
    for (const { el, left, top } of s.layers) {
      const pt = (u, v) => (s.across ? `${u - left}px ${v - top}px` : `${v - left}px ${u - top}px`);
      const pts = s.jag.map((_, i) => pt(edgeAt(i), s.lo + i * s.step));
      pts.unshift(pt(edgeAt(0), s.lo - 60));
      pts.push(pt(edgeAt(s.rows), s.hi + 60), pt(far, s.hi + 60), pt(far, s.lo - 60));
      el.style.clipPath = `polygon(${pts.join(',')})`;
    }
    // Frost, released as the edge crosses the glass, just behind the edge.
    const { b, radius } = s;
    const inside = (x, y) => {
      const dx = Math.max(b.left + radius - x, 0, x - (b.right - radius));
      const dy = Math.max(b.top + radius - y, 0, y - (b.bottom - radius));
      return dx * dx + dy * dy <= radius * radius;
    };
    const due = Math.round(s.total * p) - s.spawned;
    for (let i = 0; i < due; i++) {
      s.spawned++;
      const v = rand(s.lo, s.hi);
      const u = edgeAt(Math.round((v - s.lo) / s.step)) - s.sign * rand(-2, band * 0.45);
      const x = s.across ? u : v, y = s.across ? v : u;
      if (x < b.left || x > b.right || y < b.top || y > b.bottom || !inside(x, y)) continue;
      const k = rand(20, 90);
      dust.add(x, y, -dir.x * k + rand(-30, 30), -dir.y * k + rand(-40, 20), true);
    }
    if (p >= 1) s.el.style.visibility = 'hidden';
    return p < 1;
  }

  // The time arcs down from the header and grows back into the big clock. Its size is set frame by
  // frame, not scaled, so the figures stay sharp all the way.
  let clock = null;
  function clockFrame(t) {
    if (!time) return;
    if (!clock) {
      const hero = page?.querySelector('.hero');
      const to = hero?.querySelector('.hero__time');
      if (!to) return;
      const r = inkBox(to);
      clock = { hero, to: { ...center(r), size: parseFloat(getComputedStyle(to).fontSize) } };
    }
    const g = clamp01((t - CLOCK_AT) / CLOCK_MS);
    const p = ease(g);
    const dx = clock.to.x - timeFrom.x, dy = clock.to.y - timeFrom.y;
    const bow = Math.min(160, Math.hypot(dx, dy) * 0.2);
    const x = timeFrom.x + 2 * (1 - p) * p * (dx / 2) + p * p * dx;
    const y = timeFrom.y + 2 * (1 - p) * p * (dy / 2 - bow) + p * p * dy;
    Object.assign(time.style, {
      left: `${x.toFixed(2)}px`,
      top: `${y.toFixed(2)}px`,
      fontSize: `${mix(timeFrom.size, clock.to.size, p).toFixed(2)}px`,
      filter: `blur(${(Math.sin(Math.PI * p) * 1.4).toFixed(2)}px)`,
      opacity: g < 0.9 ? '1' : String(1 - (g - 0.9) / 0.1),
    });
    if (g >= 0.9 && !shown.has(clock.hero)) {
      // The real clock takes over; what was around it comes back around it.
      show(clock.hero);
      clock.hero.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, pseudoElement: '::before', easing: 'ease-out' });
      clock.hero.querySelectorAll('.hero__date, .hero__greeting, .hero__tagline').forEach((el, i) =>
        el.animate(
          [
            { opacity: 0, filter: 'blur(8px)', transform: 'translateY(6px)' },
            { opacity: 1, filter: 'blur(0)', transform: 'none' },
          ],
          { duration: 620, delay: 60 + i * 70, easing: SETTLE, fill: 'backwards' },
        ),
      );
    }
  }

  // The name rides back to the corner of the sign-in page.
  function flyBrand() {
    const mark = brand?.querySelector('.mark');
    const to = page.querySelector('.topbar .brand .mark');
    if (!mark || !to) {
      brand?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      return;
    }
    const a = box(mark), b = box(to);
    brand.style.transformOrigin = `${a.left - box(brand).left}px ${a.top - box(brand).top}px`;
    brand.animate(
      [{ transform: 'none' }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${b.width / a.width})` }],
      { duration: GLIDE_MS, easing: GLIDE_CSS, fill: 'forwards' },
    );
  }

  function land() {
    landed = true;
    scene.unregister(card);
    card.remove();
    if (!page?.isConnected) return;
    const signIn = page.querySelector('.topbar .brand');
    if (brand) {
      brand.remove();
      show(signIn);
    } else if (signIn) {
      fadeGlass(signIn, { to: 1, dy: -6 });
      signIn.dataset.landed = '';
    }
    if (target?.isConnected) {
      show(target);
      // The form comes in as it does when the page opens: its own entrance, from the start.
      for (const a of target.getAnimations({ subtree: true })) {
        if (typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation) {
          a.cancel();
          a.play();
        }
      }
    }
    // Then the controls along the top and bottom drift back in from the edges.
    const edges = [page.querySelector('.topbar__end .seg'), ...page.querySelectorAll('.footer > *')].filter(Boolean);
    edges.forEach((el, i) => {
      el.dataset.landed = '';
      el.animate([{ translate: `0 ${i ? 10 : -10}px` }, { translate: '0 0' }], {
        duration: 700,
        delay: 80 + i * 50,
        easing: SETTLE,
        fill: 'backwards',
      });
    });
  }

  function frame(now) {
    if (done) return;
    raf = requestAnimationFrame(frame);
    const t = now - t0;
    const dt = Math.min(now - last, 48) / 1000;
    last = now;
    page ||= document.querySelector('.page');

    if (page && t >= CLOCK_AT) clockFrame(t);

    if (!landed && page && t >= GLIDE_AT) {
      if (!dir) {
        target = page.querySelector('.slab');
        if (!target) {
          fadeGlass(card);
          later(450, land);
          landed = true;
          dir = { x: 1, y: 0 };
        } else {
          toRadius = parseFloat(getComputedStyle(target).borderTopLeftRadius) || 35;
          const a = center(from), b = center(box(target));
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          dir = len > 40 ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 };
          scene.retune(card, 'card');
          flyBrand();
        }
        glideAt = t;
      }
      if (!landed) {
        // Read every frame: the sign-in card is still settling into place as it opens.
        const g = clamp01((t - glideAt) / GLIDE_MS);
        const p = glideEase(g);
        const r = lerpRect(from, box(target), p);
        place(r, LEAN * dir.x * Math.sin(Math.PI * p), mix(fromRadius, toRadius, p));
        prev = r;
        // Tiles ahead start to go once the card's leading edge is near them.
        const lead = along(center(r)) + reach(r);
        for (const tile of tiles) {
          if (tile.going) continue;
          if (lead >= along(center(tile.r)) - reach(tile.r) - LEAD) {
            tile.going = true;
            evaporate(tile, now);
          }
        }
        if (g >= 1) land();
      }
    }
    // Any tile the card never came near goes once it has landed.
    if (landed && dir) for (const tile of tiles) if (!tile.going) { tile.going = true; evaporate(tile, now); }

    for (let i = sweeps.length - 1; i >= 0; i--) if (!sweepFrame(sweeps[i], now)) sweeps.splice(i, 1);
    dust.step(dt, landed ? (target?.isConnected ? box(target) : null) : dir ? prev : null);
    if (t >= END_AT) finish();
  }

  function finish() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    timers.forEach(clearTimeout);
    scene.unregister(card);
    overlay.remove();
    if (shell.isConnected) shell.style.visibility = '';
    delete root.dataset.departure;
    for (const el of shown) el.style.transition = '';
    document.querySelectorAll('.page [data-landed]').forEach((el) => delete el.dataset.landed);
  }

  raf = requestAnimationFrame(frame);
  later(END_AT + 400, finish); // in case the frames stop (a hidden tab)

  return { cancel: finish };
}
