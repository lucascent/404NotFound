// Every <details> in the panel (高级设置, 附加 UCI 字段, nft chains, base files, docker ids…) opens
// and closes instead of jumping. One listener on the document takes over the summary's click, so
// pages keep writing plain <details> and get the motion for free.
//
// Opening: the element is pinned at its folded height, flipped open (so the chevron turns and
// React hears `toggle` right away), then grown to its natural height while the body rises in.
// Closing: the body fades, the element shrinks to the summary, and only then is `open` cleared.
// A second click mid-flight turns the motion round from wherever it is.
//
// Bodies rendered only once open (NativeSettings' Branch) arrive after we measured: a watcher
// re-aims the growth at the new height while it is still running. Afterwards the height is auto
// again, so anything the body does later is its own business.

const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
const IN_OUT = 'cubic-bezier(.65, 0, .35, 1)';
const EASE = 'cubic-bezier(.2, .8, .2, 1)';

const runs = new WeakMap(); // details → { opening, stop }

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const px = (v) => parseFloat(v) || 0;
const summaryOf = (d) => [...d.children].find((c) => c.tagName === 'SUMMARY');
const bodyOf = (d, summary) => [...d.children].filter((c) => c !== summary);
// Longer journeys take a little longer, within a range that never feels slow.
const span = (from, to, base) => Math.round(Math.min(base + 140, base + Math.abs(to - from) * 0.25));

function shutHeight(d, summary) {
  const s = getComputedStyle(d),
    m = getComputedStyle(summary);
  return (
    summary.offsetHeight + px(m.marginTop) + px(m.marginBottom) +
    px(s.paddingTop) + px(s.paddingBottom) + px(s.borderTopWidth) + px(s.borderBottomWidth)
  );
}

// Natural open height, read with the pin lifted for a moment (no frame is drawn in between).
function fullHeight(d) {
  const pinned = d.style.height;
  d.style.height = 'auto';
  const h = d.offsetHeight;
  d.style.height = pinned;
  return h;
}

function pin(d, h) {
  d.style.boxSizing = 'border-box';
  d.style.overflow = 'hidden';
  d.style.height = h + 'px';
}

function release(d) {
  d.style.removeProperty('box-sizing');
  d.style.removeProperty('overflow');
  d.style.removeProperty('height');
  d.removeAttribute('data-closing');
}

// Where the element is right now, then stop whatever was moving it.
function halt(d) {
  const run = runs.get(d);
  // The pin makes the computed height border-box, the same box the animations move.
  const h = px(getComputedStyle(d).height);
  const fade = bodyOf(d, summaryOf(d)).map((el) => px(getComputedStyle(el).opacity));
  if (run) run.stop();
  runs.delete(d);
  return { h, fade };
}

function rise(el, i, from = 0) {
  return el.animate(
    [
      { opacity: from, transform: from ? 'none' : 'translateY(6px)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 380, delay: 60 + Math.min(i, 6) * 35, easing: EASE, fill: 'backwards' },
  );
}

function open(d, summary, from, fade) {
  pin(d, from);
  d.removeAttribute('data-closing');
  d.open = true;
  const moving = [];
  let grow;

  const aim = (start) => {
    const to = fullHeight(d);
    grow?.cancel();
    grow = d.animate([{ height: start + 'px' }, { height: to + 'px' }], {
      duration: span(start, to, 380),
      easing: SETTLE,
    });
    d.style.height = to + 'px';
    grow.onfinish = end;
  };

  // Children React adds while we grow (lazy bodies) rise in too, and the growth re-aims at them.
  const mo = typeof MutationObserver === 'function' ? new MutationObserver((records) => {
    records.forEach((r) => r.addedNodes.forEach((n, i) => n.nodeType === 1 && moving.push(rise(n, i))));
    aim(px(getComputedStyle(d).height));
  }) : null;
  mo?.observe(d, { childList: true, subtree: true });

  const end = () => {
    mo?.disconnect();
    release(d);
    runs.delete(d);
  };
  const stop = () => {
    mo?.disconnect();
    if (grow) grow.onfinish = null;
    grow?.cancel();
    moving.forEach((a) => a.cancel());
  };
  runs.set(d, { opening: true, stop });

  bodyOf(d, summary).forEach((el, i) => moving.push(rise(el, i, fade?.[i] || 0)));
  aim(from);
}

function close(d, summary, from, fade) {
  const to = shutHeight(d, summary);
  pin(d, to);
  d.setAttribute('data-closing', '');
  const moving = bodyOf(d, summary).map((el, i) =>
    el.animate([{ opacity: fade?.[i] ?? 1 }, { opacity: 0 }], { duration: 160, easing: EASE, fill: 'forwards' }),
  );
  const shrink = d.animate([{ height: from + 'px' }, { height: to + 'px' }], {
    duration: span(from, to, 300),
    easing: IN_OUT,
  });
  const stop = () => {
    shrink.onfinish = null;
    shrink.cancel();
    moving.forEach((a) => a.cancel());
  };
  shrink.onfinish = () => {
    d.open = false;
    stop();
    release(d);
    runs.delete(d);
  };
  runs.set(d, { opening: false, stop });
}

function onClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const summary = e.target.closest?.('summary');
  const d = summary?.parentElement;
  if (!d || d.tagName !== 'DETAILS' || summaryOf(d) !== summary) return;
  // Controls inside a summary do their own thing; the browser would not toggle for them either.
  const inner = e.target.closest('a, button, input, select, textarea, label');
  if (inner && summary.contains(inner) && inner !== summary) return;
  // Summaries that only rewrap themselves (no body) and reduced motion keep the native toggle.
  if (!bodyOf(d, summary).length || d.hasAttribute('data-instant') || calm()) return;

  e.preventDefault();
  const run = runs.get(d);
  const opening = run ? !run.opening : !d.open;
  const { h, fade } = run ? halt(d) : { h: d.offsetHeight, fade: null };
  if (opening) open(d, summary, h, fade);
  else close(d, summary, h, fade);
}

export function installDetailsMotion() {
  if (typeof document === 'undefined' || window.__detailsMotion) return;
  window.__detailsMotion = true;
  document.addEventListener('click', onClick);
}
