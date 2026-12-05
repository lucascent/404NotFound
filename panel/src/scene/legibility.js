// Which ink a character of type straight on the picture takes, from the light under it
// (luminance.js). It holds on to what it chose: while the ink in use stays clear, it is kept,
// even if the other would now be clearer still, so type sitting near an edge between light and
// dark does not flicker. It changes as soon as it would be hard to read.
import { contrast } from './color.js';

// WCAG 2 minimum contrast: 4.5:1 for text, 3:1 for large text (24px, or 18.66px bold).
export const TARGET = { text: 4.5, large: 3 };
export const isLarge = (px, weight = 400) => px >= 24 || (px >= 18.66 && weight >= 700);

const other = ink => (ink === 'dark' ? 'light' : 'dark');

// One character straight on the picture. span: { lo, hi }, the darkest and brightest light under
// it; inks: the luminance of the dark and the light ink; prev: what it had last frame. It keeps a
// single ink. Only when neither ink is clear on every part of it (it straddles a hard edge
// between light and dark) does it take a thin outline of the other ink as well; the outline,
// once on, waits for a little headroom before it goes.
export function pickInk(prev, span, inks, target = TARGET.text) {
  const c = { dark: contrast(inks.dark, span.lo), light: contrast(inks.light, span.hi) };
  const ok = k => c[k] >= target;
  let ink;
  if (prev && ok(prev.ink)) ink = prev.ink;
  else if (ok('dark') !== ok('light')) ink = ok('dark') ? 'dark' : 'light';
  else if (ok('dark')) ink = c.dark >= c.light ? 'dark' : 'light';
  else if (prev && c[prev.ink] * 1.1 >= c[other(prev.ink)]) ink = prev.ink;
  else ink = c.dark >= c.light ? 'dark' : 'light';
  const halo = c[ink] < target || Boolean(prev?.halo && prev.ink === ink && c[ink] < target * 1.04);
  return { ink, halo, contrast: c[ink] };
}
