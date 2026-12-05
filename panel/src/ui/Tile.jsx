import { tr } from '../i18n/language.js';
import { useLayoutEffect, useRef } from 'react';
import { Glass } from '../components/Glass.jsx';
import { moveRows } from './rowMotion.js';

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const GLIDE = 'cubic-bezier(.16, 1, .3, 1)';

// Which way content is arriving just now. Switching page or tab (ui/switchMotion.js) points it
// along the move for a moment, so content that turns up a beat late (its code or data still
// loading) still comes from the side the switch came from; `slab` also brings the glass along.
let heading = null;
export function aim(h) {
  heading = h && { ...h, at: performance.now(), until: performance.now() + (h.ms ?? 900) };
}
const headed = () => (heading && performance.now() < heading.until ? heading : null);

// Content rises into place, one block after another. Only the content: the glass has its own
// fade (--presence), and nothing here sits above a backdrop, so opacity is safe. Right after a
// switch it comes in along the switch instead, out of focus, and sharpens as it lands.
export function rise(els, start = 0) {
  const h = headed();
  [...els].forEach((el, i) => {
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(
      h
        ? [
            { opacity: 0, transform: `translate(${h.x}px, ${h.y}px)`, filter: `blur(${h.blur ?? 5}px)` },
            { opacity: 1, transform: 'none', filter: 'blur(0)' },
          ]
        : [
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'none' },
          ],
      h
        ? { duration: 560, delay: start + Math.min(i, 9) * 24, easing: GLIDE, fill: 'backwards' }
        : { duration: 460, delay: start + Math.min(i, 6) * 45, easing: EASE, fill: 'backwards' },
    );
  });
}

// A slab arriving just after a switch: the switch hands it its frost (`then`: no fading in from
// clear glass) and, with `slab`, the glass itself slides in along the switch, each slab a beat
// after the one before.
export function arrive(tile, order) {
  const h = headed();
  if (!h || !tile.animate) return;
  h.then?.(tile, order);
  if (!h.slab) return;
  tile.getAnimations().forEach((a) => a.id === 'tile-arrive' && a.cancel());
  // One distance for every slab, so none catches up with the one before it; `stagger` is the
  // switch's to give (none when that would make a later slab run into an earlier one). A slab
  // that mounts after the switch is under way (its data came late) would set out behind the
  // others and run into them; it only rises the last few pixels, less than the gap between slabs.
  const late = performance.now() - h.at > 120;
  const a = tile.animate(
    { transform: [late ? 'translateY(12px)' : `translate(${h.x}px, ${h.y}px)`, 'none'] },
    late
      ? { duration: 460, easing: GLIDE, fill: 'backwards' }
      : { duration: 680, delay: Math.min(order, 6) * (h.stagger ?? 50), easing: GLIDE, fill: 'backwards' },
  );
  a.id = 'tile-arrive';
}

// Pages often draw one loading tile and then, once the data is in, entirely new tiles. The
// loading tile leaves a note as it goes; the first tile mounted right after takes over its
// glass (already visible, no second fade) and grows from its height.
let handoff = null;
export const steady = (tile) => {
  tile.style.setProperty('--presence', '1');
  // Styled once already (mounted at 0), it would still fade in over --presence's transition;
  // the glass is taken over, so it is there at once.
  getComputedStyle(tile).getPropertyValue('--presence');
  tile.getAnimations().forEach((a) => a.transitionProperty === '--presence' && a.finish());
  setTimeout(() => tile.style.removeProperty('--presence'), 900);
};
export const grow = (tile, from, to) => {
  tile.getAnimations().forEach((a) => a.id === 'tile-size' && a.cancel());
  if (Math.abs(to - from) <= 2) return;
  const a = tile.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 480, easing: EASE });
  a.id = 'tile-size';
};
// A slab that takes the place of a taller card while its own content is still loading keeps that
// card's height, instead of dropping to a short "正在读取" card and then shooting up when the data
// lands. Let go (easing to the real height) when the content arrives.
// A tile marked `nohold` (data-nohold: one whose data is meant to come late, among tiles that
// already have theirs) is never held: it would stand tall and empty beside finished neighbours.
export const hold = (tile, h) => {
  if (tile.hasAttribute('data-nohold')) return;
  if (h > tile.offsetHeight + 2) tile.style.minHeight = h + 'px';
};

// A tile whose data arrives after it is drawn: when its "正在读取" gives way to content, the
// tile's height eases from the old size to the new one and the content rises in, instead of
// the card jumping and the content appearing at once. A tile that arrives with content (a page
// opened, a tab switched) lets it rise in too, a beat after the tiles before it.
function useReveal(tileRef, bodyRef) {
  useLayoutEffect(() => {
    const tile = tileRef.current;
    const body = bodyRef.current;
    if (!tile || !body || !tile.animate || calm()) return undefined;
    let waiting = !!body.querySelector('.loading');
    // Its own height, not one an earlier mount is easing it through (StrictMode mounts twice in
    // development; the ease is started again below, from the same place).
    tile.getAnimations().forEach((a) => a.id === 'tile-size' && a.cancel());
    let last = tile.offsetHeight;
    // The note is kept, marked with the tile that took it: React's StrictMode mounts every tile
    // twice in development, and the second mount must take the same glass again, not slide in
    // as a stranger.
    const took =
      handoff && performance.now() - handoff.at < 120 && (!handoff.by || handoff.by === tile) ? handoff : null;
    if (took) took.by = tile;
    if (took) {
      steady(tile);
      if (!waiting) grow(tile, took.height, last);
      else hold(tile, took.height);
    }
    const order = took ? 0 : tile.parentElement ? [...tile.parentElement.children].indexOf(tile) : 0;
    if (!took) arrive(tile, order);
    if (!waiting) rise(body.children, Math.min(order, 4) * 60);
    const sizing = () => tile.getAnimations().some((a) => a.id === 'tile-size');
    // The height on screen: mid-ease it is the ease's, not the last settled one, so a change that
    // lands mid-ease carries on from where the card is instead of jumping back first.
    const shown = () => (sizing() ? tile.offsetHeight : last);
    const ro = new ResizeObserver(() => {
      if (!sizing()) last = tile.offsetHeight;
    });
    ro.observe(tile);
    // Mutations are reported before layout is observed, so `last` still holds the loading size.
    const mo = new MutationObserver((records) => {
      const now = !!body.querySelector('.loading');
      if (waiting && !now) {
        const from = shown();
        tile.getAnimations().forEach((a) => a.id === 'tile-size' && a.cancel());
        tile.style.minHeight = ''; // a hold (above) ends with the loading
        const to = tile.offsetHeight;
        grow(tile, from, to);
        rise(body.children);
        last = to;
      } else if (!waiting && !now && moveRows(records, body) === 'swap') {
        // Every row replaced at once: the tile eases to its new height, as after loading.
        const from = shown();
        tile.getAnimations().forEach((a) => a.id === 'tile-size' && a.cancel());
        const to = tile.offsetHeight;
        grow(tile, from, to);
        rise(body.querySelectorAll('.frow'));
        last = to;
      }
      waiting = now;
      // Drop the records for the leaving rows' copies put back just now.
      mo.takeRecords();
    });
    mo.observe(body, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
      if (waiting && !tile.hasAttribute('data-nohold')) handoff = { at: performance.now(), height: shown() };
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

// `lead` replaces the icon well (the overview's drag handle) and `tools` the side, while the
// overview is being arranged; `edge` is drawn after the body (the overview's width handle, at the
// right edge). Other props land on the glass.
export function Tile({ icon: Icon, title, side, span = 12, className = '', children, href, lead, tools, edge, bodyProps, nohold, ...rest }) {
  const tile = useRef(null);
  const body = useRef(null);
  useReveal(tile, body);
  return (
    <Glass
      ref={tile}
      tier="slab"
      set="pane"
      as="section"
      data-span={span}
      className={`pane tile ${className}`}
      aria-label={title}
      data-nohold={nohold ? '' : undefined}
      {...rest}
    >
      <header className="tile__head">
        {lead || (
          <span className="tile__icon" aria-hidden="true">
            <Icon size={17} />
          </span>
        )}
        <h2 className="tile__title">{href && !tools ? <a href={href}>{title}</a> : title}</h2>
        {(tools || side) && <div className="tile__side">{tools || side}</div>}
      </header>
      <div ref={body} className="tile__body" {...bodyProps}>
        {children}
      </div>
      {edge}
    </Glass>
  );
}

export function Rows({ rows }) {
  return (
    <dl className="rows">
      {rows.filter(Boolean).map(([k, v], i) => (
        // A label may be markup (a name with a note beside it): it can't be the key then.
        <div key={typeof k === 'string' ? k : i} className="rows__row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Status({ up, on = tr('已连接'), off = tr('未连接') }) {
  return (
    <span className="status" data-up={up ? '' : undefined}>
      <i />
      {up ? on : off}
    </span>
  );
}

// A bar that fills to `value` (0–1); `tone="danger"` when the value is a warning (a temperature
// near its limit, a disk nearly full).
export function Meter({ label, value, detail, tone }) {
  return (
    <div className="meter" data-tone={tone}>
      <div className="meter__top">
        <span>{label}</span>
        <span className="meter__value">{detail}</span>
      </div>
      <div
        className="meter__track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
      >
        <i style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
      </div>
    </div>
  );
}
