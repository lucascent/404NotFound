// Signing in. The sign-in page does not just give way to the panel: its card becomes the
// sidebar. A check is drawn in the button, the card's content melts off, and the empty slab glides
// across the picture into the sidebar's place, its glass re-solved as it goes and easing from the
// card's material to the sidebar's. The big clock arcs up into the header and shrinks to the
// header's clock, passing behind the card on the way. Behind the card, wherever it has been, the
// page's tiles condense out of the frost it sheds: in the order it uncovers them, each with a
// light running across it the way the card went.
//
// The sign-in page is gone from React the moment the session is set, so all of this plays on a
// copy of it laid over the panel, which mounts underneath with every surface held clear
// (arrival.css) until the card lets it through. Signing out plays it backwards (departure.js).
//
// Without a sidebar (a phone, or the sidebar put away) the card lands on the page's first tile.
import { captureLayer } from '../ui/dissolve.js';
import {
  GLIDE_CSS, SETTLE, box, center, clamp01, contentOf, fadeGlass, frost, glideEase, inkBox, lerpRect,
  liftCard, makeOverlay, meltAway, mix, reduced, riseIn, showNow,
} from './motion.js';

const GLIDE_AT = 360; // ms after the sign-in succeeds: the check has been drawn
const GLIDE_MS = 900;
const CLOCK_AT = 260;
const CLOCK_MS = 1000; // so the clock and the card land together
const END_AT = 2700; // nothing of the arrival is left after this
const LEAN = 1.4; // degrees the card leans into its glide, at the middle
const WAKE = 0.35; // share of a tile the card must have cleared before the tile condenses
const SHEEN = ['--sheen-angle', '--sheen-size', '--sheen-from', '--sheen-to'];

// Start the arrival from the sign-in page as it is now. Called as the session is handed up,
// before React swaps the page for the panel. Returns null when there is nothing to play.
export function captureLogin(scene) {
  if (reduced() || !Element.prototype.animate) return null;
  const page = document.querySelector('.page');
  const slab = page?.querySelector('.slab');
  const shot = slab && captureLayer(page);
  if (!shot) return null;
  const root = document.documentElement;
  const pageBox = box(page);
  const from = box(slab);
  const radius = { from: parseFloat(getComputedStyle(slab).borderTopLeftRadius) || 35, to: 28 };
  const ink = getComputedStyle(slab).getPropertyValue('--ink').trim() || '22 24 28';

  // The copy of the page, where the page was; the card lifted out of it and laid over it at its
  // own place, so it can change size without moving anything else.
  const { overlay, canvas } = makeOverlay('arrival--in');
  const ghost = shot.ghost;
  ghost.classList.add('arrival__page');
  Object.assign(ghost.style, { left: `${pageBox.left}px`, top: `${pageBox.top}px`, width: `${pageBox.width}px` });
  const card = ghost.querySelector('.slab');
  const place = liftCard(card, from, slab);
  const inner = card.querySelector('.slab__inner');
  if (inner) inner.style.width = `${inner.offsetWidth || from.width}px`;
  overlay.append(ghost, canvas, card);
  document.body.appendChild(overlay);
  shot.fixes.forEach((fix) => fix());
  page.style.visibility = 'hidden';
  root.dataset.arrival = '';
  // The card stays a surface of the scene, so its glass follows the picture as it moves.
  scene.register(card, 'slab', 'card');
  place(from, 0, radius.from);

  const t0 = performance.now();
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  // --- The sign-in is accepted: a check is drawn where the button said 正在登录, and the rest of
  // the card's content melts off, top to bottom.
  const button = card.querySelector('.btn--primary');
  if (button) {
    button.removeAttribute('aria-busy');
    button.innerHTML =
      '<svg class="arrival__check" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 12.6l4.4 4.4L19.2 7.2"/></svg>';
    button.querySelector('path').animate([{ strokeDashoffset: 21 }, { strokeDashoffset: 0 }], {
      duration: 320,
      delay: 40,
      easing: 'cubic-bezier(.65, 0, .35, 1)',
      fill: 'backwards',
    });
    button.animate(
      [
        { boxShadow: `0 0 0 0 rgb(${ink} / .28)` },
        { boxShadow: `0 0 0 16px rgb(${ink} / 0)` },
      ],
      { duration: 620, easing: 'ease-out' },
    );
  }
  meltAway([...card.querySelectorAll('.head > *, .step > .alert, .form > :not(.btn)')], { delay: 30 });
  if (button) meltAway([button], { delay: GLIDE_AT + 60 });

  // --- Everything else on the sign-in page steps aside: the controls along the top and bottom
  // drift off the edges, the greeting and date blur away.
  fadeGlass(ghost.querySelector('.topbar__end .seg'), { dy: -10 });
  ghost.querySelectorAll('.footer > *').forEach((el, i) => fadeGlass(el, { dy: 10, delay: i * 40 }));
  const hero = ghost.querySelector('.hero');
  const time = hero?.querySelector('.hero__time');
  hero?.querySelectorAll('.hero__date, .hero__greeting, .hero__tagline').forEach((el, i) =>
    el.animate(
      [
        { opacity: 1, filter: 'blur(0)', transform: 'none' },
        { opacity: 0, filter: 'blur(8px)', transform: 'translateY(-6px)' },
      ],
      { duration: 420, delay: 60 + i * 50, easing: 'ease-in', fill: 'forwards' },
    ),
  );
  // The condensed plate behind the clock, if the picture there needed one.
  hero?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 520, pseudoElement: '::before', fill: 'forwards' });
  // The panel's name travels above the card, which lands where it does.
  const liveBrand = page.querySelector('.topbar .brand');
  let brand = null;
  if (liveBrand) {
    const b = box(liveBrand);
    const inPage = ghost.querySelector('.topbar .brand');
    brand = inPage.cloneNode(true);
    brand.classList.add('arrival__brand');
    Object.assign(brand.style, { left: `${b.left}px`, top: `${b.top}px` });
    inPage.style.visibility = 'hidden';
    overlay.append(brand);
    brand.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, pseudoElement: '::before', fill: 'forwards' });
  }

  // Frost shed from the card's trailing edge as it glides.
  const dust = frost(canvas, ink);

  // --- The panel underneath. Its surfaces are held clear until the card has passed them.
  let shell = null;
  let target = null; // what the card lands on: the sidebar, or the page's first tile
  let dir = null; // unit vector of the glide
  let prev = from;
  let landed = false;
  let raf = 0;
  let last = t0;
  let done = false;
  const seen = new WeakSet();
  const queue = []; // surfaces waiting for the card to pass: { el, r, at }
  const held = new Set(); // shown at once, without the usual fade
  const show = (el) => {
    showNow(el);
    held.add(el);
  };

  const dockOf = () => {
    const side = shell.querySelector('.pane--side');
    if (side && !shell.hasAttribute('data-side-hidden') && box(side).width) return side;
    return shell.querySelector('.shell__page .glass--slab');
  };
  const along = (p) => p.x * dir.x + p.y * dir.y;
  const reach = (r) => (Math.abs(dir.x) * r.width + Math.abs(dir.y) * r.height) / 2;

  function condense(el) {
    el.dataset.landed = '';
    const back = { x: -dir.x, y: -dir.y };
    if (el.classList.contains('glass--slab')) {
      // A light runs across it the way the card went.
      const across = Math.abs(dir.x) >= Math.abs(dir.y);
      const forward = across ? dir.x < 0 : dir.y < 0;
      el.style.setProperty('--sheen-angle', across ? '100deg' : '190deg');
      el.style.setProperty('--sheen-size', across ? '300% 100%' : '100% 300%');
      el.style.setProperty('--sheen-from', across ? (forward ? '0% 0' : '100% 0') : forward ? '0 0%' : '0 100%');
      el.style.setProperty('--sheen-to', across ? (forward ? '100% 0' : '0% 0') : forward ? '0 100%' : '0 0%');
      el.dataset.condensing = '';
      // Not one of the arrival's timers: it outlives the arrival if a tile condensed late.
      setTimeout(() => {
        delete el.dataset.condensing;
        SHEEN.forEach((k) => el.style.removeProperty(k));
      }, 1100);
      el.animate(
        [
          { translate: `${back.x * 22}px ${back.y * 22}px`, scale: 0.965 },
          { translate: '0 0', scale: 1 },
        ],
        { duration: 820, easing: SETTLE },
      );
      riseIn(contentOf(el), { from: { x: back.x * 14, y: back.y * 14 }, delay: 140, step: 40, max: 6 });
    } else if (el.classList.contains('glass--float')) {
      el.animate([{ scale: 0.86 }, { scale: 1 }], {
        duration: 560,
        easing: 'cubic-bezier(.34, 1.45, .64, 1)',
      });
    } else {
      el.animate([{ translate: `${back.x * 12}px ${back.y * 12}px` }, { translate: '0 0' }], {
        duration: 620,
        easing: SETTLE,
      });
    }
  }

  function land() {
    landed = true;
    scene.unregister(card);
    card.remove();
    brand?.remove();
    if (!target?.isConnected) return;
    show(target);
    const back = { x: -dir.x * 16, y: -dir.y * 16 };
    if (target.classList.contains('pane--side')) {
      // What the sidebar holds arrives with the card's momentum, top to bottom. Its name is
      // already there: the copy from the sign-in page landed on it.
      const inView = (el) => {
        const r = box(el);
        return r.height > 0 && r.bottom > 0 && r.top < innerHeight;
      };
      const items = [
        ...target.querySelectorAll(
          '.side__close, .nav__pill, .nav__head, .nav__group:not([data-collapsed]) .nav__item, .side__prefs, .me',
        ),
      ].filter(inView);
      riseIn(items, { from: back, step: 22, max: 18, duration: 600 });
    } else {
      riseIn(contentOf(target), { from: back, step: 40, max: 6 });
    }
  }

  // The clock lifts off the picture and arcs into the header, shrinking to the header's size.
  let clockTarget = null;
  function flyClock() {
    const to = shell?.querySelector('.shell__time');
    if (!time || !to) {
      time?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      return;
    }
    clockTarget = to.closest('.glass');
    const a = inkBox(time), b = inkBox(to);
    const ca = center(a), cb = center(b);
    const scale = parseFloat(getComputedStyle(to).fontSize) / parseFloat(getComputedStyle(time).fontSize);
    const dx = cb.x - ca.x, dy = cb.y - ca.y;
    const bow = Math.min(160, Math.hypot(dx, dy) * 0.2);
    const frames = [];
    for (let i = 0; i <= 16; i++) {
      const p = i / 16;
      // A quadratic curve whose middle is lifted towards the top of the screen.
      const x = 2 * (1 - p) * p * (dx / 2) + p * p * dx;
      const y = 2 * (1 - p) * p * (dy / 2 - bow) + p * p * dy;
      frames.push({
        offset: p,
        transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${mix(1, scale, p).toFixed(4)})`,
        filter: `blur(${(Math.sin(Math.PI * p) * 1.6).toFixed(2)}px)`,
        opacity: p < 0.9 ? 1 : 1 - (p - 0.9) / 0.1,
      });
    }
    time.style.transformOrigin = `${ca.x - box(time).left}px ${ca.y - box(time).top}px`;
    time.animate(frames, { duration: CLOCK_MS, easing: 'cubic-bezier(.6, 0, .25, 1)', fill: 'forwards' });
    later(CLOCK_MS * 0.9, () => {
      if (!clockTarget?.isConnected) return;
      show(clockTarget);
      const date = clockTarget.querySelector('.shell__date');
      date?.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], {
        duration: 480,
        delay: 60,
        easing: SETTLE,
        fill: 'backwards',
      });
    });
  }

  // The panel's name rides along with the card into the sidebar's head.
  function flyBrand() {
    const mark = brand?.querySelector('.mark');
    const to = target?.classList.contains('pane--side') && target.querySelector('.side__brand .mark');
    if (!mark || !to) {
      brand?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      return;
    }
    const a = box(mark), b = box(to);
    const s = b.width / a.width;
    brand.style.transformOrigin = `${a.left - box(brand).left}px ${a.top - box(brand).top}px`;
    brand.animate(
      [{ transform: 'none' }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${s})` }],
      { duration: GLIDE_MS, easing: GLIDE_CSS, fill: 'forwards' },
    );
  }

  function frame(now) {
    if (done) return;
    raf = requestAnimationFrame(frame);
    const t = now - t0;
    const dt = Math.min(now - last, 48) / 1000;
    last = now;
    shell ||= document.querySelector('.shell');

    if (shell && t >= CLOCK_AT && clockTarget === null) {
      clockTarget = false;
      flyClock();
    }

    if (!landed && t >= GLIDE_AT) {
      if (!dir) {
        target = shell && dockOf();
        if (!target) {
          // Nothing to land on: the card just fades where it is.
          dir = { x: -1, y: 0 };
          fadeGlass(card);
          later(450, land);
          landed = true;
        } else {
          const a = center(from), b = center(box(target));
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          dir = len > 40 ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: -1, y: 0 };
          scene.retune(card, 'pane');
          flyBrand();
        }
      }
      if (!landed) {
        // The target is read every frame: on a phone it is a tile that may still be loading.
        if (!target.isConnected) target = dockOf() || target;
        const to = box(target);
        const g = clamp01((t - GLIDE_AT) / GLIDE_MS);
        const p = glideEase(g);
        const r = lerpRect(from, to, p);
        const rad = mix(radius.from, radius.to, p);
        // Leaning into the glide: going left, the top leads (a negative turn).
        place(r, LEAN * dir.x * Math.sin(Math.PI * p), rad);
        const v = { x: (r.left - prev.left) / (dt || 1 / 60), y: (r.top - prev.top) / (dt || 1 / 60) };
        dust.shed(r, v, dt, rad);
        prev = r;
        if (g >= 1) land();
      }
    }

    // Surfaces of the panel: each condenses once the card has cleared enough of it.
    if (shell) {
      for (const el of shell.querySelectorAll('.glass')) {
        if (seen.has(el) || el === target || el === clockTarget || 'landed' in el.dataset) continue;
        const r = box(el);
        if (!r.width || !r.height) continue;
        seen.add(el);
        queue.push({ el, r, at: null });
      }
      const sweep = dir && !landed ? prev : null;
      for (let i = queue.length - 1; i >= 0; i--) {
        const q = queue[i];
        // Gone, or the card's landing place or the clock's, which take over from their copies.
        if (!q.el.isConnected || q.el === target || q.el === clockTarget) {
          queue.splice(i, 1);
          continue;
        }
        if (q.at == null) {
          if (landed) q.at = now + Math.min(i, 6) * 40;
          else if (sweep) {
            const trail = along(center(sweep)) - reach(sweep);
            const far = along(center(q.r)) + reach(q.r);
            if (trail >= far - (1 - WAKE) * 2 * reach(q.r)) {
              // Further from the card's line, a beat later, so the front bows like a wake.
              const c = center(q.r), m = center(sweep);
              const off = Math.abs((c.x - m.x) * dir.y - (c.y - m.y) * dir.x);
              q.at = now + Math.min(140, off * 0.12);
            }
          }
        }
        if (q.at != null && now >= q.at) {
          queue.splice(i, 1);
          condense(q.el);
        }
      }
    }

    dust.step(dt);
    if (t >= END_AT) finish();
  }

  function finish() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    timers.forEach(clearTimeout);
    scene.unregister(card);
    overlay.remove();
    if (page.isConnected) page.style.visibility = '';
    delete root.dataset.arrival;
    for (const el of held) el.style.transition = '';
    document.querySelectorAll('.shell [data-landed]').forEach((el) => delete el.dataset.landed);
  }

  raf = requestAnimationFrame(frame);
  later(END_AT + 400, finish); // in case the frames stop (a hidden tab)

  return { cancel: finish };
}
