#!/usr/bin/env node
// 虹彩 (prism) and 碧波 (wave): two soft-gradient wallpapers drawn here in code, with no picture behind
// them. Colours are blended in OKLab at float precision on a working canvas half the master's size,
// then resampled to each output size and dithered on the way to 8 bits, so the gradients do not band.
//   prism: a ramp of colour stops across a tilted band, a pink wash from the left, a few soft glows.
//   wave:  white above, blue below. Each shape is a smooth closed curve, Gaussian-blurred and laid
//          over the ones before it, like layers in a design tool.
//
// Look at both quickly (1280×720 PNGs in <dir>):
//   node scripts/wallpaper-render/gradients.mjs --preview <dir> [--only prism|wave]
// The 6K masters (6016×3384, ../design-assets/wallpapers/<id>-6k.jpg) and the panel's frames
// (public/wallpapers/<id>-0.jpg at 1920px and its 256px thumbnail), then their luminance maps:
//   node scripts/wallpaper-render/gradients.mjs
//   npm run wallpaper:maps -- public/wallpapers/prism-0.jpg --out assets/wallpaper-luminance
//   npm run wallpaper:maps -- public/wallpapers/wave-0.jpg --out assets/wallpaper-luminance
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    preview: { type: 'string' },
  },
});

const MASTER = [6016, 3384];
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MASTERS = join(ROOT, '../design-assets/wallpapers');
const FRAMES = join(ROOT, 'public/wallpapers');

// ---------------------------------------------------------------- colour

const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function linearToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

function oklabToLinear(L, a, b, out) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  out[0] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[2] = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
}

const lab = hex => {
  const n = parseInt(hex.slice(1), 16);
  return linearToOklab(toLinear((n >> 16) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255));
};

// A smooth run through colour stops [[t, '#hex'], …]: cubic Hermite in OKLab, tangents from the
// neighbouring stops, so no stop shows as a crease. Flat beyond the first and last stop.
function ramp(stops) {
  const T = stops.map(s => s[0]);
  const C = stops.map(s => lab(s[1]));
  const n = T.length;
  const M = C.map((_, i) => [0, 1, 2].map(k => (i === 0 || i === n - 1 ? 0
    : (C[i + 1][k] - C[i - 1][k]) / (T[i + 1] - T[i - 1]))));
  return (t, out) => {
    if (t <= T[0]) { out[0] = C[0][0]; out[1] = C[0][1]; out[2] = C[0][2]; return out; }
    if (t >= T[n - 1]) { out[0] = C[n - 1][0]; out[1] = C[n - 1][1]; out[2] = C[n - 1][2]; return out; }
    let i = 0;
    while (t > T[i + 1]) i++;
    const h = T[i + 1] - T[i], s = (t - T[i]) / h, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    for (let k = 0; k < 3; k++) {
      out[k] = h00 * C[i][k] + h10 * h * M[i][k] + h01 * C[i + 1][k] + h11 * h * M[i + 1][k];
    }
    return out;
  };
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// An OKLab canvas. lay() puts a colour over it through a mask (0…1).
class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.L = new Float32Array(w * h);
    this.A = new Float32Array(w * h);
    this.B = new Float32Array(w * h);
  }

  fill(hex) {
    const [L, a, b] = lab(hex);
    this.L.fill(L);
    this.A.fill(a);
    this.B.fill(b);
  }

  lay(mask, hex, alpha = 1) {
    const [L, a, b] = lab(hex);
    for (let i = 0; i < mask.length; i++) {
      const k = mask[i] * alpha;
      if (k <= 0) continue;
      this.L[i] += (L - this.L[i]) * k;
      this.A[i] += (a - this.A[i]) * k;
      this.B[i] += (b - this.B[i]) * k;
    }
  }

  // Three planes of gamma-encoded sRGB, 0…1.
  rgb() {
    const n = this.w * this.h;
    const planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const c = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      oklabToLinear(this.L[i], this.A[i], this.B[i], c);
      for (let k = 0; k < 3; k++) planes[k][i] = toGamma(Math.min(1, Math.max(0, c[k])));
    }
    return planes;
  }
}

// ---------------------------------------------------------------- shapes

// A closed Catmull-Rom curve through points given as fractions of the width and height.
function smoothClosed(points, steps = 48) {
  const n = points.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t
        + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  return out;
}

// An ellipse; centre as fractions of the width and height, radii as fractions of the width.
function ellipse(cx, cy, rx, ry, w, h, steps = 256) {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return [cx + rx * Math.cos(a), cy + (ry * w / h) * Math.sin(a)];
  });
}

// A hard-edged mask of a polygon (even-odd), sampled at pixel centres; blur() softens it.
function fillShape(w, h, points) {
  const mask = new Float32Array(w * h);
  const P = points.map(([x, y]) => [x * w, y * h]);
  const xs = [];
  for (let row = 0; row < h; row++) {
    const y = row + 0.5;
    xs.length = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const [x1, y1] = P[j], [x2, y2] = P[i];
      if ((y1 <= y) !== (y2 <= y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5)), b = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = a; x <= b; x++) mask[row * w + x] = 1;
    }
  }
  return mask;
}

// Gaussian blur as three box blurs, each way; the edges repeat outward.
function boxSizes(sigma, n = 3) {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wl + 2));
}

function boxPass(src, dst, w, h, r, horizontal) {
  const len = horizontal ? w : h, lines = horizontal ? h : w;
  const step = horizontal ? 1 : w, lineStep = horizontal ? w : 1;
  const inv = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const o = l * lineStep;
    const at = i => src[o + (i < 0 ? 0 : i >= len ? len - 1 : i) * step];
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < len; i++) {
      dst[o + i * step] = sum * inv;
      sum += at(i + r + 1) - at(i - r);
    }
  }
}

function blur(mask, w, h, sigma) {
  if (sigma < 0.5) return mask;
  const tmp = new Float32Array(mask.length);
  for (const size of boxSizes(sigma)) {
    const r = (size - 1) / 2;
    boxPass(mask, tmp, w, h, r, true);
    boxPass(tmp, mask, w, h, r, false);
  }
  return mask;
}

const times = (a, b) => {
  for (let i = 0; i < a.length; i++) a[i] *= b[i];
  return a;
};

// ---------------------------------------------------------------- 虹彩

function prism(w, h) {
  const c = new Canvas(w, h);
  // Across the band, top left to bottom right: coral, apricot, cream, mint, aqua, sky, blue.
  const band = ramp([
    [-0.50, '#ff5a58'], [-0.38, '#ff6c5a'], [-0.26, '#ff9666'], [-0.15, '#ffc07a'], [-0.06, '#ffe1a2'],
    [0.02, '#fff5cf'], [0.085, '#e3fdd6'], [0.15, '#acf2df'], [0.23, '#6ce0ea'], [0.31, '#46c4f6'],
    [0.40, '#38a3fb'], [0.49, '#4785ff'], [0.62, '#5a78ff'],
  ]);
  // The wash from the left edge, top to bottom: red, rose, hot pink, magenta, purple, violet.
  const wash = ramp([
    [0.0, '#ff3a52'], [0.28, '#ff3d7c'], [0.52, '#ff36a2'], [0.72, '#e333bf'], [0.88, '#9d2fe2'], [1.0, '#6a2be8'],
  ]);
  // Soft glows, in width units: x, y, radius, strength.
  const glows = [
    { x: 1.02, y: -0.03, r: 0.20, s: 0.55, c: lab('#ff8e76') },
    { x: 1.03, y: 0.24, r: 0.15, s: 0.42, c: lab('#c7b6d8') },
    { x: 1.02, y: 0.58, r: 0.20, s: 0.55, c: lab('#a2bcff') },
    { x: 0.50, y: 0.22, r: 0.13, s: 0.30, c: lab('#fffbe2') },
  ].map(g => ({ ...g, k: 1 / (2 * g.r * g.r) }));
  const nx = 0.30 / Math.hypot(0.30, 1), ny = 1 / Math.hypot(0.30, 1);
  const Ymax = h / w;
  const base = [0, 0, 0], pink = [0, 0, 0];
  for (let row = 0; row < h; row++) {
    const Y = (row + 0.5) / w;
    for (let col = 0; col < w; col++) {
      const X = (col + 0.5) / w;
      const warp = 0.018 * Math.sin(5.1 * X + 2.3 * Y + 0.7) + 0.011 * Math.sin(9.7 * X - 4.1 * Y + 2.1)
        + 0.006 * Math.sin(15.3 * X + 11.1 * Y + 4.0);
      const t = (X - 0.52) * nx + (Y - 0.22) * ny + warp;
      band(t, base);
      // The wash reaches further in along the pale middle of the band.
      const reach = 0.44 + 0.12 * Math.exp(-(((t - 0.05) / 0.13) ** 2)) + 0.03 * Math.sin(7.3 * Y + 1.1);
      const wp = 0.97 * (1 - smoothstep(0.0, reach, X)) ** 1.15;
      wash(Y / Ymax + 0.04 * Math.sin(6.1 * X + 0.4), pink);
      let L = base[0] + (pink[0] - base[0]) * wp;
      let a = base[1] + (pink[1] - base[1]) * wp;
      let b = base[2] + (pink[2] - base[2]) * wp;
      for (const g of glows) {
        const k = g.s * Math.exp(-((X - g.x) ** 2 + (Y - g.y) ** 2) * g.k);
        L += (g.c[0] - L) * k;
        a += (g.c[1] - a) * k;
        b += (g.c[2] - b) * k;
      }
      const i = row * w + col;
      c.L[i] = L;
      c.A[i] = a;
      c.B[i] = b;
    }
  }
  return c;
}

// ---------------------------------------------------------------- 碧波

function wave(w, h) {
  const c = new Canvas(w, h);
  const shape = (points, sigma) => blur(fillShape(w, h, points), w, h, sigma * w);
  c.fill('#fcfdff');
  // The body of the wave: everything below its top edge, which turns down at the left.
  c.lay(shape(smoothClosed([
    [0.09, 1.25], [0.075, 0.92], [0.095, 0.68], [0.17, 0.53], [0.30, 0.455], [0.45, 0.435], [0.60, 0.445],
    [0.75, 0.462], [0.90, 0.468], [1.08, 0.45], [1.25, 0.5], [1.25, 1.25],
  ]), 0.05), '#7ab4f7');
  // Two deeper lobes, left and right.
  c.lay(shape(ellipse(0.29, 0.645, 0.15, 0.065, w, h), 0.045), '#62a9fe', 0.75);
  c.lay(shape(ellipse(0.80, 0.69, 0.22, 0.065, w, h), 0.05), '#68adfe', 0.6);
  // A calmer, greyer blue along the bottom, lighter towards the left.
  c.lay(shape(smoothClosed([[-0.2, 0.875], [0.4, 0.88], [0.8, 0.875], [1.2, 0.86], [1.2, 1.3], [-0.2, 1.3]]), 0.03),
    '#8ac0ef', 0.8);
  c.lay(shape(ellipse(0.06, 1.02, 0.16, 0.08, w, h), 0.06), '#dbe9f7', 0.55);
  // The bowl: the deepest blue, its lower rim fairly crisp against the band below, fading out upward.
  c.lay(times(
    shape(smoothClosed([
      [0.30, 0.50], [0.335, 0.62], [0.39, 0.75], [0.455, 0.832], [0.525, 0.862], [0.595, 0.86], [0.643, 0.818],
      [0.672, 0.73], [0.70, 0.62], [0.72, 0.50],
    ]), 0.006),
    shape(smoothClosed([[-0.2, 0.66], [0.5, 0.62], [1.2, 0.62], [1.2, 1.3], [-0.2, 1.3]]), 0.04),
  ), '#57a5ff', 0.95);
  // A pale tongue curling down from the white into the middle of the wave.
  c.lay(shape(smoothClosed([
    [0.33, 0.30], [0.39, 0.43], [0.445, 0.535], [0.49, 0.6], [0.545, 0.612], [0.61, 0.58], [0.69, 0.53],
    [0.81, 0.49], [0.96, 0.475], [0.96, 0.30],
  ]), 0.035), '#eef5fe', 0.62);
  return c;
}

const WALLPAPERS = { prism, wave };

// ---------------------------------------------------------------- output

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tent-filter weights from one length to another: linear when growing, area-like when shrinking.
function taps(from, to) {
  const scale = from / to, support = Math.max(1, scale);
  return Array.from({ length: to }, (_, i) => {
    const centre = (i + 0.5) * scale - 0.5;
    const lo = Math.floor(centre - support) + 1, hi = Math.floor(centre + support);
    const idx = [], wt = [];
    let sum = 0;
    for (let j = lo; j <= hi; j++) {
      const v = Math.max(0, 1 - Math.abs(j - centre) / support);
      if (v <= 0) continue;
      idx.push(Math.min(from - 1, Math.max(0, j)));
      wt.push(v);
      sum += v;
    }
    return { idx, wt: wt.map(v => v / sum) };
  });
}

function resize(plane, sw, sh, dw, dh) {
  const tx = taps(sw, dw), ty = taps(sh, dh);
  const mid = new Float32Array(dw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < dw; x++) {
      const { idx, wt } = tx[x];
      let v = 0;
      for (let k = 0; k < idx.length; k++) v += plane[y * sw + idx[k]] * wt[k];
      mid[y * dw + x] = v;
    }
  }
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const { idx, wt } = ty[y];
    for (let x = 0; x < dw; x++) {
      let v = 0;
      for (let k = 0; k < idx.length; k++) v += mid[idx[k] * dw + x] * wt[k];
      out[y * dw + x] = v;
    }
  }
  return out;
}

// To 8 bits with triangular dither (±1 level), so a slow gradient never shows steps.
function encode(planes, sw, sh, dw, dh, seed) {
  const sized = planes.map(p => (sw === dw && sh === dh ? p : resize(p, sw, sh, dw, dh)));
  const rand = mulberry32(seed);
  const out = Buffer.alloc(dw * dh * 3);
  for (let i = 0; i < dw * dh; i++) {
    for (let k = 0; k < 3; k++) {
      const v = sized[k][i] * 255 + rand() - rand();
      out[i * 3 + k] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
    }
  }
  return sharp(out, { raw: { width: dw, height: dh, channels: 3 } });
}

async function main() {
  const ids = values.only ? values.only.split(',') : Object.keys(WALLPAPERS);
  for (const id of ids) {
    if (!WALLPAPERS[id]) throw new Error(`no wallpaper "${id}" (${Object.keys(WALLPAPERS).join(', ')})`);
    const started = performance.now();
    if (values.preview) {
      const dir = resolve(values.preview);
      await mkdir(dir, { recursive: true });
      const [w, h] = [1280, 720];
      await encode(WALLPAPERS[id](w, h).rgb(), w, h, w, h, 1).png().toFile(join(dir, `${id}.png`));
      console.log(`${id}: ${join(dir, id + '.png')} (${Math.round(performance.now() - started)} ms)`);
      continue;
    }
    const [w, h] = [MASTER[0] / 2, MASTER[1] / 2];
    const planes = WALLPAPERS[id](w, h).rgb();
    await mkdir(MASTERS, { recursive: true });
    const master = join(MASTERS, `${id}-6k.jpg`);
    // The dither has to survive the JPEG: mozjpeg's trellis and anything much under quality 95 smooth
    // it away and the bands come back.
    await encode(planes, w, h, MASTER[0], MASTER[1], 1)
      .jpeg({ quality: 97, chromaSubsampling: '4:4:4' }).toFile(master);
    await encode(planes, w, h, 1920, 1080, 2)
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(join(FRAMES, `${id}-0.jpg`));
    await encode(planes, w, h, 256, 144, 3).jpeg({ quality: 84 }).toFile(join(FRAMES, `${id}-0-thumb.jpg`));
    console.log(`${id}: ${master}, ${FRAMES}/${id}-0.jpg (+ thumb) (${Math.round(performance.now() - started)} ms)`);
  }
}

main().catch(error => {
  console.error('gradients: ' + error.message);
  process.exitCode = 1;
});
