import { useEffect, useLayoutEffect } from 'react';
import { cloneLive } from './dissolve.js';
import { rise } from './Tile.jsx';

// Following a link out of a card (its title, or "查看全部" in `.tile__more`): the card lifts off
// and grows into the first card of the page it opens, while the rest of the old page sinks back
// and fades. Going straight back to that page plays it in reverse: the first card shrinks into
// the card it came from.
//
// Only one page is ever mounted, so the old one is copied the moment the route is accepted
// (route.js fires `panel-leave` while it is still on screen) and the copy plays out on top of
// the new page. The flying card follows its destination with a spring, read again every frame,
// so a card that turns up late (its code or data still loading) or grows as data arrives is
// followed rather than missed. The real card stays hidden while the copy flies; on landing the
// two cross-fade on --presence. Never on opacity, which would cut the glass off the picture.

const LINKS = '.tile__title a, .tile__more, a[data-zoom]';
const TILE = '.tile';
const PAGE = '.shell__page:not(.zoom-ghost, .switch-ghost)';
const STIFF = 220;
const DAMP = 2 * 0.92 * Math.sqrt(STIFF); // quick, with next to no overshoot
const SETTLE = 650; // ms: by then the new page comes in, whether or not its first card has
const SETTLE_BACK = 1200; // ms: the same, going back
const LONGEST = 2400; // ms: whatever is still flying by then lands, or fades where it is
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let origin = null; // the card whose link was just clicked
let pending = null; // the old page, copied, waiting for the new one to mount
let trail = null; // the last zoom, kept to play backwards
let stop = null; // ends the zoom in flight at once
// A zoom is playing: the plain page switch (ui/switchMotion.js) stands aside for it.
export const zooming = () => !!stop;

const boxOf = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
const place = (el, b) =>
  Object.assign(el.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
const ghostly = (el, z) => {
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  Object.assign(el.style, { position: 'fixed', margin: '0', zIndex: z, pointerEvents: 'none' });
};

function onClick(e) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = e.target.closest?.(LINKS);
  const tile = link?.matches('a[href^="#/"]') && link.closest(`${PAGE} ${TILE}`);
  origin = tile ? { tile, at: performance.now() } : null;
}

function onLeave(e) {
  const { from, to } = e.detail;
  if (from === to) return; // a tab of the same page: ui/switchMotion.js
  stop?.();
  pending = null;
  const page = document.querySelector(PAGE);
  const clicked = origin && performance.now() - origin.at < 1500 && origin.tile.isConnected ? origin.tile : null;
  origin = null;
  if (!page || calm()) {
    trail = null;
    return;
  }
  let card = null,
    find,
    fallback,
    anchor = null;
  if (clicked) {
    card = clicked;
    const p = boxOf(page),
      c = boxOf(card);
    const { id } = card.dataset,
      index = [...page.querySelectorAll(TILE)].indexOf(card);
    trail = { from, to, id, index, at: { x: c.x - p.x, y: c.y - p.y, w: c.w, h: c.h }, view: c.y };
    find = (pg) => pg.querySelector(TILE);
    // Until the page draws its first card: where its cards begin, below its tab bar.
    fallback = (pg) => ({ ...boxOf(pg.querySelector(':scope > .shell__stage') || pg), h: c.h });
  } else if (trail && trail.to === from && trail.from === to) {
    card = page.querySelector(TILE);
    const { id, index, at, view } = trail;
    find = (pg) => (id ? pg.querySelector(`${TILE}[data-id="${CSS.escape(id)}"]`) : pg.querySelectorAll(TILE)[index]);
    // The page opens at its top, but the card may have been further down: it is scrolled back to
    // where it was on screen when its link was followed.
    anchor = view;
    // Until the card is back: where it was on screen, which is where the scroll will put it.
    fallback = (pg) => ({ ...at, x: boxOf(pg).x + at.x, y: view });
    trail = null;
  } else trail = null;
  if (!card) return;

  card.dataset.zoomFrom = '';
  const scene = cloneLive(page);
  delete card.dataset.zoomFrom;
  const hole = scene.ghost.querySelector('[data-zoom-from]');
  hole.removeAttribute('data-zoom-from');
  hole.style.visibility = 'hidden';
  const flier = cloneLive(card);
  const widths = [...card.children].map((el) => el.getBoundingClientRect().width);
  pending = { to, find, fallback, anchor, scene, sceneBox: boxOf(page), flier, cardBox: boxOf(card), widths };
}

function play(pageId) {
  const z = pending;
  pending = null;
  const main = document.querySelector('.shell__main');
  const page = main?.querySelector(PAGE);
  if (!z || z.to !== pageId || !page) return;
  const { scene, sceneBox, flier, cardBox } = z;
  let raf = 0,
    left = 2;
  // Both the old page and the card gone: nothing left to stop. A zoom cut short by a newer one
  // must not clear the newer one's stop.
  const done = () => {
    if (--left === 0 && stop === end) stop = null;
  };

  // The new page stays out of sight while the card flies, so the card never passes over its tab
  // bar or its other cards; they come in around the card once it has settled.
  const veil = page.animate({ visibility: ['hidden', 'hidden'] }, { duration: LONGEST * 2, fill: 'both' });

  // The old page, where it was, sinking back away from the card and fading.
  const old = scene.ghost;
  old.classList.add('zoom-ghost');
  ghostly(old, 3);
  Object.assign(old.style, {
    left: sceneBox.x + 'px',
    top: sceneBox.y + 'px',
    width: sceneBox.w + 'px',
    transformOrigin: `${cardBox.x + cardBox.w / 2 - sceneBox.x}px ${cardBox.y + cardBox.h / 2 - sceneBox.y}px`,
  });
  main.append(old);
  scene.fixes.forEach((fix) => fix());
  old.animate([{ scale: 1 }, { scale: 0.94 }], { duration: 460, easing: EASE, fill: 'forwards' });
  surfaces(old).forEach(({ el, glass }) => {
    const timing = { duration: 280, easing: 'ease-out', fill: 'forwards' };
    if (glass) el.animate({ '--presence': [presence(el), 0] }, timing);
    else el.animate({ opacity: [getComputedStyle(el).opacity, 0] }, timing);
  });
  // Timers, not `finished`: a tab put in the background mid-zoom renders no frames, and the
  // copies would wait there until it came back.
  const gone = setTimeout(() => {
    old.remove();
    done();
  }, 300);

  // The card: its content fades at once, held at its old width so nothing reflows as it grows.
  const fly = flier.ghost;
  fly.classList.add('zoom-card');
  ghostly(fly, 4);
  Object.assign(fly.style, { boxSizing: 'border-box', overflow: 'hidden' });
  place(fly, cardBox);
  main.append(fly);
  flier.fixes.forEach((fix) => fix());
  [...fly.children].forEach((el, i) => {
    if (el.classList.contains('glass__body')) return;
    el.style.width = z.widths[i] + 'px';
    el.animate({ opacity: [1, 0] }, { duration: 140, easing: 'ease-out', fill: 'forwards' });
  });

  const box = { ...cardBox },
    vel = { x: 0, y: 0, w: 0, h: 0 };
  const start = performance.now();
  const held = new Map();
  let last = start,
    goal = null,
    veiled = true,
    landed = 0;
  const frame = (now) => {
    const dt = Math.min(now - last, 34) / 1000;
    last = now;
    const target = z.find(page);
    // Only while the page is out of sight, so the jump is never seen; every frame, since the
    // shell puts a new page back at its top a moment after it mounts.
    if (target && veiled && z.anchor != null) main.scrollTop += target.getBoundingClientRect().top - z.anchor;
    // A card that comes and goes while the page loads leaves the card where it was heading.
    goal = target ? boxOf(target) : goal || z.fallback(page);
    let still = true;
    for (const k of ['x', 'y', 'w', 'h']) {
      vel[k] += (STIFF * (goal[k] - box[k]) - DAMP * vel[k]) * dt;
      box[k] += vel[k] * dt;
      // Close enough: the last pixel or so is lost in the cross-fade.
      if (Math.abs(goal[k] - box[k]) > 1.5 || Math.abs(vel[k]) > 24) still = false;
    }
    place(fly, box);
    const late = now - start;
    if (target && (still || late > LONGEST)) return land(target);
    if (!target && late > LONGEST) return land(null);
    // Turned up after the page came in, too late to scroll to, and off screen: no chasing it.
    if (target && !veiled && (goal.y > innerHeight || goal.y + goal.h < 0)) return land(null);
    // Settled with nothing to land on yet: the page comes in, and the card waits in its place
    // as the page's placeholder until its first card arrives. Going back waits longer, since the
    // page has to be scrolled to the card before it is seen.
    if (!target && (z.anchor == null ? still || late > SETTLE : late > SETTLE_BACK)) unveil(null);
    if (target && !veiled && !held.has(target))
      held.set(target, target.animate({ visibility: ['hidden', 'hidden'] }, { duration: LONGEST * 2, fill: 'both' }));
    raf = requestAnimationFrame(frame);
  };

  // The rest of the page comes in around the card, one block after another, each card's
  // content rising as on any page opened. The card it lands on is left to `land`.
  const unveil = (target) => {
    if (!veiled) return;
    veiled = false;
    const blocks = surfaces(page).map((s) => ({ ...s, to: s.glass ? presence(s.el) : 1 }));
    veil.cancel();
    let n = 0;
    for (const { el, glass, to } of blocks) {
      if (el === target) continue;
      const timing = { duration: 340, delay: 90 + Math.min(n++, 5) * 50, easing: 'ease-out', fill: 'backwards' };
      if (glass) el.animate({ '--presence': [0, to] }, timing);
      else el.animate({ opacity: [0, 1] }, timing);
      (el.matches(TILE) ? [el] : [...el.querySelectorAll(TILE)]).forEach((tile) => risen(tile, timing.delay));
    }
  };

  // The copy hands over to the real card on --presence, and the real card's content rises in.
  const land = (target) => {
    raf = 0;
    unveil(target);
    held.forEach((hold) => hold.cancel());
    held.clear();
    if (target) {
      target.animate({ '--presence': [0, presence(target)] }, { duration: 260, easing: 'ease-out' });
      risen(target, 0);
    }
    fly.animate({ '--presence': [1, 0] }, { duration: 260, easing: 'ease-in', fill: 'forwards' });
    landed = setTimeout(() => {
      fly.remove();
      done();
    }, 280);
  };

  function end() {
    cancelAnimationFrame(raf);
    clearTimeout(gone);
    clearTimeout(landed);
    veil.cancel();
    held.forEach((hold) => hold.cancel());
    old.remove();
    fly.remove();
    if (stop === end) stop = null;
  }
  stop = end;
  raf = requestAnimationFrame(frame);
}

const risen = (tile, delay) => {
  const body = tile.querySelector(':scope > .tile__body');
  rise([tile.querySelector(':scope > .tile__head'), ...(body?.children || [])].filter(Boolean), delay);
};

const presence = (el) => {
  const v = parseFloat(getComputedStyle(el).getPropertyValue('--presence'));
  return Number.isNaN(v) ? 1 : v;
};

// The surfaces of a page, outermost first and in order: each piece of glass (faded on
// --presence; its content follows), and loose content outside any glass with none inside (faded
// on opacity, which is safe there).
function surfaces(root) {
  const found = [];
  const walk = (el) => {
    for (const child of el.children) {
      if (child.classList.contains('glass')) found.push({ el: child, glass: true });
      else if (!child.querySelector('.glass')) found.push({ el: child, glass: false });
      else walk(child);
    }
  };
  walk(root);
  return found;
}

// Shell: listen for card links and route changes, and play the zoom once the new page is in.
export function usePageZoom(pageId) {
  useEffect(() => {
    addEventListener('click', onClick, true);
    addEventListener('panel-leave', onLeave);
    return () => {
      removeEventListener('click', onClick, true);
      removeEventListener('panel-leave', onLeave);
      stop?.();
      pending = origin = trail = null;
    };
  }, []);
  useLayoutEffect(() => play(pageId), [pageId]);
}
