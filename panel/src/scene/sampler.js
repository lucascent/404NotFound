// What lies behind a surface. The scene keeps a small copy of each background (its thumbnail,
// in linear light) and maps screen rectangles onto it through the same cover fit and drift
// transform the backdrop is drawn with, so the numbers follow the picture as it moves.
import { LINEAR, clamp, lerp, lch, mixRgb, oklab } from './color.js';

// Luminance histograms are binned on √luminance, which spends the resolution in the darks,
// where the eye and the contrast maths need it.
const BINS = 64;
const binOf = L => Math.min(BINS - 1, (Math.sqrt(L) * BINS) | 0);
const valueOf = bin => ((bin + 0.5) / BINS) ** 2;

export function makePicture(rgba, w, h) {
  const n = w * h;
  const lin = new Float32Array(n * 3);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = LINEAR[rgba[i * 4]];
    const g = LINEAR[rgba[i * 4 + 1]];
    const b = LINEAR[rgba[i * 4 + 2]];
    lin[i * 3] = r;
    lin[i * 3 + 1] = g;
    lin[i * 3 + 2] = b;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const pic = { w, h, lin, lum };
  pic.palette = palette(pic);
  return pic;
}

// The backdrop draws the picture cover-fitted to the viewport, then moves it by
// translate(tx, ty) scale(s) about the viewport's centre. This maps screen points to picture
// pixels under that same transform, and back.
export function project(view, pic) {
  const k = Math.max(view.width / pic.w, view.height / pic.h) * view.s;
  const cx = view.width / 2 + view.tx;
  const cy = view.height / 2 + view.ty;
  return {
    u: x => pic.w / 2 + (x - cx) / k,
    v: y => pic.h / 2 + (y - cy) / k,
    x: u => cx + (u - pic.w / 2) * k,
    y: v => cy + (v - pic.h / 2) * k,
  };
}

const clampI = (x, hi) => Math.min(hi, Math.max(0, x));

function box(pic, map, rect, pad) {
  const u0 = clampI(Math.floor(map.u(rect.left - pad)), pic.w - 1);
  const u1 = clampI(Math.ceil(map.u(rect.right + pad)), pic.w - 1);
  const v0 = clampI(Math.floor(map.v(rect.top - pad)), pic.h - 1);
  const v1 = clampI(Math.ceil(map.v(rect.bottom + pad)), pic.h - 1);
  return { u0, u1, v0, v1 };
}

function percentile(hist, total, p) {
  let acc = 0;
  const want = p * total;
  for (let i = 0; i < BINS; i++) {
    acc += hist[i];
    if (acc >= want) return valueOf(i);
  }
  return valueOf(BINS - 1);
}

const span = (hist, total, fallback) =>
  total > 0 ? { lo: percentile(hist, total, 0.04), hi: percentile(hist, total, 0.96) } : fallback;

// Colour and light under `rect` (screen px), widened by `pad` for what a wide blur pulls in from
// around the edges. Each half is kept as well, so a surface over a split picture can thicken
// over its hard side only. lo and hi are the 4th and 96th percentiles of luminance: the worst
// points, short of a few stray pixels.
export function regionStats(pic, map, rect, pad = 0) {
  const { u0, u1, v0, v1 } = box(pic, map, rect, pad);
  const um = (map.u(rect.left) + map.u(rect.right)) / 2;
  const vm = (map.v(rect.top) + map.v(rect.bottom)) / 2;
  const step = Math.max(1, Math.round(Math.sqrt(((u1 - u0 + 1) * (v1 - v0 + 1)) / 4000)));

  const all = new Float64Array(BINS);
  const halves = { left: new Float64Array(BINS), right: new Float64Array(BINS), top: new Float64Array(BINS), bottom: new Float64Array(BINS) };
  const counts = { left: 0, right: 0, top: 0, bottom: 0 };
  let r = 0;
  let g = 0;
  let b = 0;
  let lsum = 0;
  let n = 0;
  for (let v = v0; v <= v1; v += step) {
    for (let u = u0; u <= u1; u += step) {
      const i = v * pic.w + u;
      const L = pic.lum[i];
      const bin = binOf(L);
      all[bin]++;
      const x = u < um ? 'left' : 'right';
      const y = v < vm ? 'top' : 'bottom';
      halves[x][bin]++;
      halves[y][bin]++;
      counts[x]++;
      counts[y]++;
      r += pic.lin[i * 3];
      g += pic.lin[i * 3 + 1];
      b += pic.lin[i * 3 + 2];
      lsum += L;
      n++;
    }
  }

  const whole = { lo: percentile(all, n, 0.04), hi: percentile(all, n, 0.96) };

  // What a shadow picks up: the mean colour of the darkest fifth.
  const cut = percentile(all, n, 0.2);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sn = 0;
  for (let v = v0; v <= v1; v += step) {
    for (let u = u0; u <= u1; u += step) {
      const i = v * pic.w + u;
      if (pic.lum[i] > cut) continue;
      sr += pic.lin[i * 3];
      sg += pic.lin[i * 3 + 1];
      sb += pic.lin[i * 3 + 2];
      sn++;
    }
  }

  return {
    mean: [r / n, g / n, b / n],
    lum: { mean: lsum / n, ...whole },
    halves: {
      left: span(halves.left, counts.left, whole),
      right: span(halves.right, counts.right, whole),
      top: span(halves.top, counts.top, whole),
      bottom: span(halves.bottom, counts.bottom, whole),
    },
    shade: sn ? [sr / sn, sg / sn, sb / sn] : [r / n, g / n, b / n],
  };
}

const UP = [-0.28, -0.96];

// Where the light falling on a surface comes from: the direction, from its centre, of the
// bright parts of the picture around it. Brighter and nearer pulls harder; what lies under the
// surface itself does not count. `dir` is a unit vector in screen space (y down); `strength`
// is 0 for light that is even all round or dim, 1 for bright light from one side.
export function lightField(pic, map, rect) {
  const uc = (map.u(rect.left) + map.u(rect.right)) / 2;
  const vc = (map.v(rect.top) + map.v(rect.bottom)) / 2;
  const hw = Math.abs(map.u(rect.right) - map.u(rect.left)) / 2;
  const hh = Math.abs(map.v(rect.bottom) - map.v(rect.top)) / 2;
  // Light from a surface's own neighbourhood counts most, and fades out past twice that.
  const reach = Math.max(4, Math.hypot(hw, hh) * 2.2);
  const u0 = clampI(Math.floor(uc - reach * 2), pic.w - 1);
  const u1 = clampI(Math.ceil(uc + reach * 2), pic.w - 1);
  const v0 = clampI(Math.floor(vc - reach * 2), pic.h - 1);
  const v1 = clampI(Math.ceil(vc + reach * 2), pic.h - 1);
  const step = Math.max(1, Math.round(Math.sqrt(((u1 - u0 + 1) * (v1 - v0 + 1)) / 2500)));

  let sx = 0;
  let sy = 0;
  let wsum = 0;
  let fsum = 0;
  let cr = 0;
  let cg = 0;
  let cb = 0;
  for (let v = v0; v <= v1; v += step) {
    for (let u = u0; u <= u1; u += step) {
      const du = u - uc;
      const dv = v - vc;
      if (Math.abs(du) < hw && Math.abs(dv) < hh) continue;
      const d = Math.hypot(du, dv) || 1;
      const f = 1 / (1 + 4 * (d / reach) ** 2);
      const i = v * pic.w + u;
      const L = pic.lum[i];
      const w = L * L * f;
      sx += (w * du) / d;
      sy += (w * dv) / d;
      wsum += w;
      fsum += f;
      cr += w * pic.lin[i * 3];
      cg += w * pic.lin[i * 3 + 1];
      cb += w * pic.lin[i * 3 + 2];
    }
  }
  if (wsum < 1e-9) return { dir: UP, strength: 0, color: [1, 1, 1] };
  const mag = Math.hypot(sx, sy);
  const directional = mag / wsum;
  const bright = Math.sqrt(wsum / fsum);
  return {
    dir: mag > 1e-12 ? [sx / mag, sy / mag] : UP,
    strength: clamp(directional ** 0.7 * Math.min(1, bright * 1.8)),
    color: [cr / wsum, cg / wsum, cb / wsum],
  };
}

// The colour that leads a picture: the hue holding the most colourful pixels at a usable
// lightness. A picture without one (greys) keeps its mean hue at a whisper of chroma.
export function palette(pic) {
  const H = 36;
  const hist = new Float64Array(H);
  const sa = new Float64Array(H);
  const sb = new Float64Array(H);
  const sc = new Float64Array(H);
  const step = Math.max(1, Math.round(Math.sqrt((pic.w * pic.h) / 16000)));
  let mr = 0;
  let mg = 0;
  let mb = 0;
  let n = 0;
  for (let v = 0; v < pic.h; v += step) {
    for (let u = 0; u < pic.w; u += step) {
      const i = v * pic.w + u;
      const rgb = [pic.lin[i * 3], pic.lin[i * 3 + 1], pic.lin[i * 3 + 2]];
      mr += rgb[0];
      mg += rgb[1];
      mb += rgb[2];
      n++;
      const [L, a, b] = oklab(rgb);
      const C = Math.hypot(a, b);
      const w = C * C * (L > 0.3 && L < 0.92 ? 1 : 0.25);
      const bin = Math.floor((((Math.atan2(b, a) / (2 * Math.PI)) % 1) + 1) % 1 * H) % H;
      hist[bin] += w;
      sa[bin] += a * w;
      sb[bin] += b * w;
      sc[bin] += C * w;
    }
  }
  const mean = [mr / n, mg / n, mb / n];
  let peak = 0;
  let best = -1;
  for (let i = 0; i < H; i++) {
    const s = hist[(i + H - 1) % H] * 0.5 + hist[i] + hist[(i + 1) % H] * 0.5;
    if (s > best) {
      best = s;
      peak = i;
    }
  }
  let A = 0;
  let B = 0;
  let W = 0;
  let CC = 0;
  for (const i of [(peak + H - 1) % H, peak, (peak + 1) % H]) {
    A += sa[i];
    B += sb[i];
    W += hist[i];
    CC += sc[i];
  }
  // Grey, to the eye: the leading hue holds less colour than 5% of the pixels at 0.02 chroma.
  if (W / n < 0.02 ** 2 * 0.05) {
    const m = lch(mean);
    return { mean, hue: m.h, chroma: Math.min(m.C, 0.03) };
  }
  return { mean, hue: Math.atan2(B, A), chroma: CC / W };
}

const lerpHue = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const lerpSpan = (a, b, t) => ({ lo: lerp(a.lo, b.lo, t), hi: lerp(a.hi, b.hi, t) });

function lerpDir(a, b, t) {
  const x = lerp(a[0], b[0], t);
  const y = lerp(a[1], b[1], t);
  const m = Math.hypot(x, y);
  return m > 1e-6 ? [x / m, y / m] : b;
}

// Two pictures crossfading: what is behind a surface is part one, part the other.
export function blendStats(a, b, t) {
  return {
    mean: mixRgb(a.mean, b.mean, t),
    lum: { mean: lerp(a.lum.mean, b.lum.mean, t), ...lerpSpan(a.lum, b.lum, t) },
    halves: {
      left: lerpSpan(a.halves.left, b.halves.left, t),
      right: lerpSpan(a.halves.right, b.halves.right, t),
      top: lerpSpan(a.halves.top, b.halves.top, t),
      bottom: lerpSpan(a.halves.bottom, b.halves.bottom, t),
    },
    shade: mixRgb(a.shade, b.shade, t),
    light: {
      dir: lerpDir(a.light.dir, b.light.dir, t),
      strength: lerp(a.light.strength, b.light.strength, t),
      color: mixRgb(a.light.color, b.light.color, t),
    },
  };
}

export function blendPalette(a, b, t) {
  return { mean: mixRgb(a.mean, b.mean, t), hue: lerpHue(a.hue, b.hue, t), chroma: lerp(a.chroma, b.chroma, t) };
}
