import { useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { pageGroups } from '../pages/pages.js';
import { cloneLive } from './dissolve.js';
import { zooming } from './pageZoom.js';
import { aim, arrive, grow, hold, rise, steady } from './Tile.jsx';

// Going to another page or tab.
//
// Another tab: a drop into glass. The selection drop runs along the tab row (NavPill) and falls
// in under the chosen tab; a ripple spreads from there through the cards below. Its crest is the
// border between the two tabs: inside the ring the new tab's content is already there, outside
// it the old one still is, and the crest itself (a bright rim with a faint trough before it)
// carries the change across. The cards stay where they are and keep their frost, give a little
// where the wave first strikes them, and ease to their new height; each line lifts slightly as
// the crest passes under it. Cards further from the tab are reached later, as a wave would.
//
// Another page (the sidebar, up and down): a reel. The old page drifts away against the move,
// sinking a little as it fades; the new page's slabs come in along it, and the page title turns
// over like a counter. Going down the list it all moves up; going up, down.
//
// Either way, glass that arrives is frosted from its first frame: it is handed the material the
// scene solved for the glass it replaces, instead of fading in from clear glass on --presence.
// A card still reading its data keeps the old card's height rather than dropping to a short
// "正在读取" card and shooting up when the data lands (Tile's hold).
//
// A card link's zoom (ui/pageZoom.js) takes precedence for the pages it handles. Only one page
// is ever mounted, so the old one is copied the moment the route is accepted (route.js fires
// `panel-leave` while it is still on screen) and the copy plays out within or over the new one.
//
// Never opacity, filter, a mask or a clip on glass or on anything holding glass: it would cut
// the glass off the picture behind it. Glass moves on transform and fades on --presence; masks,
// opacity and blur go only on content, which holds no glass.

const PAGE = '.shell__page:not(.zoom-ghost, .switch-ghost)';
const TILE = '.tile';
const GLASS = '.glass:not(.glass--bare)';
const GLIDE = 'cubic-bezier(.16, 1, .3, 1)';
const AWAY = 'cubic-bezier(.3, 0, .8, .6)'; // leaves at once and keeps speeding up
const DROP = 90; // ms for the drop to fall in before the ripple starts
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// How the ripple's radius grows: fast where the drop strikes, slowing as it spreads, the way a
// ring on water does. r(t) = 1 − (1 − t)^1.7, and `waveAt` is when it reaches a share of its reach.
const SPREAD = 1.7;
const WAVE = (() => {
  const curve = `linear(${Array.from({ length: 33 }, (_, i) => +(1 - (1 - i / 32) ** SPREAD).toFixed(4)).join(', ')})`;
  return typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', curve) ? curve : 'cubic-bezier(.3, .6, .4, 1)';
})();
const waveAt = (share) => 1 - (1 - Math.min(1, Math.max(0, share))) ** (1 / SPREAD);

let pending = null; // the old page or tab, copied, waiting for the new one
let live = null; // the ripple spreading now, for cards that turn up while it does
let shown = { pageId: null, tab: null }; // what is on screen
const flights = new Set(); // ends each switch still playing

const boxOf = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
// The outermost tiles under `root`, in order.
const slabs = (root) => [...root.querySelectorAll(TILE)].filter((t) => !t.parentElement.closest(TILE));
const holdsGlass = (el) => el.classList.contains('glass') || !!el.querySelector('.glass');
const tierOf = (el) => [...el.classList].find((c) => c.startsWith('glass--') && c !== 'glass--bare') || '';
const reading = (tile) => !!tile.querySelector(':scope > .tile__body .loading');
// How far a point is from a box (0 inside it).
const reachOf = (p, b) => Math.hypot(Math.max(b.x - p.x, 0, p.x - (b.x + b.w)), Math.max(b.y - p.y, 0, p.y - (b.y + b.h)));
const farOf = (p, b) => Math.hypot(Math.max(Math.abs(p.x - b.x), Math.abs(p.x - b.x - b.w)), Math.max(Math.abs(p.y - b.y), Math.abs(p.y - b.y - b.h)));

// What a surface of glass is made of: the material the scene wrote on it, to hand on to the glass
// that replaces it, so the new glass is frosted from its first frame.
const coatOf = (el) => ({
  tier: tierOf(el),
  material: [...el.style].filter((k) => k.startsWith('--') && k !== '--presence').map((k) => [k, el.style.getPropertyValue(k)]),
  polarity: el.dataset.polarity,
});
const coatFor = (coats, el, i) => {
  const same = coats.filter((c) => c.tier === tierOf(el));
  return same[i] || same[0] || coats[0];
};
function dress(el, coat) {
  // The scene's own reading, once it has one, beats a borrowed one.
  if (coat && !('ready' in el.dataset)) {
    for (const [k, v] of coat.material) el.style.setProperty(k, v);
    if (coat.polarity) el.dataset.polarity = coat.polarity;
  }
  steady(el);
}
// Every surface of glass under `root` takes the coat of the old surface of its kind at its place.
function dressAll(root, coats) {
  const seen = {};
  for (const el of root.querySelectorAll(GLASS)) {
    const tier = tierOf(el);
    seen[tier] = (seen[tier] ?? -1) + 1;
    dress(el, coatFor(coats, el, seen[tier]));
  }
}

// Whatever a tile started on its own as it mounted (Tile's rise and arrive), before the switch
// takes over; its height easing stays.
const settle = (tile) => {
  tile.getAnimations().forEach((a) => a.id === 'tile-arrive' && a.cancel());
  tile.querySelectorAll(':scope > .tile__head, :scope > .tile__body > *').forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
};

// A tile's content in reading order: its head, then the lines of its body. A body that is one
// wrapper (a form, a list) is looked into, so the lines move one by one rather than as a block.
function linesOf(tile) {
  const head = tile.querySelector(':scope > .tile__head');
  const body = tile.querySelector(':scope > .tile__body');
  let lines = body ? [...body.children] : [];
  for (let depth = 0; depth < 2 && lines.length === 1; depth++) {
    const only = lines[0];
    if (only.children.length < 2 || only.matches('table, svg, canvas, pre, textarea, .dtable-wrap, .chart, .logview')) break;
    lines = [...only.children];
  }
  return [head, ...lines].filter(Boolean);
}

// Each surface of a copied page: a piece of glass, or loose content with no glass in it.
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

// Runs `end` when the switch is over, or at once when another one starts. A timer, not
// `finished`: a tab in the background renders no frames, and the copies would wait there.
function until(ms, end) {
  const stop = () => {
    clearTimeout(timer);
    flights.delete(stop);
    end();
  };
  const timer = setTimeout(stop, ms);
  flights.add(stop);
}

// A copy of the old page, out of reach of focus, clicks and readers.
function ghostly(ghost) {
  ghost.classList.add('switch-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, { margin: '0', pointerEvents: 'none' });
}

// The edge of a piece of glass that faces the move catches the light while it travels: a bright
// rim and a soft glow just inside it, strongest mid-edge, gone as the glass lands.
function edge(el, side, ms, delay = 0) {
  const body = el.querySelector(':scope > .glass__body');
  if (!body) return;
  body.querySelector(':scope > .glass__edge')?.remove();
  const light = document.createElement('i');
  light.className = 'glass__edge';
  light.dataset.side = side;
  body.append(light);
  light.animate({ opacity: [0, 1, 0.45, 0], offset: [0, 0.14, 0.5, 1] }, { duration: ms, delay, easing: 'ease-out', fill: 'both' });
  until(delay + ms + 40, () => light.remove());
}

function onLeave(e) {
  const { from, to } = e.detail;
  // The shell filling in the tab a link left out (`#/dns` → `#/dns/general`) changes nothing on
  // screen, and must not cut short the switch that is playing. The hash is already the new one.
  const next = location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[1] || null;
  if (from === to && from === shown.pageId && next === shown.tab) return;
  flights.forEach((end) => end());
  pending = null;
  if (calm()) return;
  const page = document.querySelector(PAGE);
  const root = from === to ? page?.querySelector(':scope > .shell__stage') : page;
  if (!root) return;
  pending = { from, to, ...snapshot(root, page, from !== to) };
}

// The old page or tab, as it stands, for the switch to play over the new one.
function snapshot(root, page, withTitle) {
  const crumb = withTitle && document.querySelector('.crumb');
  const at = boxOf(page);
  return {
    box: boxOf(root),
    copy: cloneLive(root),
    coats: [...root.querySelectorAll(GLASS)].map(coatOf),
    tiles: slabs(root).map((t) => {
      const b = boxOf(t);
      return { h: t.offsetHeight, x: b.x - at.x, y: b.y - at.y, w: b.w };
    }),
    crumb: crumb && {
      title: crumb.querySelector('.crumb__title')?.cloneNode(true),
      group: crumb.querySelector('.crumb__group')?.cloneNode(true),
    },
  };
}

// A menu on the page that switches what the cards show without changing the address (a
// floating Segmented, styled as the tab row: 信道分析's bands) plays the same ripple as the tab
// row, from the button chosen. `change` sets the new state; it is committed at once so that the
// ripple can run over the new content.
export function rippleSwap(button, change) {
  const page = document.querySelector(PAGE);
  const stage = page?.querySelector(':scope > .shell__stage');
  if (!stage || calm() || !stage.contains(button)) return change();
  flights.forEach((end) => end());
  const shot = snapshot(stage, page, false);
  flushSync(change);
  if (!button.isConnected) return;
  ripple(shot, page, button);
}

// A tab that draws only a bare "正在读取" while its data loads (no card around it: the wizard's
// forms, for one) would leave the ripple nothing to carry: the old cards would fade and the new
// ones pop in after. The old tab stays on screen instead, standing in for the new one, until its
// cards are there (or it gives up waiting); then the ripple runs as usual.
const WAIT = 2500;
const bare = (stage) => !slabs(stage).length && !!stage.querySelector('.loading');
function ripple(shot, page, from = null) {
  const stage = page.querySelector(':scope > .shell__stage');
  if (!stage) return;
  if (!bare(stage)) return splash(shot, page, from);
  const ghost = shot.copy.ghost;
  ghostly(ghost);
  const pb = boxOf(page);
  const placed = getComputedStyle(page).position === 'static';
  if (placed) page.style.position = 'relative';
  Object.assign(ghost.style, { position: 'absolute', left: `${shot.box.x - pb.x}px`, top: `${shot.box.y - pb.y}px`, width: `${shot.box.w}px` });
  page.append(ghost);
  shot.copy.fixes.forEach((fix) => fix());
  stage.style.visibility = 'hidden';
  let done = false;
  const stop = () => {
    if (done) return false;
    done = true;
    mo.disconnect();
    clearTimeout(timer);
    flights.delete(stop);
    ghost.remove();
    stage.style.removeProperty('visibility');
    if (placed) page.style.removeProperty('position');
    return true;
  };
  // Another switch: the old tab simply goes.
  flights.add(stop);
  const go = () => stop() && page.isConnected && splash(shot, page, from?.isConnected ? from : null);
  const mo = new MutationObserver(() => !bare(stage) && go());
  mo.observe(stage, { childList: true, subtree: true });
  const timer = setTimeout(go, WAIT);
}

// Another tab of the same page: a drop falls in under the chosen tab and its ripple carries the
// new content through the cards.
function splash(shot, page, from = null) {
  const stage = page.querySelector(':scope > .shell__stage');
  if (!stage) return;
  const tiles = slabs(stage);
  const olds = slabs(shot.copy.ghost);
  dressAll(stage, shot.coats);
  tiles.forEach(settle);

  // Where the drop falls in: under the chosen tab, at the foot of the tab row. On a phone the
  // tabs are a picker; the drop then falls at the top of the first card.
  const chip = from || page.querySelector(':scope > .tabs .chip[aria-current]');
  const row = (chip?.closest('.tabs, .segmented--float') || chip)?.getBoundingClientRect();
  const sb = stage.getBoundingClientRect();
  const c = chip?.getBoundingClientRect();
  const origin = c ? { x: c.left + c.width / 2, y: row.bottom } : { x: sb.left + 40, y: sb.top - 8 };

  // How far the ripple has to go: across what shows of the stage, from the drop to the far corner
  // of the window. Not to the furthest card: a long list running far below the window would make
  // the wave rush through everything in view, so one tab would ripple much faster than the next.
  // Below the window nothing is seen; it is let go when the wave ends. The cards' boxes (at the
  // taller of their two heights, as they ease between them) only time when the crest reaches them.
  const boxes = tiles.map((t, i) => {
    const b = boxOf(t);
    return { ...b, h: Math.max(b.h, shot.tiles[i]?.h || 0) };
  });
  const top = Math.max(0, sb.top);
  const seen = { x: sb.left, y: top, w: sb.width, h: Math.max(0, innerHeight - top) };
  const reach = Math.max(240, farOf(origin, seen)) + 30;
  const spread = Math.min(1050, Math.max(640, reach / 1.5));
  const when = (d) => DROP + waveAt(d / reach) * spread; // ms after the switch the crest gets to d

  stage.dataset.ripple = '';
  const wave = stage.animate({ '--ripple-r': ['0px', `${reach}px`] }, { duration: spread, delay: DROP, easing: WAVE, fill: 'both' });
  const local = (el) => {
    const b = el.getBoundingClientRect();
    el.style.setProperty('--ripple-x', `${origin.x - b.left}px`);
    el.style.setProperty('--ripple-y', `${origin.y - b.top}px`);
  };
  const marked = [];
  const mark = (el) => {
    local(el);
    marked.push(el);
  };
  const extras = [];
  // `late`: ms into the switch, for a card that joins the wave while it is already spreading.
  // The ring itself, in the glass, under the content.
  const ring = (tile, late = 0) => {
    const body = tile.querySelector(':scope > .glass__body');
    if (!body) return;
    const el = document.createElement('i');
    el.className = 'glass__ripple';
    body.append(el);
    el.animate({ opacity: [1, 1, 0], offset: [0, 0.55, 1] }, { duration: spread, delay: DROP - late, fill: 'both' });
    extras.push(el);
  };
  // Each line lifts a touch as the crest passes under it.
  const lift = (tile, late = 0) => {
    for (const line of linesOf(tile)) {
      const at = when(reachOf(origin, boxOf(line))) - late;
      if (late && at < 0) continue; // passed already: it rose in instead
      line.animate(
        { translate: ['0 0', '0 -3px', '0 0'], scale: [1, 1.012, 1], offset: [0, 0.35, 1] },
        { duration: 440, delay: at - 30, easing: 'ease-out' },
      );
    }
  };
  const start = performance.now();
  const joined = new WeakSet(tiles);

  tiles.forEach((tile, i) => {
    const was = shot.tiles[i];
    const old = olds[i];
    const hit = when(reachOf(origin, boxes[i]));
    mark(tile);
    tile.querySelectorAll(':scope > .tile__head, :scope > .tile__body').forEach(mark);
    if (was && old) {
      // The card stays and keeps its frost; it eases to its new height (or holds the old one
      // while its content is still reading). The old content lies over the new, inside it.
      if (reading(tile)) hold(tile, was.h);
      else grow(tile, was.h, tile.offsetHeight);
      const veil = document.createElement('div');
      veil.className = 'tile__was';
      veil.setAttribute('aria-hidden', 'true');
      veil.inert = true;
      veil.style.position = 'absolute';
      for (const part of [...old.children]) if (!part.classList.contains('glass__body')) veil.append(part);
      tile.append(veil);
      extras.push(veil);
      // Where the wave strikes, the card gives a little and springs back.
      const o = `${origin.x - boxes[i].x}px ${origin.y - boxes[i].y}px`;
      tile.animate(
        { scale: [1, 0.992, 1.003, 1], transformOrigin: [o, o, o, o], offset: [0, 0.22, 0.55, 1] },
        { duration: 560, delay: hit, easing: 'ease-out' },
      );
    } else {
      // A card of its own: it pours down from its top edge as the wave reaches it.
      tile.animate({ scale: ['1 .9', '1 1'], transformOrigin: ['50% 0', '50% 0'] }, { duration: 520, delay: hit - 40, easing: GLIDE, fill: 'backwards' });
    }
    ring(tile);
    lift(tile);
  });

  // Cards the old tab had and the new one has not: they fade where they were as the wave
  // reaches them. Anything else on the stage, off the cards, comes in as the wave passes.
  const placed = getComputedStyle(page).position === 'static';
  if (placed) page.style.position = 'relative';
  const pb = boxOf(page);
  olds.slice(tiles.length).forEach((old, k) => {
    const was = shot.tiles[tiles.length + k];
    ghostly(old);
    Object.assign(old.style, { position: 'absolute', left: `${was.x}px`, top: `${was.y}px`, width: `${was.w}px` });
    page.append(old);
    const hit = when(reachOf(origin, { x: pb.x + was.x, y: pb.y + was.y, w: was.w, h: was.h }));
    old.animate({ '--presence': [1, 0], scale: [1, 0.97] }, { duration: 300, delay: hit, easing: 'ease-in', fill: 'forwards' });
    extras.push(old);
  });
  for (const el of stage.querySelectorAll(':scope > :not(.bento), :scope > .bento > :not(.tile)')) {
    if (el.matches(TILE) || el.querySelector(TILE) || (from && el.contains(from))) continue;
    const hit = when(reachOf(origin, boxOf(el)));
    el.animate(holdsGlass(el) ? { scale: [0.96, 1] } : { opacity: [0, 1], scale: [0.98, 1] }, { duration: 420, delay: hit - 40, easing: GLIDE, fill: 'backwards' });
  }
  shot.copy.fixes.forEach((fix) => fix());

  // A card that turns up while the wave is still on its way to where it stands (its data came a
  // beat late) joins it: the crest brings its content in, as for the cards that were there.
  const self = {
    stage,
    join(tile) {
      const late = performance.now() - start;
      // Mounted again (StrictMode, in development): it has set its own rise going once more.
      if (joined.has(tile)) {
        queueMicrotask(() => {
          settle(tile);
          lift(tile, late);
        });
        return true;
      }
      const b = boxOf(tile);
      // What shows of it must lie within the ripple's reach (below the window, it doesn't matter),
      // and the crest must still have a fair part of it to cross.
      const shows = { ...b, h: Math.min(b.h, innerHeight - b.y) };
      const far = farOf(origin, shows);
      if (shows.h <= 0 || far > reach || when(far) < late + 160) return false;
      joined.add(tile);
      mark(tile);
      tile.querySelectorAll(':scope > .tile__head, :scope > .tile__body').forEach(mark);
      const hit = Math.max(late, when(reachOf(origin, b)));
      tile.animate({ scale: ['1 .9', '1 1'], transformOrigin: ['50% 0', '50% 0'] }, { duration: 520, delay: hit - late - 40, easing: GLIDE, fill: 'backwards' });
      ring(tile, late);
      // After the tile's own rise has been set going (Tile, right after this), in its place: lines
      // the crest has passed already rise in at once; the crest brings in the rest.
      queueMicrotask(() => {
        settle(tile);
        for (const line of linesOf(tile)) {
          if (when(reachOf(origin, boxOf(line))) > late) continue;
          line.animate({ opacity: [0, 1], translate: ['0 8px', '0 0'] }, { duration: 380, easing: GLIDE, fill: 'backwards' });
        }
        lift(tile, late);
      });
      return true;
    },
  };
  live = self;

  until(DROP + spread + 60, () => {
    if (live === self) live = null;
    wave.cancel();
    delete stage.dataset.ripple;
    for (const el of marked) {
      el.style.removeProperty('--ripple-x');
      el.style.removeProperty('--ripple-y');
    }
    extras.forEach((el) => el.remove());
    if (placed) page.style.removeProperty('position');
  });

  // Cards that turn up a beat late (their data still loading) come frosted, and join the wave if it
  // has yet to reach them, or else rise gently.
  aim({
    x: 0,
    y: 8,
    blur: 0,
    ms: 900,
    then: (tile, order) => {
      dress(tile, coatFor(shot.coats, tile, order));
      if (shot.tiles[order] && reading(tile)) hold(tile, shot.tiles[order].h);
      live?.stage.contains(tile) && live.join(tile);
    },
  });
}

// Another page.
function reel(shot, page, dir, jump) {
  const reach = Math.min(40 + 8 * (jump - 1), 76);
  const side = dir > 0 ? 'top' : 'bottom';

  // The old page drifts away against the move, sinking back a little, and fades.
  const ghost = shot.copy.ghost;
  ghostly(ghost);
  Object.assign(ghost.style, {
    position: 'fixed',
    left: shot.box.x + 'px',
    top: shot.box.y + 'px',
    width: shot.box.w + 'px',
    zIndex: 3,
    transformOrigin: `50% ${dir > 0 ? '0%' : '100%'}`,
  });
  document.querySelector('.shell__main')?.append(ghost);
  shot.copy.fixes.forEach((fix) => fix());
  until(340, () => ghost.remove());
  ghost.animate(
    { transform: ['none', `translateY(${-dir * reach * 0.55}px) scale(.97)`] },
    { duration: 320, easing: AWAY, fill: 'forwards' },
  );
  const fade = { duration: 260, easing: 'cubic-bezier(.2, .4, .6, 1)', fill: 'forwards' };
  for (const { el, glass } of surfaces(ghost)) el.animate(glass ? { '--presence': [1, 0] } : { opacity: [1, 0] }, fade);

  // The new page comes in along it, frosted from the first frame: the tab row first, then the
  // slabs, all one distance. Coming up from below, each slab starts a beat after the one above,
  // so they spread apart as they come; coming down from above they move as one, since a later
  // slab would run into the one before it. Content sharpens as it lands; nothing is blurred.
  // A slab still reading keeps the height of the card it replaces (as far as the screen goes).
  const room = (tile, h) => Math.min(h, innerHeight - tile.getBoundingClientRect().top - 16);
  aim({
    x: 0,
    y: dir * reach,
    blur: 0,
    stagger: dir > 0 ? 50 : 0,
    slab: true,
    ms: 1000,
    then: (tile, order) => {
      dress(tile, coatFor(shot.coats, tile, order));
      const was = shot.tiles[order] || shot.tiles[0];
      if (was && reading(tile)) hold(tile, room(tile, was.h));
      edge(tile, side, 720, dir > 0 ? Math.min(order, 6) * 50 : 0);
    },
  });
  dressAll(page, shot.coats);
  const row = page.querySelector(':scope > .tabs, :scope > .tab-picker');
  row?.animate({ transform: [`translateY(${dir * reach}px)`, 'none'] }, { duration: 680, easing: GLIDE, fill: 'backwards' });
  slabs(page).forEach((tile, i) => {
    settle(tile);
    arrive(tile, i);
    if (!reading(tile)) rise(linesOf(tile), 90 + (dir > 0 ? Math.min(i, 4) * 60 : 0));
  });

  // The title turns over like a counter: the old name rolls away, the new one rolls in. The plate
  // behind it takes the new width at once; easing it would squeeze a longer name onto two lines.
  const crumb = document.querySelector('.crumb');
  if (!crumb || !shot.crumb) return;
  const turn = (el, old) => {
    if (!el || !old || old.textContent === el.textContent) return;
    Object.assign(old.style, {
      position: 'absolute',
      left: el.offsetLeft + 'px',
      top: el.offsetTop + 'px',
      margin: '0',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
    });
    old.setAttribute('aria-hidden', 'true');
    old.removeAttribute('id');
    crumb.append(old);
    old.animate({ transform: ['none', `translateY(${-dir * 0.5}em)`], opacity: [1, 0] }, { duration: 240, easing: AWAY, fill: 'forwards' });
    until(260, () => old.remove());
    el.animate({ transform: [`translateY(${dir * 0.6}em)`, 'none'], opacity: [0, 1] }, { duration: 520, delay: 60, easing: GLIDE, fill: 'backwards' });
  };
  turn(crumb.querySelector('.crumb__group'), shot.crumb.group);
  turn(crumb.querySelector('.crumb__title'), shot.crumb.title);
}

// Shell: copy the old page or tab as the route changes, and play the switch once the new one is in.
export function useSwitchMotion(pageId, tab) {
  const was = useRef({ pageId, tab });
  useEffect(() => {
    addEventListener('panel-leave', onLeave);
    return () => {
      removeEventListener('panel-leave', onLeave);
      flights.forEach((end) => end());
      pending = null;
    };
  }, []);
  // Runs after the zoom's own layout effect (usePageZoom is called first), so a zoom that has
  // started is seen here.
  useLayoutEffect(() => {
    const from = was.current;
    was.current = shown = { pageId, tab };
    const shot = pending;
    pending = null;
    if (!shot || (from.pageId === pageId && from.tab === tab) || calm()) return;
    const page = document.querySelector(PAGE);
    if (!page || shot.to !== pageId) return;
    if (from.pageId === pageId) {
      if (shot.from === pageId) ripple(shot, page);
      return;
    }
    if (zooming() || shot.from !== from.pageId) return;
    const order = pageGroups().flatMap((g) => g.pages.map((p) => p.id));
    const a = order.indexOf(from.pageId);
    const b = order.indexOf(pageId);
    reel(shot, page, a >= 0 && b >= 0 && b < a ? -1 : 1, a < 0 || b < 0 ? 1 : Math.abs(b - a));
  }, [pageId, tab]); // eslint-disable-line react-hooks/exhaustive-deps
}
