// Arranging the overview by hand: dragging tiles (or moving them with the keyboard) while the
// others make room. Moved here unchanged from the old Overview.jsx, with tiles known by their key.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { coverOf, moveTo, setSpan, shareSpans, snapSpan } from '../../lib/overview/layout.js';
import { spansOf } from '../../lib/overview/catalog.js';

export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

// Arranging: tiles are dragged by their handle (or anywhere on the header with a mouse), and
// the others make room. The dragged tile follows the pointer through `translate`; the others
// glide from where they were to where they now sit. Glass reads its own box every frame, so
// moving it is safe; its opacity is never touched.
// A tile's right edge is dragged (or moved with the arrow keys) to make it wider or narrower: it
// snaps to the widths its type allows and eases to each one, while the others make room (or, in a
// full row, the tile beside it gives or takes the difference).
export function useArrange(grid, layout, change) {
  const drag = useRef(null);
  const sizing = useRef(null);
  const before = useRef(null);
  const refocus = useRef(null);

  const items = () => [...(grid.current?.children || [])].filter((el) => el.dataset.id);
  const place = (el) => {
    const g = grid.current.getBoundingClientRect();
    return { left: g.left + el.offsetLeft, top: g.top + el.offsetTop };
  };
  const commit = (next) => {
    if (next === layout) return;
    const rects = new Map();
    for (const el of items()) rects.set(el.dataset.id, el.getBoundingClientRect());
    before.current = rects;
    change(next);
  };

  // Where the dragged tile is drawn: under the pointer, at the spot it was picked up by.
  const follow = () => {
    const d = drag.current;
    if (!d?.el.isConnected) return;
    const at = place(d.el);
    d.el.style.translate = `${d.x - d.grabX - at.left}px ${d.y - d.grabY - at.top}px`;
  };

  useLayoutEffect(() => {
    const rects = before.current;
    before.current = null;
    if (!rects) return;
    const still = calm();
    for (const el of items()) {
      const id = el.dataset.id;
      if (drag.current?.id === id) continue;
      const old = rects.get(id);
      if (!old) continue;
      el.getAnimations().forEach((a) => a.id === 'arrange' && a.cancel());
      if (still) continue;
      const now = place(el);
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      // A tile made wider or narrower eases to its new width as well (its left edge stays put
      // while it does: a grid item given a width sits at the start of its area).
      const w = el.offsetWidth;
      const dw = Math.abs(old.width - w) >= 1;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && !dw) continue;
      const from = { transform: `translate(${dx}px, ${dy}px)` };
      const to = { transform: 'none' };
      if (dw) {
        from.width = old.width + 'px';
        to.width = w + 'px';
      }
      const a = el.animate([from, to], { duration: 380, easing: EASE });
      a.id = 'arrange';
    }
    follow();
    if (refocus.current) {
      const el = grid.current?.querySelector(`[data-id="${refocus.current}"]`);
      (el?.querySelector('.tile__grip') || el?.querySelector('button'))?.focus({ preventScroll: true });
      refocus.current = null;
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // The order at drop time is the one to read from; a ref keeps the handlers current.
  const latest = useRef(layout);
  latest.current = layout;

  const hover = () => {
    const d = drag.current;
    const target = items().find((el) => el !== d.el && inside(el.getBoundingClientRect(), d.x, d.y));
    if (d.block && d.block !== target?.dataset.id) d.block = null;
    if (!target || target.dataset.id === d.block) return;
    const order = latest.current.tiles.map((t) => t.key);
    const to = order.indexOf(target.dataset.id);
    if (to === order.indexOf(d.id)) return;
    d.block = target.dataset.id;
    commit(moveTo(latest.current, d.id, to));
  };

  // Near the top or bottom of the scrolling page, the page scrolls along.
  const scroll = () => {
    const d = drag.current;
    if (!d?.active) return;
    const main = grid.current?.closest('.shell__main');
    if (main) {
      const r = main.getBoundingClientRect();
      const edge = 72;
      const v = d.y < r.top + edge ? -(r.top + edge - d.y) : d.y > r.bottom - edge ? d.y - (r.bottom - edge) : 0;
      if (v) {
        main.scrollTop += Math.max(-18, Math.min(18, v / 4));
        follow();
        hover();
      }
    }
    d.frame = requestAnimationFrame(scroll);
  };

  const end = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    cancelAnimationFrame(d.frame);
    d.el.removeEventListener('pointermove', d.move);
    d.el.removeEventListener('pointerup', end);
    d.el.removeEventListener('pointercancel', end);
    if (!d.active) return;
    const from = d.el.style.translate;
    d.el.style.translate = '';
    delete d.el.dataset.dragging;
    if (!calm() && from)
      d.el.animate([{ translate: from }, { translate: '0 0' }], { duration: 320, easing: EASE }).id = 'arrange';
  };

  const start = (e) => {
    if (e.button !== 0 || drag.current || sizing.current) return;
    const el = e.currentTarget;
    const grip = e.target.closest('.tile__grip');
    if (!grip && (e.pointerType !== 'mouse' || e.target.closest('button, a, input'))) return;
    if (!grip && !e.target.closest('.tile__head')) return;
    e.preventDefault();
    el.getAnimations().forEach((a) => a.id === 'arrange' && a.finish());
    const r = el.getBoundingClientRect();
    const d = {
      id: el.dataset.id,
      el,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      sx: e.clientX,
      sy: e.clientY,
      grabX: e.clientX - r.left,
      grabY: e.clientY - r.top,
      active: false,
    };
    d.move = (ev) => {
      if (ev.pointerId !== d.pointer) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      if (!d.active) {
        if (Math.hypot(d.x - d.sx, d.y - d.sy) < 4) return;
        d.active = true;
        el.dataset.dragging = '';
        d.frame = requestAnimationFrame(scroll);
      }
      follow();
      hover();
    };
    drag.current = d;
    el.setPointerCapture(e.pointerId);
    el.addEventListener('pointermove', d.move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  // The handle also moves with the arrow keys, Home and End.
  const key = (e, id) => {
    const order = latest.current.tiles.map((t) => t.key);
    const i = order.indexOf(id);
    const to = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: order.length - 1 }[
      e.key
    ];
    if (to == null) return null;
    e.preventDefault();
    if (to < 0 || to >= order.length || to === i) return null;
    refocus.current = id;
    const next = moveTo(latest.current, id, to);
    commit(next);
    return next;
  };

  // The grid as it is drawn now: how many columns, how wide, how far apart.
  const measure = () => {
    const cs = getComputedStyle(grid.current);
    const tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter(Number.isFinite);
    return { cols: tracks.length, col: tracks[0] || 0, gap: parseFloat(cs.columnGap) || 0 };
  };

  // What moving a tile's edge can do. In a full row the edge it shares with the tile after it is
  // shared: one grows as the other shrinks, so the row stays full; the tile can still be made a
  // full row on its own (the other then moves down, at the width it had). Anywhere else the tile
  // grows into the room left at the end of its row, or pushes what follows down to the next.
  // `spans`: the widths on offer; `apply(span)`: the arrangement with the tile at one of them.
  const plan = (id, cols) => {
    const find = (key) => latest.current.tiles.find((t) => t.key === key);
    const tile = find(id);
    if (!tile) return null;
    const all = spansOf(tile.type);
    const alone = { spans: all, apply: (span) => setSpan(latest.current, id, span) };
    const list = items();
    const i = list.findIndex((el) => el.dataset.id === id);
    const row = (el) => el && Math.abs(el.offsetTop - list[i].offsetTop) < 1;
    const next = list[i + 1];
    if (i < 0 || !row(next)) return alone;
    let last = next;
    for (let j = i + 2; row(list[j]); j++) last = list[j];
    if (last.offsetLeft + last.offsetWidth < grid.current.clientWidth - 1) return alone;
    const other = find(next.dataset.id);
    const pairs = other && shareSpans(tile.type, tile.span, other.type, other.span, cols);
    if (!pairs || pairs.size < 2) return alone;
    const spans = all.filter((s) => pairs.has(s) || coverOf(s, cols) >= cols);
    return {
      spans,
      other,
      apply: (span) => setSpan(setSpan(latest.current, id, span), other.key, pairs.get(span) ?? other.span),
    };
  };

  // Dragging the right edge. The width is measured from where the tile's left edge was when the
  // drag began, not where it is now: a tile grown too wide for its row moves down to the next
  // one, and measuring from there would make it grow again, or flick back and forth. What the
  // edge can do is worked out once, at the start. `done` hears the widths it was left at (the
  // tile's, and the tile beside it with its own when that changed too), when they are new.
  const resize = (e, id, done) => {
    if (e.button !== 0 || drag.current || sizing.current || !grid.current) return;
    const at = measure();
    if (at.cols < 2) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const el = handle.closest('[data-id]');
    if (!el) return;
    for (const x of items()) x.getAnimations().forEach((a) => a.id === 'arrange' && a.finish());
    const p = plan(id, at.cols);
    if (!p) return;
    const span = (key) => latest.current.tiles.find((t) => t.key === key)?.span;
    const r = el.getBoundingClientRect();
    const s = { handle, el, pointer: e.pointerId, left: r.left, reach: r.right - e.clientX, from: span(id), span: span(id) };
    s.move = (ev) => {
      if (ev.pointerId !== s.pointer) return;
      const to = snapSpan(p.spans, ev.clientX + s.reach - s.left, at, s.span, 10);
      if (to === s.span) return;
      s.span = to;
      commit(p.apply(to));
    };
    s.end = (ev) => {
      if (ev.pointerId !== s.pointer || sizing.current !== s) return;
      sizing.current = null;
      handle.removeEventListener('pointermove', s.move);
      handle.removeEventListener('pointerup', s.end);
      handle.removeEventListener('pointercancel', s.end);
      handle.removeEventListener('lostpointercapture', s.end);
      delete el.dataset.resizing;
      if (grid.current) delete grid.current.dataset.resizing;
      if (s.span === s.from) return;
      const moved = p.other && span(p.other.key) !== p.other.span;
      done?.(s.span, moved ? { key: p.other.key, type: p.other.type, span: span(p.other.key) } : null);
    };
    sizing.current = s;
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener('pointermove', s.move);
    handle.addEventListener('pointerup', s.end);
    handle.addEventListener('pointercancel', s.end);
    handle.addEventListener('lostpointercapture', s.end);
    el.dataset.resizing = '';
    grid.current.dataset.resizing = '';
  };

  // The edge with the keyboard: the arrow keys step through the widths on offer, Home and End go
  // to the narrowest and the widest. The handle is a slider, so a screen reader reads the tile's
  // new width; `done` hears about the tile beside it, when that changed too.
  const resizeKey = (e, id, done) => {
    const to = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -Infinity, End: Infinity }[e.key];
    if (to == null || !grid.current) return;
    e.preventDefault();
    const p = plan(id, measure().cols);
    const tile = latest.current.tiles.find((t) => t.key === id);
    if (!p || !tile) return;
    const i = p.spans.indexOf(tile.span);
    const span = p.spans[Math.max(0, Math.min(p.spans.length - 1, Number.isFinite(to) ? i + to : to < 0 ? 0 : p.spans.length - 1))];
    if (span === tile.span) return;
    const next = p.apply(span);
    commit(next);
    const after = p.other && next.tiles.find((t) => t.key === p.other.key);
    if (after && after.span !== p.other.span) done?.(after);
  };

  useEffect(() => () => drag.current && cancelAnimationFrame(drag.current.frame), []);
  // The tile whose handle takes the focus once the next arrangement is on screen (after a removal,
  // its neighbour's).
  const focusAfter = (id) => {
    refocus.current = id;
  };
  return { start, key, resize, resizeKey, commit, focusAfter };
}
