// Turns what lies behind a surface into its material: whether the glass is light or smoked,
// how thick its fog is and which way it thickens, its inks, and the light and shadow it takes
// from the scene. Pure, so its promise can be tested: whatever the picture behind it, ink on a
// surface keeps its contrast.
import { NEUTRAL_TUNE } from './tuning.js';
import { brightest, clamp, lch, lerp, luminance, mixRgb, oklch, toLinear, toSrgb, withLuminance } from './color.js';

// How a surface sits over the picture. gap is how far it floats above it, in px, and alpha the
// roughness of its frosted face. Light leaving a rough face spreads with distance, so blur grows
// with both: r ≈ (n − 1)·α·D (HomePage/frost-physics.html). The shadow moves and softens with gap.
export const TIERS = {
  slab: { gap: 90, alpha: 0.24, fogMin: 0.22, fogMax: 0.9, veil: 0.1 },
  float: { gap: 56, alpha: 0.28, fogMin: 0.3, fogMax: 0.9, veil: 0.08 },
  // Type straight on the picture: no glass, a soft scrim behind the letters instead.
  bare: { gap: 0, alpha: 0, fogMin: 0, fogMax: 0.7, veil: 0 },
};

// The glass at its worst point. Light glass: its darkest point at least this luminance, which
// keeps the inks on it at 6.6:1, 4.7:1 and 3.6:1. Smoked glass: its brightest point at most this,
// for 7.3:1, 4.7:1 and 3:1 with the light inks.
export const GLASS = { light: 0.4, dark: 0.075 };
export const INKS = {
  light: [0.018, 0.045, 0.075],
  dark: [0.86, 0.54, 0.33],
};

// What the backdrop filters do to luminance before the fog goes on (tuning.js holds the
// defaults: 1.04 for light glass, 0.94 for smoked).
const UP = [-0.28, -0.96];

// The glass a point of backdrop becomes under fog m. Browsers blend a translucent layer over
// what is under it in sRGB-encoded values, not in linear light, so the mix happens there.
export function composite(backdrop, fog, m) {
  return backdrop.map((b, i) => toLinear(lerp(toSrgb(b), toSrgb(fog[i]), m)));
}

// Fog it takes to bring the worst point of the backdrop to the glass target.
export function fogFor(polarity, worst, fog) {
  const target = GLASS[polarity];
  const ok = m => {
    const L = luminance(composite(worst, fog, m));
    return polarity === 'light' ? L >= target : L <= target;
  };
  if (ok(0)) return 0;
  if (!ok(1)) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

// tint scales how much of the scene's colour the fog takes on.
export function fogColor(polarity, hue, chroma, tint = 1) {
  return polarity === 'light'
    ? oklch(0.975, Math.min(chroma * 0.35, 0.022) * tint, hue)
    : oklch(0.21, Math.min(chroma * 0.6, 0.045) * tint, hue);
}

// The worst point under a surface, as a colour. Under light glass it is the darkest point, and
// its colour matters: white fog over a deep blue stays darker than over a grey of the same
// luminance, so it takes the colour of the region's shadows. Under smoked glass it is the
// brightest point, where a grey of its luminance is the cautious guess.
function worstPoint(polarity, stats, span, bri) {
  if (polarity === 'dark') {
    const L = span.hi * bri.dark;
    return [L, L, L];
  }
  const L = span.lo * bri.light;
  const s = luminance(stats.shade);
  return s > 1e-6 ? stats.shade.map(v => Math.min(1, (v * L) / s)) : [L, L, L];
}

// The polarity that lets the glass stay clearest, with some stickiness so a surface hovering
// between the two does not flicker.
function choosePolarity(stats, prev, fogs, bri) {
  const need = {
    light: fogFor('light', worstPoint('light', stats, stats.lum, bri), fogs.light),
    dark: fogFor('dark', worstPoint('dark', stats, stats.lum, bri), fogs.dark),
  };
  if (prev === 'light' && need.dark + 0.08 >= need.light) return 'light';
  if (prev === 'dark' && need.light + 0.08 >= need.dark) return 'dark';
  if (Math.abs(need.light - need.dark) < 0.02) return stats.lum.mean > 0.18 ? 'light' : 'dark';
  return need.light <= need.dark ? 'light' : 'dark';
}

// The fog over the whole surface (base), and a thinner fog at the edge of the side that needs
// less (easy). The fog thins only from that edge to the middle, so every point keeps at least
// what its own half asks for. A fogScale below 1 thins it below that, by hand.
function fogLayout(polarity, stats, fog, tier, fogMin, bri, fogScale) {
  const need = span => fogFor(polarity, worstPoint(polarity, stats, span, bri), fog) * fogScale;
  const base = Math.max(fogMin, Math.min(tier.fogMax, need(stats.lum)));
  const h = stats.halves;
  const side = { left: need(h.left), right: need(h.right), top: need(h.top), bottom: need(h.bottom) };
  const horizontal = Math.abs(side.right - side.left) >= Math.abs(side.bottom - side.top);
  // CSS angles: 90deg runs left to right, 180deg top to bottom. The gradient runs from the easy
  // edge towards the hard side.
  const [easy, angle] = horizontal
    ? side.left <= side.right ? [side.left, 90] : [side.right, 270]
    : side.top <= side.bottom ? [side.top, 180] : [side.bottom, 0];
  return { base, easy: Math.min(base, Math.max(fogMin, easy)), angle };
}

// The lightest colour of this chroma and hue with at most `target` luminance, or for light inks
// the darkest with at least it.
function inkAt(polarity, target, C, h) {
  if (polarity === 'light') return withLuminance(target, C, h);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(oklch(mid, C, h)) >= target) hi = mid;
    else lo = mid;
  }
  return oklch(hi, C, h);
}

// tune: the hand-set knobs of tuning.js, measured from NEUTRAL_TUNE. With fogScale below 1 the contrast promise above no
// longer holds; everything else leaves it intact.
// force: this polarity whatever the picture (scene.js fixes glass to light in light mode).
// plate: bare type only, the least fog its plate keeps however calm the picture (the clock's card
// is always a card); 0 leaves type with no plate until the picture asks for one.
export function solve(stats, tier, { prev = null, force = null, plate = 0, reduceTransparency = false, tune = NEUTRAL_TUNE } = {}) {
  const T = tune;
  const bri = { light: T.brightLight, dark: T.brightDark };
  const scene = lch(stats.mean);
  const fogs = { light: fogColor('light', scene.h, scene.C, T.tint), dark: fogColor('dark', scene.h, scene.C, T.tint) };
  const polarity = force || choosePolarity(stats, prev, fogs, bri);
  const fog = fogs[polarity];
  // The tuned floor moves every glass tier by the same amount; bare type has only its plate's.
  const floor = tier.gap > 0 ? clamp(tier.fogMin + T.fogMin - NEUTRAL_TUNE.fogMin) : plate;
  const fogMin = reduceTransparency && floor > 0 ? 0.88 : floor;
  const milk = fogLayout(polarity, stats, fog, tier, fogMin, bri, T.fogScale);
  const inkChroma = polarity === 'light' ? Math.min(scene.C * 0.25, 0.03) : Math.min(scene.C * 0.15, 0.02);
  const [ink, ink2, ink3] = INKS[polarity].map(target => inkAt(polarity, target, inkChroma, scene.h));

  // A busy picture behind the glass, light next to dark, is frosted harder so its edges blur
  // away from under the type.
  const busy = clamp((Math.sqrt(stats.lum.hi) - Math.sqrt(stats.lum.lo)) / 0.7);
  const core0 = 0.5 * tier.alpha * tier.gap * 0.6 * T.blur;
  // A grey scene gets its colour lifted, a saturated one is left as it is.
  const sat = lerp(1.32, 1.06, clamp(scene.C / 0.13)) * T.sat;

  // Light from the bright side of the scene; from above when the scene has no bright side.
  const s = stats.light.strength;
  const pull = clamp(s * 1.6);
  let dx = lerp(UP[0], stats.light.dir[0], pull);
  let dy = lerp(UP[1], stats.light.dir[1], pull);
  const dm = Math.hypot(dx, dy) || 1;
  dx /= dm;
  dy /= dm;
  const lightColor = brightest(stats.light.color);
  const light = polarity === 'light';
  const shade = lch(stats.shade);
  const reach = (tier.gap * 0.23 * (0.55 + 0.45 * s) + 2) * T.shadowDistance;

  return {
    polarity,
    fog,
    milk,
    // The glass as it looks on the whole, the backdrop's mean under the overall fog: what content
    // the scene does not colour itself (an email) is judged against.
    tone: composite(stats.mean.map(v => Math.min(1, v * bri[polarity])), fog, milk.base),
    veil: tier.veil * (T.veil / NEUTRAL_TUNE.veil),
    core: core0 * (1 + 0.6 * busy),
    wide: core0 * 7.4 * (1 + 0.25 * busy),
    scatter: clamp(T.scatter + 0.25 * busy),
    sat,
    bri: bri[polarity],
    ink,
    ink2,
    ink3,
    highlight: {
      x: clamp(50 + dx * 46, -10, 110),
      y: clamp(50 + dy * 62, -10, 110),
      color: mixRgb([1, 1, 1], lightColor, 0.4),
      alpha: (light ? 0.16 + 0.22 * s : 0.05 + 0.12 * s) * T.highlight,
    },
    rim: {
      x: -dx * 1.2,
      y: -dy * 1.2,
      color: mixRgb([1, 1, 1], lightColor, 0.25),
      alpha: clamp((light ? 0.7 + 0.25 * s : 0.12 + 0.16 * s) * T.rim),
    },
    shadow: {
      // Away from the light, and down more than up: a shadow thrown upward reads as wrong.
      x: -dx * reach,
      y: Math.max(-dy, 0.25) * reach + 3,
      blur: (6 + tier.gap * 0.35) * 2,
      spread: -tier.gap * 0.3,
      color: oklch(0.26, Math.min(shade.C * 1.5 + 0.02, 0.1), shade.h),
      alpha: clamp(lerp(0.5, 0.28, clamp(stats.lum.mean / 0.5)) * T.shadow),
    },
  };
}

// The accent comes from the picture's leading hue. The button fill is dark enough for white
// type at 4.6:1 in the middle of its gradient; links take a deep version on light glass and a
// pale one on smoked glass, each at 4.6:1 against the glass at its worst point.
export function accentFrom(pal) {
  const C = clamp(pal.chroma * 1.1, 0.06, 0.19);
  const h = pal.hue;
  return {
    accent: withLuminance(0.178, C, h),
    hi: withLuminance(0.205, C, h),
    lo: withLuminance(0.15, C, h),
    deep: withLuminance(0.045, C * 0.9, h),
    pale: inkAt('dark', 0.56, C * 0.8, h),
    glow: withLuminance(0.3, C, h),
  };
}
