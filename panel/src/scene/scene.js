// The living scene: the backdrop picture, drifting and crossfading, and every surface over it,
// re-solved for whatever is behind it as the picture and the surfaces move. One animation frame
// loop does it all: move the picture, read every surface's box, then solve and write. Nothing
// here is React; the components only register elements (SceneProvider.jsx).
//
// Type straight on the picture, with no glass behind it, is read character by character: each
// takes the ink that is clear on the light under it (registerInk, components/Glyphs.jsx), read
// from the wallpaper's luminance map (maps.js, luminance.js) through the same projection the
// backdrop is drawn with. Type on glass keeps the inks its glass is solved with; in light mode
// that glass is always light frosted glass, which its fog keeps light enough over any picture.
import { blendPalette, blendStats, lightField, makePicture, project, regionStats } from './sampler.js';
import { accentFrom, solve, TIERS } from './solve.js';
import { contrast, css, hex, luminance, oklch } from './color.js';
import { srcOf } from './backgrounds.js';
import { DEFAULT_TUNE, surfaceTune } from './tuning.js';
import { backdrop, glyphLight, intersect, mapFromPicture } from './luminance.js';
import { isLarge, pickInk, TARGET } from './legibility.js';
import { loadLuminanceMap } from './maps.js';

const FADE_MS = 1600;
const FADE_STILL_MS = 300;
// Re-solve a still surface this often; one that moves, every frame.
const SOLVE_EVERY_MS = 60;
// Look again at type on the picture this often while nothing moves (a clock figure turning
// changes the widths beside it); whenever it or the picture moves, every frame.
const GLYPHS_EVERY_MS = 150;
// The least fog the clock's card keeps over a calm picture: enough that its blur, rim and shadow
// (which grow with the fog, material.css .glass--bare) are all there, so it reads as a card.
const CLOCK_PLATE = 0.25;
// Every card is light frosted glass with dark ink, whatever the system's appearance and the hour.
// For now: the wallpapers on offer are all light pictures that do not change with the time. Dark
// mode used to make every card smoked glass with light ink (matchMedia prefers-color-scheme).
const CARD_POLARITY = 'light';
// If no picture can be read by then, the glass shows its fallback material rather than
// staying invisible: a sign-in form must never wait on a wallpaper.
const READY_TIMEOUT_MS = 4000;
const TAU = Math.PI * 2;

const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wrapDeg = d => ((((d + 180) % 360) + 360) % 360) - 180;

// The engine reads pixels from each background's thumbnail, once.
const pictures = new Map();
function loadPicture(id) {
  if (!pictures.has(id)) {
    const loading = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        // The built-in thumbnails are 256px; a picture of the user's own is read at that size too.
        const fit = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * fit));
        c.height = Math.max(1, Math.round(img.naturalHeight * fit));
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, c.width, c.height);
        resolve(makePicture(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
      };
      img.onerror = () => reject(new Error(`${img.src} did not load`));
      img.src = srcOf(id, 'thumb');
    });
    loading.catch(() => pictures.delete(id));
    pictures.set(id, loading);
  }
  return pictures.get(id);
}

// A solved material as plain numbers, so it can be eased towards frame by frame.
function flat(m) {
  const f = {
    easy: m.milk.easy, base: m.milk.base, angle: m.milk.angle, veil: m.veil,
    core: m.core, wide: m.wide, scatter: m.scatter, sat: m.sat, bri: m.bri,
    hlx: m.highlight.x, hly: m.highlight.y, hla: m.highlight.alpha,
    rimx: m.rim.x, rimy: m.rim.y, rima: m.rim.alpha,
    shx: m.shadow.x, shy: m.shadow.y, shblur: m.shadow.blur, shspread: m.shadow.spread, sha: m.shadow.alpha,
  };
  const rgb = (name, c) => { f[`${name}0`] = c[0]; f[`${name}1`] = c[1]; f[`${name}2`] = c[2]; };
  rgb('fog', m.fog);
  rgb('tone', m.tone);
  rgb('ink', m.ink);
  rgb('ink2', m.ink2);
  rgb('ink3', m.ink3);
  rgb('hl', m.highlight.color);
  rgb('rim', m.rim.color);
  rgb('sh', m.shadow.color);
  return f;
}

const px = (v, d = 1) => `${v.toFixed(d)}px`;
const num = v => v.toFixed(3);
const rgbOf = (c, name) => css([c[`${name}0`], c[`${name}1`], c[`${name}2`]]);

function cssVars(c) {
  return {
    '--fog': rgbOf(c, 'fog'),
    '--tone': rgbOf(c, 'tone'),
    '--milk-easy': num(c.easy),
    '--milk-base': num(c.base),
    '--milk-angle': `${c.angle.toFixed(1)}deg`,
    '--veil': num(c.veil),
    '--core': px(c.core, 2),
    '--wide': px(c.wide),
    '--scatter': num(c.scatter),
    '--sat': num(c.sat),
    '--bri': num(c.bri),
    '--ink': rgbOf(c, 'ink'),
    '--ink-2': rgbOf(c, 'ink2'),
    '--ink-3': rgbOf(c, 'ink3'),
    '--hl-x': `${c.hlx.toFixed(1)}%`,
    '--hl-y': `${c.hly.toFixed(1)}%`,
    '--hl': rgbOf(c, 'hl'),
    '--hl-a': num(c.hla),
    '--rim-x': px(c.rimx, 2),
    '--rim-y': px(c.rimy, 2),
    '--rim': rgbOf(c, 'rim'),
    '--rim-a': num(c.rima),
    '--sh-x': px(c.shx),
    '--sh-y': px(c.shy),
    '--sh-blur': px(c.shblur),
    '--sh-spread': px(c.shspread),
    '--sh': rgbOf(c, 'sh'),
    '--sh-a': num(c.sha),
  };
}

function writeVars(el, written, vars) {
  for (const [k, v] of Object.entries(vars)) {
    if (written[k] === v) continue;
    el.style.setProperty(k, v);
    written[k] = v;
  }
}

// Moves every number in `cur` a step of k towards `target`; angles the short way round.
function approach(cur, target, k) {
  for (const key in target) {
    cur[key] = key === 'angle'
      ? cur[key] + wrapDeg(target[key] - cur[key]) * k
      : cur[key] + (target[key] - cur[key]) * k;
  }
}

// The inks of type straight on the picture. Dark type is the panel's own grey: the lightness of
// the sidebar's --ink-2 (64 68 76) in the cool slate the glass solves its inks to (about 51 61 72,
// OKLCH hue 251), not the picture's hue, so it reads as the same grey as the sidebar and the cards.
// Where that grey would not be clear on the light under a character, it steps darker, one tone at
// a time, to the near-black at the end. Light type is white. Near-black and white are kept this
// far apart so that over any even patch of picture one of them reaches 4.5:1.
const GLYPH_TONES = [0.386, 0.33, 0.27, 0.16];
const GLYPH_HUE = (251 * Math.PI) / 180; // oklch() takes radians
const GLYPH_CHROMA = 0.022;
function glyphInks() {
  const tones = GLYPH_TONES.map(L => oklch(L, GLYPH_CHROMA * Math.min(1, L / 0.3), GLYPH_HUE));
  const light = [1, 1, 1];
  return {
    css: { tones: tones.map(css), light: css(light) },
    L: { tones: tones.map(luminance), light: luminance(light) },
  };
}

const moved = (a, b) => !b || Math.abs(a.left - b.left) > 0.5 || Math.abs(a.top - b.top) > 0.5
  || Math.abs(a.width - b.width) > 0.5 || Math.abs(a.height - b.height) > 0.5;

export function createScene() {
  const surfaces = new Map();
  let stage = null;
  let layers = [];
  let want = null;
  let token = 0;
  let raf = 0;
  let last = 0;
  let t0 = 0;
  let readyTimer = 0;
  let fellBack = false;
  let size = { width: 1, height: 1 };
  let resize = null;
  let stageTransform = '';
  let tune = DEFAULT_TUNE;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const accent = { cur: null, written: {}, key: '' };
  // Type straight on the picture: container element → its state; each character's ink by span.
  const inks = new Map();
  const glyphState = new WeakMap();
  let glyphInk = glyphInks(null);
  // Set when what is behind every character may have changed at once (a map arrived, a resize).
  let inkStale = true;
  // The ancestors that clip each element (overflow other than visible), worked out once.
  let clipsOf = new WeakMap();
  const media = {
    still: matchMedia('(prefers-reduced-motion: reduce)'),
    solid: matchMedia('(prefers-reduced-transparency: reduce)'),
  };

  function viewAt(ms) {
    const { width, height } = size;
    // A still picture is shown at its own size; only movement needs it enlarged.
    const { drift: d, parallax: p } = tune.scene;
    if (media.still.matches || (!d && !p)) return { width, height, tx: 0, ty: 0, s: 1 };
    const T = ms / 1000;
    // Slow, never-repeating drift (periods with no common multiple), plus a little parallax
    // against the pointer. The scale never drops below what covers the furthest the picture
    // can move, so no edge ever shows.
    const reach = Math.max(0.016 * d, 0.012 * d) + 0.012 * p;
    return {
      width,
      height,
      s: 1.002 + 2 * reach + 0.02 * d * (1 + Math.sin((T * TAU) / 53)) / 2,
      tx: width * (0.016 * d * Math.sin((T * TAU) / 67 + 1.3) - 0.012 * p * pointer.x),
      ty: height * (0.012 * d * Math.sin((T * TAU) / 59) - 0.012 * p * pointer.y),
    };
  }

  function statsUnder(rect, view, tier) {
    // What a wide blur pulls in from around the edges.
    const pad = 0.5 * tier.alpha * tier.gap * 0.6 * 7.4 * 0.6;
    let acc = null;
    for (const l of layers) {
      const map = project(view, l.pic);
      const s = { ...regionStats(l.pic, map, rect, pad), light: lightField(l.pic, map, rect) };
      acc = acc ? blendStats(acc, s, l.w) : s;
    }
    return acc;
  }

  function clipping(el) {
    let list = clipsOf.get(el);
    if (!list) {
      list = [];
      for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') list.push(a);
      }
      clipsOf.set(el, list);
    }
    return list;
  }

  // The part of `rect` the eye can see: inside the window and every scroll box around it (the
  // page scrolls in .shell__main). `boxes` caches the ancestors' boxes for this frame.
  function visibleOf(el, rect, boxes) {
    let out = intersect(rect, { left: 0, top: 0, right: size.width, bottom: size.height });
    for (const a of clipping(el)) {
      if (!out) break;
      let box = boxes.get(a);
      if (!box) boxes.set(a, (box = a.getBoundingClientRect()));
      out = intersect(out, box);
    }
    return out;
  }

  // A surface's own knobs: what the solver reads, plus the few that CSS applies directly. The
  // plate behind bare type is drawn in CSS alone, so it takes its light, shadow and frost from
  // these rather than from the solved glass layers.
  function applyTune(el, s) {
    const T = surfaceTune(tune[s.set]);
    s.tune = T;
    s.rect = null;
    writeVars(el, s.written, {
      '--r-xl': `${T.radius}px`,
      '--grain-a': String(T.grain),
      '--t-blur': num(T.blur),
      '--t-sat': num(T.sat),
      '--t-hl': num(T.highlight),
      '--t-rim': num(T.rim),
      '--t-sh': num(T.shadow),
      '--t-shd': num(T.shadowDistance),
    });
  }

  function markReady(el) {
    if (!('ready' in el.dataset)) el.dataset.ready = '';
  }

  function fallBack() {
    if (layers.length) return;
    fellBack = true;
    for (const el of surfaces.keys()) markReady(el);
  }

  function writeAccent(k) {
    const key = layers.map(l => `${l.id}:${l.w.toFixed(3)}`).join('|');
    if (key !== accent.key) {
      accent.key = key;
      const pal = layers.reduce((acc, l) => (acc ? blendPalette(acc, l.pic.palette, l.w) : l.pic.palette), null);
      const a = accentFrom(pal);
      accent.target = {};
      for (const [name, c] of Object.entries(a)) c.forEach((v, i) => { accent.target[`${name}${i}`] = v; });
      glyphInk = glyphInks(pal);
      writeVars(document.documentElement, accent.written, {
        '--glyph-dark': glyphInk.css.tones[0],
        '--glyph-dark-1': glyphInk.css.tones[1],
        '--glyph-dark-2': glyphInk.css.tones[2],
        '--glyph-deep': glyphInk.css.tones[3],
        '--glyph-light': glyphInk.css.light,
      });
    }
    if (!accent.cur) accent.cur = { ...accent.target };
    else approach(accent.cur, accent.target, k);
    const c = accent.cur;
    writeVars(document.documentElement, accent.written, {
      '--accent': rgbOf(c, 'accent'),
      '--accent-hi': rgbOf(c, 'hi'),
      '--accent-lo': rgbOf(c, 'lo'),
      '--accent-deep': rgbOf(c, 'deep'),
      '--accent-pale': rgbOf(c, 'pale'),
      '--accent-glow': rgbOf(c, 'glow'),
    });
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    const kp = 1 - Math.exp(-dt / 650);
    pointer.x += (pointer.tx - pointer.x) * kp;
    pointer.y += (pointer.ty - pointer.y) * kp;
    const view = viewAt(now - t0);
    const transform = `translate3d(${view.tx.toFixed(2)}px, ${view.ty.toFixed(2)}px, 0) scale(${view.s.toFixed(4)})`;
    const viewMoved = transform !== stageTransform;
    if (viewMoved) {
      stage.style.transform = transform;
      stageTransform = transform;
    }

    const fade = media.still.matches ? FADE_STILL_MS : FADE_MS;
    for (const l of layers) {
      l.w = ease(Math.min(1, (now - l.start) / fade));
      l.img.style.opacity = l.w.toFixed(3);
    }
    const top = layers[layers.length - 1];
    if (top && top.w >= 1 && layers.length > 1) {
      for (const l of layers.slice(0, -1)) l.img.remove();
      layers = [top];
    }
    if (!layers.length) return;

    const k = 1 - Math.exp(-dt / 260);
    const fading = layers.length > 1 || top.w < 1;
    const boxes = [];
    for (const [el, s] of surfaces) boxes.push([el, s, el.getBoundingClientRect()]);
    // Type on the picture is read before anything is written this frame.
    const glyphs = readGlyphs(now, viewMoved || fading);
    // A surface is re-solved when it moves, and while the picture moves under it.
    const drifting = !media.still.matches || fading;
    for (const [el, s, rect] of boxes) {
      // Not on screen: forget the material, so a slab coming back starts from what is behind it
      // now instead of easing over from wherever it was when it went.
      if (!rect.width || !rect.height) { s.cur = null; s.rect = null; continue; }
      if (moved(rect, s.rect) || (drifting && now - s.solvedAt > SOLVE_EVERY_MS)) {
        const tier = TIERS[s.tier];
        // One material over the whole panel, CARD_POLARITY. The solver still sets how thick the
        // fog is for the picture behind. The clock's card is bare (no
        // glass body, only a plate of fog) but it is a card: it takes the same material, and its
        // plate never clears away. Other bare type picks whichever reads on the picture, and
        // has a plate only where the picture asks for one.
        const clock = s.set === 'clock';
        const force = tier.gap || clock ? CARD_POLARITY : null;
        const m = solve(statsUnder(rect, view, tier), tier, {
          prev: s.polarity, force, plate: clock ? CLOCK_PLATE : 0, reduceTransparency: media.solid.matches, tune: s.tune,
        });
        s.target = flat(m);
        s.rect = rect;
        s.solvedAt = now;
        if (s.polarity !== m.polarity) {
          s.polarity = m.polarity;
          el.dataset.polarity = m.polarity;
        }
      }
      if (!s.target) continue;
      if (!s.cur) s.cur = { ...s.target };
      else approach(s.cur, s.target, k);
      writeVars(el, s.written, cssVars(s.cur));
      markReady(el);
    }
    if (glyphs.length) {
      // The picture as it is on screen now, in luminance: what each layer's map says (its
      // thumbnail until the map has arrived), crossfaded and under the vignette.
      writeGlyphs(glyphs, backdrop(layers.map(l => ({ map: l.map || mapFromPicture(l.pic), w: l.w })), view));
    }
    writeAccent(k);
  }

  // Each character of type on the picture, where it is on screen. Only containers on screen are
  // read, and only when something moved (the page scrolled, the picture drifted or faded, the
  // text changed) or a little while has passed.
  function readGlyphs(now, pictureMoved) {
    const out = [];
    const clipBoxes = new Map();
    const stale = inkStale;
    inkStale = false;
    for (const [el, g] of inks) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const visible = visibleOf(el, rect, clipBoxes);
      if (!visible) continue;
      if (!(stale || g.dirty || pictureMoved || moved(rect, g.rect) || now - g.readAt > GLYPHS_EVERY_MS)) continue;
      g.rect = rect;
      g.readAt = now;
      g.dirty = false;
      const large = new Map();
      for (const span of el.querySelectorAll('.bare-char')) {
        const r = span.getBoundingClientRect();
        if (!r.width || !r.height || !intersect(r, visible)) continue;
        const parent = span.parentElement;
        if (!large.has(parent)) {
          const cs = getComputedStyle(span);
          // Secondary lines (the build signature, the wallpaper credit: `data-quiet`) are held to
          // the large-type bar, 3:1, so they can keep the sidebar's grey on mid-tone picture.
          large.set(parent, isLarge(parseFloat(cs.fontSize), parseFloat(cs.fontWeight) || 400) || !!parent.closest('[data-quiet]'));
        }
        out.push([span, r, large.get(parent)]);
      }
    }
    return out;
  }

  function writeGlyphs(glyphs, bd) {
    for (const [span, rect, large] of glyphs) {
      const prev = glyphState.get(span);
      const light = glyphLight(bd, rect);
      const target = large ? TARGET.large : TARGET.text;
      // The lightest tone of grey that is clear on the darkest light under the character. Going
      // back to a lighter tone than it had wants a little headroom, so it does not flicker.
      const { tones } = glyphInk.L;
      let tone = tones.findIndex((L, i) => contrast(L, light.lo) >= ((prev?.tone ?? 0) > i ? target * 1.04 : target));
      if (tone < 0) tone = tones.length - 1;
      const next = pickInk(prev, light, { dark: tones[tone], light: glyphInk.L.light }, target);
      next.tone = next.ink === 'dark' ? tone : 0;
      if (prev?.ink !== next.ink) span.dataset.ink = next.ink;
      if (prev?.halo !== next.halo) span.toggleAttribute('data-halo', next.halo);
      if ((prev?.tone ?? 0) !== next.tone) {
        if (next.tone) span.dataset.tone = String(next.tone);
        else delete span.dataset.tone;
      }
      glyphState.set(span, next);
    }
  }

  async function show(id) {
    want = id;
    if (!stage) return;
    // Taken before the early return too, so a load still under way for another picture is
    // dropped when the one on screen is asked for again.
    const mine = ++token;
    if (layers.at(-1)?.id === id) return;
    const img = new Image();
    img.className = 'backdrop__layer';
    img.alt = '';
    img.decoding = 'async';
    img.src = srcOf(id, 'large');
    img.style.opacity = '0';
    try {
      const [pic] = await Promise.all([loadPicture(id), img.decode()]);
      if (mine !== token || !stage) return;
      stage.appendChild(img);
      const layer = { id, pic, img, start: performance.now(), w: 0, map: null };
      layers.push(layer);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex(pic.palette.mean));
      // The fine map follows; until then the thumbnail stands in for it.
      loadLuminanceMap(id).then(
        map => { layer.map = map; inkStale = true; },
        err => console.warn(`[scene] no luminance map for "${id}", reading its thumbnail instead:`, err),
      );
    } catch (err) {
      console.error(`[scene] background "${id}" could not be shown:`, err);
      fallBack();
    }
  }

  const onPointer = e => {
    pointer.tx = (e.clientX / size.width) * 2 - 1;
    pointer.ty = (e.clientY / size.height) * 2 - 1;
  };
  const onLeave = () => { pointer.tx = 0; pointer.ty = 0; };
  const onFonts = () => { inkStale = true; };

  return {
    attach(el) {
      stage = el;
      const frameEl = el.parentElement;
      size = { width: frameEl.clientWidth, height: frameEl.clientHeight };
      resize = new ResizeObserver(() => {
        size = { width: frameEl.clientWidth, height: frameEl.clientHeight };
        clipsOf = new WeakMap();
        inkStale = true;
      });
      resize.observe(frameEl);
      document.fonts?.addEventListener?.('loadingdone', onFonts);
      addEventListener('pointermove', onPointer, { passive: true });
      document.documentElement.addEventListener('pointerleave', onLeave);
      t0 = performance.now();
      last = 0;
      raf = requestAnimationFrame(frame);
      readyTimer = setTimeout(fallBack, READY_TIMEOUT_MS);
      if (want) show(want);
    },
    detach() {
      cancelAnimationFrame(raf);
      clearTimeout(readyTimer);
      resize?.disconnect();
      removeEventListener('pointermove', onPointer);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.fonts?.removeEventListener?.('loadingdone', onFonts);
      for (const l of layers) l.img.remove();
      layers = [];
      stage = null;
      stageTransform = '';
      token++;
    },
    setBackground: show,
    // New knobs: every surface is solved again on the next frame.
    setTune(next) {
      tune = next;
      inkStale = true;
      for (const [el, s] of surfaces) applyTune(el, s);
      const root = document.documentElement.style;
      root.setProperty('--grain-a', String(next.card.grain));
      root.setProperty('--r-xl', `${next.card.radius}px`);
    },
    // set: which set of knobs in the tuning panel this surface follows.
    register(el, tier, set = 'card') {
      const s = { tier, set, polarity: null, rect: null, solvedAt: 0, target: null, cur: null, written: {} };
      surfaces.set(el, s);
      applyTune(el, s);
      if (fellBack) markReady(el);
    },
    unregister(el) {
      surfaces.delete(el);
    },
    // Type straight on the picture whose characters (.glyph inside el) each pick their own ink.
    registerInk(el) {
      const g = { rect: null, readAt: 0, dirty: true, watch: new MutationObserver(() => { g.dirty = true; }) };
      g.watch.observe(el, { subtree: true, childList: true, characterData: true });
      inks.set(el, g);
    },
    unregisterInk(el) {
      inks.get(el)?.watch.disconnect();
      inks.delete(el);
    },
    // What the scene has decided, for checking it by hand: each character's ink and the
    // contrast it has, and which map each picture is read from.
    inspect() {
      const type = [];
      for (const el of inks.keys()) {
        for (const span of el.querySelectorAll('.bare-char')) type.push({ span, text: span.textContent, ...glyphState.get(span) });
      }
      return { type, inks: glyphInk.L, maps: layers.map(l => ({ id: l.id, w: l.w, map: l.map ? `${l.map.width}×${l.map.height}` : 'thumbnail' })) };
    },
    // A surface taking on another role in place (the sign-in card turning into the sidebar,
    // login/arrival.js): it follows the other set's knobs from now on, and its material eases
    // over from what it was instead of starting again.
    retune(el, set) {
      const s = surfaces.get(el);
      if (!s || s.set === set) return;
      s.set = set;
      applyTune(el, s);
    },
  };
}
