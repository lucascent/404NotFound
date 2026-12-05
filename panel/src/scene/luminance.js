// The backdrop as the eye sees it, in relative luminance, read from the wallpaper's luminance map
// (README「壁纸亮暗地图」: one byte per pixel, value / 255 = relative luminance): the picture
// cropped, drifted and crossfaded as the backdrop draws it, under the vignette. This is what type
// set straight on the picture is read against.
//
// Browsers crossfade the layers on sRGB-encoded values, so the mixing happens on encoded values
// and only the result is turned back into luminance. Pure, so it can be tested.
import { clamp, lerp, luminance, toLinear, toSrgb } from './color.js';
import { project } from './sampler.js';

// A map byte as an sRGB-encoded value, 0–1.
export const ENCODED = Float32Array.from({ length: 256 }, (_, i) => toSrgb(i / 255));

// What shows before the first picture has faded in: the backdrop's own colour (--page).
export const PAGE = toSrgb(luminance([22, 24, 29].map(v => toLinear(v / 255))));

// base.css .backdrop__vignette: radial-gradient(130% 95% at 50% 42%, transparent 58%, rgb(0 0 0 / .2)).
export function vignette(x, y, width, height) {
  const d = Math.hypot((x - 0.5 * width) / (1.3 * width), (y - 0.42 * height) / (0.95 * height));
  return 0.2 * clamp((d - 0.58) / 0.42);
}

// A stand-in map from the scene's thumbnail (linear luminance), for the moments before the real
// map has arrived or when there is none.
export function mapFromPicture(pic) {
  if (!pic.lumaMap) {
    const data = new Uint8Array(pic.w * pic.h);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(clamp(pic.lum[i]) * 255);
    pic.lumaMap = { width: pic.w, height: pic.h, data, stand: true };
  }
  return pic.lumaMap;
}

// The backdrop's layers, bottom to top: [{ map, w }], w the layer's opacity. Answers in screen
// pixels, under the view (cover fit, drift and parallax) the backdrop is drawn with.
export function backdrop(layers, view) {
  const parts = layers.map(l => {
    const at = project(view, { w: l.map.width, h: l.map.height });
    return { ...l, at, k: Math.max(view.width / l.map.width, view.height / l.map.height) * view.s };
  });
  const top = parts[parts.length - 1];
  return {
    view,
    parts,
    // Screen pixels per map pixel of the picture on top.
    k: top ? top.k : 1,
    // Encoded value at a screen point, vignette included.
    at(x, y) {
      let acc = PAGE;
      for (const p of parts) {
        const { width, height, data } = p.map;
        const u = Math.min(width - 1, Math.max(0, Math.floor(p.at.u(x))));
        const v = Math.min(height - 1, Math.max(0, Math.floor(p.at.v(y))));
        acc = lerp(acc, ENCODED[data[v * width + u]], p.w);
      }
      return acc * (1 - vignette(x, y, view.width, view.height));
    },
  };
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

// The light under one character: the 10th and 90th percentile of luminance over the box it
// occupies, trimmed a little at the sides and more at top and bottom, where the font's line box
// runs past its strokes. lo is what dark ink is read against at worst; hi, light ink.
export function glyphLight(bd, rect) {
  const x0 = rect.left + rect.width * 0.08;
  const x1 = rect.right - rect.width * 0.08;
  const y0 = rect.top + rect.height * 0.14;
  const y1 = rect.bottom - rect.height * 0.14;
  // About one sample per map pixel, three to ten a side.
  const nx = Math.max(3, Math.min(10, Math.ceil((x1 - x0) / bd.k)));
  const ny = Math.max(3, Math.min(10, Math.ceil((y1 - y0) / bd.k)));
  const L = new Float32Array(nx * ny);
  let i = 0;
  for (let a = 0; a < ny; a++) {
    const y = y0 + ((a + 0.5) / ny) * (y1 - y0);
    for (let b = 0; b < nx; b++) L[i++] = toLinear(bd.at(x0 + ((b + 0.5) / nx) * (x1 - x0), y));
  }
  L.sort();
  return { lo: quantile(L, 0.1), hi: quantile(L, 0.9) };
}

// The overlap of two boxes, or null.
export const intersect = (a, b) => {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? { left, top, right, bottom, width: right - left, height: bottom - top } : null;
};

