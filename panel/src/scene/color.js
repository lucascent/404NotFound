// Colour maths for the scene. Light is measured and compared in linear sRGB, where luminance is
// physical; CSS is written in sRGB. Browsers composite translucent layers on sRGB-encoded
// values, so the solver mixes there too (see solve.js).

export const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toSrgb = c => {
  c = clamp(c);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
};

// 8-bit sRGB to linear, for the pixel loops.
export const LINEAR = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255));

export const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// WCAG contrast ratio of two relative luminances.
export const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// OKLab (Björn Ottosson), on linear sRGB.
export function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function lch(rgb) {
  const [L, a, b] = oklab(rgb);
  return { L, C: Math.hypot(a, b), h: Math.atan2(b, a) };
}

const inGamut = rgb => rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4);

// OKLCH (hue in radians) to linear sRGB. Lightness and hue are kept; chroma gives way until
// the colour fits in sRGB.
export function oklch(L, C, h) {
  const at = c => fromOklab([L, c * Math.cos(h), c * Math.sin(h)]);
  let rgb = at(C);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(at(mid))) lo = mid;
      else hi = mid;
    }
    rgb = at(lo);
  }
  return rgb.map(v => clamp(v));
}

// The colour of this chroma and hue whose luminance is `target`, never above it: lightness is
// found by bisection, since luminance rises with it.
export function withLuminance(target, C, h) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(oklch(mid, C, h)) <= target) lo = mid;
    else hi = mid;
  }
  return oklch(lo, C, h);
}

// The colour at full brightness: what a light of this colour looks like.
export const brightest = rgb => {
  const m = Math.max(...rgb);
  return m > 1e-6 ? rgb.map(v => v / m) : [1, 1, 1];
};

// "R G B" for rgb(var(--x) / a) in CSS.
export const css = rgb => rgb.map(v => Math.round(toSrgb(v) * 255)).join(' ');
export const hex = rgb => '#' + rgb.map(v => Math.round(toSrgb(v) * 255).toString(16).padStart(2, '0')).join('');
