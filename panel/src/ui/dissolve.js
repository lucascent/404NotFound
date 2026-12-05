// How a dialog leaves. React has already removed it by the time this runs, so we work on a
// copy ("ghost") of its layer taken just before removal: the page state changes at once and
// the ghost plays out on its own, then deletes itself.
//
// dissolve: every dialog, however it closed (×, Esc, outside, 取消, 确认, saved…). A soft edge
//   sweeps left to right and the glass behind it breaks into dust that drifts up and away.
// fade: only with reduced motion. A short fade.

const SWEEP = 640; // ms for the edge to cross the dialog
const BAND = 0.14; // how far the ragged edge reaches either way, as a share of the dialog's width
const LIFE = [700, 1300]; // ms a grain of dust lives
const DENSITY = 1 / 60; // grains per px² of dialog
const MAX_GRAINS = 16000;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// Copy a piece of the page while it is still there: what the DOM clone leaves behind (scroll
// offsets, typed values, canvas pixels) is read now; run `fixes` once the ghost is in place.
export function cloneLive(node) {
  const ghost = node.cloneNode(true);
  const from = node.querySelectorAll('*'),
    to = ghost.querySelectorAll('*');
  const fixes = [];
  if (ghost.id) ghost.removeAttribute('id');
  from.forEach((el, i) => {
    const copy = to[i];
    if (copy.id) copy.removeAttribute('id');
    if (el.scrollTop || el.scrollLeft) fixes.push(() => copy.scrollTo(el.scrollLeft, el.scrollTop));
    if (el instanceof HTMLInputElement) {
      copy.value = el.value;
      copy.checked = el.checked;
    } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      copy.value = el.value;
    } else if (el instanceof HTMLCanvasElement && el.width && el.height) {
      fixes.push(() => copy.getContext('2d')?.drawImage(el, 0, 0));
    }
  });
  return { ghost, fixes };
}

export function captureLayer(layer) {
  if (!layer?.isConnected) return null;
  const { ghost, fixes } = cloneLive(layer);
  const dialog = layer.querySelector('.dialog');
  const ink = dialog && getComputedStyle(dialog).getPropertyValue('--ink').trim();
  return { layer, ghost, fixes, ink: ink || '235 237 242' };
}

// Called after React's commit. If the original is still there (StrictMode's practice unmount,
// or the dialog only re-rendered), there is nothing to animate.
export function playExit(shot, mode) {
  if (!shot || shot.layer.isConnected) return;
  const { ghost, fixes } = shot;
  ghost.classList.add('dialog-layer--ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  document.body.appendChild(ghost);
  fixes.forEach((fix) => fix());
  const dialog = ghost.querySelector('.dialog'),
    scrim = ghost.querySelector('.dialog-scrim');
  if (!dialog) return ghost.remove();

  if (mode !== 'dissolve' || reduced()) {
    // Opacity on the layer or the dialog would cut the glass off from the picture behind it
    // (an ancestor with opacity, mask or clip-path isolates backdrop-filter), so each layer
    // fades on its own.
    const timing = { duration: reduced() ? 120 : 200, easing: 'ease-out', fill: 'forwards' };
    const fades = [scrim, ...layersOf(dialog)].filter(Boolean).map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], timing));
    dialog.animate([{ scale: 1, boxShadow: getComputedStyle(dialog).boxShadow }, { scale: 0.985, boxShadow: 'none' }], timing);
    fades[0].onfinish = () => ghost.remove();
    return;
  }
  dissolve(dialog, { ink: shot.ink, scrim, done: () => ghost.remove() });
}

// What makes up the dialog's picture: the glass layers and the content. The clip goes on these
// one by one, never on the dialog, for the same backdrop-filter reason as above.
const layersOf = (dialog) =>
  [...dialog.children].flatMap((el) => (el.classList.contains('glass__body') ? [...el.children] : [el]));
// A Glass element is clipped layer by layer; anything else (a card in a well) clips itself, which
// keeps its own backdrop-filter if it has one.
const clipLayers = (el) => ([...el.children].some((c) => c.classList.contains('glass__body')) ? layersOf(el) : [el]);

// Break `dialog` (any element) into dust from left to right. `swept` runs once the edge has
// crossed it (the element is gone from view), `done` once the last grain has faded.
function dissolve(dialog, { ink, scrim, swept, done }) {
  const box = dialog.getBoundingClientRect();
  const layers = clipLayers(dialog).map((el) => {
    const r = el.getBoundingClientRect();
    return { el, left: r.left, top: r.top };
  });
  // The edge's shape: one offset (-1…1) every ~12px down the dialog, smoothed a touch so it
  // reads as crumbling rather than as noise.
  const rows = Math.max(8, Math.round(box.height / 12)),
    step = box.height / rows;
  const raw = Array.from({ length: rows + 1 }, () => rand(-1, 1));
  const jag = raw.map((v, i) => (v * 2 + (raw[i - 1] ?? v) + (raw[i + 1] ?? v)) / 4);
  dialog.animate([{ boxShadow: getComputedStyle(dialog).boxShadow }, { boxShadow: 'none' }], {
    duration: SWEEP,
    easing: 'ease-in',
    fill: 'forwards',
  });
  const radius = parseFloat(getComputedStyle(dialog).borderTopLeftRadius) || 24;
  scrim?.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: SWEEP + 160,
    easing: 'cubic-bezier(.4,0,.6,1)',
    fill: 'forwards',
  });

  const dpr = Math.min(devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.className = 'dialog-dust';
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Two tones: the scene's ink, so the dust reads against whatever the picture is, and a pale
  // frost for the glass itself.
  const tones = [`rgb(${ink.replace(/\s+/g, ',')})`, 'rgb(236,240,248)'];
  const total = Math.min(MAX_GRAINS, Math.round(box.width * box.height * DENSITY));
  const band = box.width * BAND;
  const grains = [];
  let spawned = 0,
    last = performance.now();
  const start = last;

  // Inside the rounded rectangle?
  const inside = (x, y) => {
    const dx = Math.max(box.left + radius - x, 0, x - (box.right - radius));
    const dy = Math.max(box.top + radius - y, 0, y - (box.bottom - radius));
    return dx * dx + dy * dy <= radius * radius;
  };

  const frame = (now) => {
    const dt = Math.min(now - last, 40) / 1000;
    last = now;
    const t = Math.min((now - start) / SWEEP, 1);
    const p = easeInOut(t);
    // The edge runs from fully off the left (all glass) to fully off the right (none left).
    const edge = -BAND + p * (1 + 2 * BAND);
    const edgeX = box.left + edge * box.width;
    // A ragged edge, trembling a little from frame to frame. clip-path, not mask: a mask on an
    // element switches off its own backdrop-filter in Chromium, clip-path keeps the frost.
    const wobble = now / 90;
    const edgeAt = (i) => edgeX + jag[i] * band * 0.4 + Math.sin(wobble + i * 2.3) * 3;
    for (const { el, left, top } of layers) {
      // 60px of slack above and below for the soft halo that spills past the glass.
      const y0 = box.top - top - 60,
        y1 = box.bottom - top + 60;
      const pts = jag.map((_, i) => `${edgeAt(i) - left}px ${box.top + i * step - top}px`);
      pts.unshift(`${edgeAt(0) - left}px ${y0}px`);
      pts.push(`${edgeAt(rows) - left}px ${y1}px`, `99999px ${y1}px`, `99999px ${y0}px`);
      el.style.clipPath = `polygon(${pts.join(',')})`;
    }

    // Release dust in proportion to how much glass the edge crossed this frame.
    const due = Math.round(total * p) - spawned;
    for (let i = 0; i < due; i++) {
      // Just behind the ragged edge, where the glass has just broken off.
      const y = rand(box.top, box.bottom);
      const x = edgeAt(Math.round((y - box.top) / step)) - rand(-2, band * 0.45);
      spawned++;
      if (x < box.left || x > box.right || !inside(x, y)) continue;
      grains.push({
        x,
        y,
        vx: rand(40, 150),
        vy: -rand(25, 120),
        size: rand(0.8, 2.4),
        life: rand(LIFE[0], LIFE[1]) / 1000,
        age: 0,
        alpha: rand(0.45, 0.95),
        tone: Math.random() < 0.45 ? 0 : 1,
        seed: Math.random() * 6.28,
      });
    }

    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let tone = 0; tone < 2; tone++) {
      ctx.fillStyle = tones[tone];
      for (const g of grains) {
        if (g.tone !== tone) continue;
        const k = 1 - g.age / g.life;
        ctx.globalAlpha = g.alpha * k * k;
        const s = g.size * (0.6 + 0.4 * k);
        ctx.fillRect(g.x, g.y, s, s);
      }
    }
    ctx.globalAlpha = 1;
    for (let i = grains.length - 1; i >= 0; i--) {
      const g = grains[i];
      g.age += dt;
      if (g.age >= g.life) {
        grains[i] = grains.at(-1);
        grains.pop();
        continue;
      }
      // A little curl so the dust swirls instead of flying in straight lines.
      g.vx += Math.sin(g.age * 5 + g.seed) * 60 * dt;
      g.vy += Math.cos(g.age * 4 + g.seed) * 40 * dt - 30 * dt;
      g.vx *= 1 - 0.9 * dt;
      g.vy *= 1 - 0.6 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }

    if (t >= 1 && swept) {
      swept();
      swept = null;
    }
    if (t < 1 || grains.length) requestAnimationFrame(frame);
    else {
      canvas.remove();
      done?.();
    }
  };
  requestAnimationFrame(frame);
}

// A card (or any block in a list) being deleted: it breaks into dust where it stands, then
// `commit` removes it from the data and the blocks after it slide into the gap.
//   remove={(e) => dustAway(e.currentTarget.closest('.card'), () => form.remove(...))}
// Read the element before any await (a confirm), since the event is gone by then.
export async function dustAway(node, commit) {
  if (!node?.isConnected) return commit();
  const parent = node.parentElement;
  if (!reduced()) {
    // A copy takes the card's place, out of the flow, while the card itself keeps its slot
    // (invisible) so nothing moves until the dust has swept across.
    const { ghost, fixes } = cloneLive(node);
    const r = node.getBoundingClientRect(),
      pr = parent.getBoundingClientRect();
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    Object.assign(ghost.style, {
      position: 'absolute',
      margin: '0',
      left: r.left - pr.left - parent.clientLeft + parent.scrollLeft + 'px',
      top: r.top - pr.top - parent.clientTop + parent.scrollTop + 'px',
      width: r.width + 'px',
      height: r.height + 'px',
      pointerEvents: 'none',
    });
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    parent.appendChild(ghost);
    fixes.forEach((fix) => fix());
    node.style.visibility = 'hidden';
    const ink = getComputedStyle(node).getPropertyValue('--ink').trim() || '235 237 242';
    await new Promise((swept) => dissolve(ghost, { ink, swept, done: () => ghost.remove() }));
  }
  const others = [...parent.children].filter((el) => el !== node && el.isConnected && el.style.position !== 'absolute');
  const before = new Map(others.map((el) => [el, el.getBoundingClientRect()]));
  const height = parent.getBoundingClientRect().height;
  try {
    commit();
  } catch (e) {
    node.style.visibility = '';
    throw e;
  }
  // Wait for React to take the card out, then slide the rest from where they were.
  for (let i = 0; i < 60 && node.isConnected; i++) await new Promise((r) => setTimeout(r, 16));
  if (node.isConnected) return void (node.style.visibility = '');
  const timing = { duration: reduced() ? 0 : 420, easing: 'cubic-bezier(.22,1,.36,1)' };
  if (!timing.duration) return;
  for (const [el, was] of before) {
    if (!el.isConnected) continue;
    const now = el.getBoundingClientRect();
    const dx = was.left - now.left,
      dy = was.top - now.top;
    if (dx || dy) el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], timing);
  }
  const after = parent.getBoundingClientRect().height;
  if (after !== height) parent.animate([{ height: height + 'px', overflow: 'clip' }, { height: after + 'px', overflow: 'clip' }], timing);
}
