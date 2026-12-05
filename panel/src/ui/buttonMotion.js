// Buttons that come and go inside a button row (启动 giving way to 重启 and 停止 once a service
// runs, a row action swapped for another) cross-fade in place instead of popping, and the buttons
// around them glide to where they now sit (查看软件包 slides over once, straight to its new spot).
//
// It is a measured swap, not a size animation: the row is laid out once as it was (the leaving
// buttons put back as copies, the new ones held out) and once as it is now. The leaving copies are
// lifted out of the flow and fade where they stood, the new buttons fade up where they will stay,
// and every button that stayed is moved from its old place to its new one with a transform. The
// new layout is in force from the first frame, so nothing overshoots or shoves its neighbours.
//
// Only a button added to, or taken from, a row that was already on the page counts: a whole new
// toolbar or form row arrives with its parent (rowMotion.js opens those). Like rowMotion, a
// leaving copy is a clone put back where React's button was; React never holds a reference to it.

const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const OUT = 'cubic-bezier(.4, 0, 1, 1)';

const BUTTON = '.sbtn, .icon-btn';
const isButton = (n) => n.nodeType === 1 && n.matches(BUTTON) && !n.hasAttribute('data-leaving');
const isRow = (el) => {
  const d = el && getComputedStyle(el).display;
  return d === 'flex' || d === 'inline-flex';
};

function copy(el) {
  const ghost = el.cloneNode(true);
  ghost.setAttribute('data-leaving', '');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.removeAttribute('id');
  ghost.removeAttribute('href');
  ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  return ghost;
}

// Lifts a copy out of the flow onto the spot it was measured at, whatever its containing block.
function lift(ghost, at) {
  Object.assign(ghost.style, {
    position: 'absolute',
    margin: '0',
    left: '0px',
    top: '0px',
    width: `${at.width}px`,
    height: `${at.height}px`,
    pointerEvents: 'none',
    zIndex: '0',
  });
  const now = ghost.getBoundingClientRect();
  ghost.style.left = `${at.left - now.left}px`;
  ghost.style.top = `${at.top - now.top}px`;
}

// Fades run from and to the button's own opacity, so a disabled one (dimmed) doesn't flash.
const own = (el) => getComputedStyle(el).opacity;

function fadeOut(ghost) {
  const a = ghost.animate(
    [
      { opacity: own(ghost), scale: '1', filter: 'blur(0px)' },
      { opacity: 0, scale: '.92', filter: 'blur(4px)' },
    ],
    { duration: 220, easing: OUT, fill: 'forwards' },
  );
  a.onfinish = () => ghost.remove();
  a.oncancel = () => ghost.remove();
}

function fadeIn(el, i) {
  el.animate(
    [
      { opacity: 0, scale: '.92', filter: 'blur(4px)' },
      { opacity: own(el), scale: '1', filter: 'blur(0px)' },
    ],
    { duration: 380, delay: 70 + Math.min(i, 4) * 45, easing: EASE, fill: 'backwards' },
  );
}

const slides = (el) => el.getAnimations().filter((a) => a.id === 'btn-slide');

// One batch of mutation records. The caller has already ruled out reduced motion and a tab or
// page swap (rowMotion.moveRows).
export function moveButtons(records) {
  const removed = new Set(),
    added = new Set(),
    parents = new Set();
  for (const r of records) {
    r.removedNodes.forEach((n) => isButton(n) && removed.add(n));
    r.addedNodes.forEach((n) => {
      if (n.nodeType !== 1) return;
      parents.add(n);
      if (isButton(n)) added.add(n);
    });
  }
  // A button taken out and put back (a reorder) neither appears nor leaves, and one that arrived
  // inside a new row came with it.
  const settled = (row) => row?.isConnected && !parents.has(row) && !row.closest('[data-leaving]') && isRow(row);
  const fresh = [...added].filter((n) => n.isConnected && !removed.has(n) && settled(n.parentElement));
  const gone = [...removed].filter((n) => !n.isConnected && !added.has(n));
  if (!fresh.length && !gone.length) return;

  // Put the leaving buttons back as copies where they were.
  const ghosts = [];
  if (gone.length) {
    const copies = new Map();
    for (const r of [...records].reverse()) {
      const row = r.target;
      if (!settled(row)) continue;
      for (const el of [...r.removedNodes].reverse()) {
        if (!gone.includes(el) || copies.has(el)) continue;
        const ghost = copy(el);
        const next = r.nextSibling && (copies.get(r.nextSibling) || (r.nextSibling.parentNode === row ? r.nextSibling : null));
        const prev = r.previousSibling?.parentNode === row ? r.previousSibling : null;
        if (next) row.insertBefore(ghost, next);
        else if (prev) prev.after(ghost);
        else row.append(ghost);
        copies.set(el, ghost);
        ghosts.push(ghost);
      }
    }
  }
  const rows = new Set([...fresh, ...ghosts].map((n) => n.parentElement));
  const freshSet = new Set(fresh);
  const kept = [];
  rows.forEach((row) =>
    [...row.children].forEach((c) => {
      if (!freshSet.has(c) && !c.hasAttribute('data-leaving')) kept.push(c);
    }),
  );

  // The row as it was: copies in, new buttons out. Positions are read as drawn, so a slide still
  // under way carries on from where it is.
  fresh.forEach((el) => {
    el.getAnimations().forEach((a) => a.cancel());
    el.style.setProperty('display', 'none', 'important');
  });
  const before = new Map();
  [...kept, ...ghosts].forEach((el) => before.set(el, el.getBoundingClientRect()));

  // The row as it is now.
  ghosts.forEach((g) => lift(g, before.get(g)));
  fresh.forEach((el) => el.style.removeProperty('display'));
  kept.forEach((el) => slides(el).forEach((a) => a.cancel()));

  kept.forEach((el) => {
    const was = before.get(el),
      now = el.getBoundingClientRect();
    const dx = was.left - now.left,
      dy = was.top - now.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    const a = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: 480, easing: SETTLE });
    a.id = 'btn-slide';
  });
  ghosts.forEach(fadeOut);
  fresh.forEach(fadeIn);
}
