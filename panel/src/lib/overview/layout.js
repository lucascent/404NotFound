// Overview layouts keep the user's tile order, widths, options and stable keys on the router.
// The browser caches the same v2 format and can migrate v1 arrangements.
import { TYPES, TYPE_IDS, cleanOpts, known, spansOf } from './catalog.js';

// Desktop rows use twelve columns. Narrow screens wrap the same sequence in CSS.
export const DEFAULT_LAYOUT = [
  [['stats', 12]],
  [['wan', 5], ['traffic', 7]],
  [['ports', 12]],
  [['cpu', 5], ['system', 7]],
  [['devices', 8], ['resources', 4]],
  [['services', 6], ['events', 6]],
  [['lan', 4], ['vpn', 4], ['connections', 4]],
].flatMap((tiles, row) => tiles.map(([type, span]) => ({ key: type, type, span, row })));

export const KEY = 'openwrt-panel.overview.v2';
// Version 1 (`{order, hidden, span}`, per browser). Read once to carry the arrangement over.
export const OLD_KEY = 'openwrt-panel.overview';
const V1_TYPES = ['wan', 'traffic', 'ports', 'system', 'resources', 'wireless', 'lan', 'devices'];
export const MAX_TILES = 40;
export const MAX_COPIES = 6;

export const typeOf = (key) => String(key).replace(/-\d+$/, '');
const KEY_FORMAT = /^[a-z]+(?:-(?:[2-9]|[1-9]\d))?$/;

// The width to use for `type`: `span` if the type allows it, else its usual width.
function fit(type, span) {
  const allowed = spansOf(type);
  const n = Number(span);
  return allowed.includes(n) ? n : TYPES[type].span;
}

function cleanTile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type ?? '');
  if (!known(type)) return null;
  const key = String(raw.key ?? type);
  if (!KEY_FORMAT.test(key) || typeOf(key) !== type) return null;
  if (!TYPES[type].multi && key !== type) return null;
  const tile = { key, type, span: fit(type, raw.span) };
  const opts = cleanOpts(type, raw.opts);
  if (opts) tile.opts = opts;
  return tile;
}

const sortSeen = (set) => TYPE_IDS.filter((t) => set.has(t));
const copy = ({ key, type, span, opts }) => (opts ? { key, type, span, opts } : { key, type, span });

// Copy the default tiles into a new editable layout.
export function fresh(defaults, seen = []) {
  const types = new Set([...seen.filter(known), ...defaults.map((d) => d.type)]);
  return { v: 2, tiles: defaults.map(copy), seen: sortSeen(types) };
}

const isV1 = (saved) => saved && typeof saved === 'object' && saved.v == null && Array.isArray(saved.order);

// Version 1 kept every tile in `order` (hiding some); the visible ones keep their order and width.
function migrate(saved) {
  const order = [...new Set(saved.order)].filter((id) => V1_TYPES.includes(id));
  for (const id of V1_TYPES) {
    if (order.includes(id)) continue;
    const before = V1_TYPES.slice(0, V1_TYPES.indexOf(id)).reverse().find((p) => order.includes(p));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  }
  const hidden = Array.isArray(saved.hidden) ? saved.hidden : [];
  return {
    v: 2,
    tiles: order.filter((id) => !hidden.includes(id)).map((id) => ({ key: id, type: id, span: saved.span?.[id] })),
    seen: V1_TYPES,
  };
}

// Puts the default tiles of types not yet seen into `tiles`, in place: each run of them that
// shares a default row goes in together, after the tile that comes before it by default.
function insertUnseen(tiles, defaults, unseen) {
  const runs = [];
  defaults.forEach((d, i) => {
    if (!unseen.has(d.type)) return;
    const run = runs.at(-1);
    if (run && run.row === d.row && run.end === i - 1) {
      run.items.push(d);
      run.end = i;
    } else runs.push({ row: d.row, start: i, end: i, items: [d] });
  });
  for (const run of runs) {
    let at = 0;
    for (let i = run.start - 1; i >= 0; i--) {
      const k = tiles.findIndex((t) => t.key === defaults[i].key);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    tiles.splice(at, 0, ...run.items.map(copy));
  }
}

// Any saved layout (version 1 or 2, from the router or this browser, or nothing) fitted to this
// version and this router: unknown tiles and broken entries dropped, widths and settings checked,
// V1 gains the newer default types once. Tiles without readings are kept;
// the page decides how to draw them.
export function normalize(saved, defaults = []) {
  const legacy = isV1(saved);
  const src = legacy ? migrate(saved) : saved;
  if (!src || typeof src !== 'object' || src.v !== 2 || !Array.isArray(src.tiles)) return fresh(defaults);
  const tiles = [];
  const keys = new Set();
  const copies = {};
  for (const raw of src.tiles) {
    const tile = cleanTile(raw);
    if (!tile || keys.has(tile.key) || tiles.length >= MAX_TILES) continue;
    copies[tile.type] = (copies[tile.type] || 0) + 1;
    if (copies[tile.type] > MAX_COPIES) continue;
    keys.add(tile.key);
    tiles.push(tile);
  }
  const seen = new Set([...(Array.isArray(src.seen) ? src.seen.filter(known) : []), ...tiles.map((t) => t.type)]);
  // V1 never offered the newer tiles. A saved V2 arrangement is already complete.
  if (legacy) {
    const unseen = new Set(defaults.filter((d) => !seen.has(d.type)).map((d) => d.type));
    insertUnseen(tiles, defaults, unseen);
    unseen.forEach((t) => seen.add(t));
  }
  return { v: 2, tiles, seen: sortSeen(seen) };
}

const tileText = (tiles) => JSON.stringify(tiles.map(copy));
export const same = (a, b) => tileText(a.tiles) === tileText(b.tiles) && a.seen.join() === b.seen.join();
export const isDefault = (layout, defaults) => tileText(layout.tiles) === tileText(defaults);

// How the grid lays the tiles out: rows of indexes, a tile that doesn't fit wrapping to the next.
export function rowsOf(spans, cols = 12) {
  const rows = [];
  let row = [];
  let used = 0;
  spans.forEach((s, i) => {
    const w = Math.min(s, cols);
    if (row.length && used + w > cols) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(i);
    used += w;
  });
  if (row.length) rows.push(row);
  return rows;
}

export function nextKey(tiles, type) {
  if (!tiles.some((t) => t.key === type)) return type;
  for (let n = 2; n <= 99; n++) if (!tiles.some((t) => t.key === `${type}-${n}`)) return `${type}-${n}`;
  return null;
}

export const canAdd = (layout, type) =>
  known(type) &&
  layout.tiles.length < MAX_TILES &&
  (TYPES[type].multi
    ? layout.tiles.filter((t) => t.type === type).length < MAX_COPIES
    : !layout.tiles.some((t) => t.type === type));

// Adds a tile of `type` at the end, as wide as what is left in the last row when the type allows
// that, else its usual width on a row of its own. Returns the new layout and the tile's key.
export function add(layout, type, opts) {
  if (!canAdd(layout, type)) return null;
  const key = nextKey(layout.tiles, type);
  const rows = rowsOf(layout.tiles.map((t) => t.span));
  const last = rows.at(-1) || [];
  const used = last.reduce((a, i) => a + layout.tiles[i].span, 0);
  const room = used > 0 && used < 12 ? 12 - used : 0;
  const allowed = spansOf(type);
  const span = room && allowed.includes(room) ? room : TYPES[type].span;
  const tile = { key, type, span };
  const clean = cleanOpts(type, opts);
  if (clean) tile.opts = clean;
  const seen = new Set([...layout.seen, type]);
  return { layout: { ...layout, tiles: [...layout.tiles, tile], seen: sortSeen(seen) }, key };
}

export function remove(layout, key) {
  const tiles = layout.tiles.filter((t) => t.key !== key);
  return tiles.length === layout.tiles.length ? layout : { ...layout, tiles };
}

export function moveTo(layout, key, index) {
  const tile = layout.tiles.find((t) => t.key === key);
  if (!tile) return layout;
  const tiles = layout.tiles.filter((t) => t !== tile);
  tiles.splice(Math.max(0, Math.min(tiles.length, index)), 0, tile);
  return { ...layout, tiles };
}

// The tile at `span`, when its type allows that width.
export function setSpan(layout, key, span) {
  const tile = layout.tiles.find((t) => t.key === key);
  if (!tile || tile.span === span || !spansOf(tile.type).includes(span)) return layout;
  return { ...layout, tiles: layout.tiles.map((t) => (t === tile ? { ...t, span } : t)) };
}

// How many of the grid's columns a tile `span` wide covers: its span on twelve columns; on the six
// between 1180 and 860 (ui.css, overview.css) a third, a half, two thirds or all of them; one
// below that.
export const coverOf = (span, cols) => (cols >= 12 ? span : cols === 6 ? ({ 4: 2, 8: 4, 12: 6 }[span] ?? 3) : 1);

// The width for a tile whose right edge is being dragged to `width` pixels from its left edge, on a
// grid of `cols` columns `col` pixels wide and `gap` apart: of the `allowed` widths, the one whose
// edge lands nearest. Widths that look the same on this grid (5, 6 and 7 on six columns) keep the
// tile's own, or else the one truest to the look (6 for a half). The tile lets go of `current`
// only once another width is `stick` pixels nearer, so an edge held halfway between two doesn't
// flicker.
export function snapSpan(allowed, width, { cols, col, gap }, current, stick = 0) {
  const px = (s) => {
    const n = coverOf(s, cols);
    return n * col + (n - 1) * gap;
  };
  const off = (s) => Math.abs(px(s) - width);
  const best = allowed.reduce((a, s) => {
    if (a == null) return s;
    const d = off(s) - off(a);
    if (Math.abs(d) > 0.5) return d < 0 ? s : a;
    if (a === current || s === current) return current;
    return truth(s, cols) < truth(a, cols) ? s : a;
  }, null);
  if (best == null || best === current || coverOf(best, cols) === coverOf(current, cols)) return current;
  return off(current) - off(best) > stick ? best : current;
}
// How far a width's look on `cols` columns is from the width itself.
const truth = (s, cols) => Math.abs(s / 12 - coverOf(s, cols) / cols);

// The widths two tiles side by side can share, keeping the room they take together: for each width
// of the first (`type`, now `span`), the width the second (`other`, now `otherSpan`) is left with.
// The second keeps its own width where that still fits, or else the one truest to its look.
export function shareSpans(type, span, other, otherSpan, cols) {
  const room = coverOf(span, cols) + coverOf(otherSpan, cols);
  const out = new Map();
  for (const s of spansOf(type)) {
    const fits = spansOf(other).filter((x) => coverOf(x, cols) === room - coverOf(s, cols));
    if (!fits.length) continue;
    out.set(s, fits.includes(otherSpan) ? otherSpan : fits.reduce((a, x) => (truth(x, cols) < truth(a, cols) ? x : a)));
  }
  return out;
}

export function setOpts(layout, key, opts) {
  return {
    ...layout,
    tiles: layout.tiles.map((t) => {
      if (t.key !== key) return t;
      const clean = cleanOpts(t.type, opts);
      return clean ? { ...copy(t), opts: clean } : copy({ ...t, opts: undefined });
    }),
  };
}

// The default again, remembering what has been seen.
export const reset = (layout, defaults) => fresh(defaults, layout?.seen || []);

// This browser's copy. Version 1's key is read only while there is no version 2 copy.
export function loadLocal(storage = globalThis.localStorage) {
  try {
    const text = storage.getItem(KEY) ?? storage.getItem(OLD_KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// `null` forgets the copy (the overview follows the default). Version 1's copy goes either way.
export function saveLocal(layout, storage = globalThis.localStorage) {
  try {
    if (layout) storage.setItem(KEY, JSON.stringify(layout));
    else storage.removeItem(KEY);
    storage.removeItem(OLD_KEY);
  } catch {
    /* Not kept; the layout still applies until the page reloads. */
  }
}
