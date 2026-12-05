// Form rows that come and go while a form is open (a switch that reveals its settings, a choice
// that swaps one set of fields for another) open and close instead of jumping. A new row opens
// from nothing to its height and its label and control rise in after it; a row that goes is
// replaced for a moment by an inert copy that folds shut, so the card around it shrinks with it.
// Everything below follows the motion because the rows really change height.
//
// React has already removed a leaving row by the time we hear of it, so the copy is a clone put
// back where the row was. React never holds a reference to it, inserts its own nodes relative to
// its own nodes, and the clone is gone a third of a second later.

import { moveButtons } from './buttonMotion.js';

const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
const IN_OUT = 'cubic-bezier(.65, 0, .35, 1)';
const EASE = 'cubic-bezier(.2, .8, .2, 1)';

const isRow = (n) => n.nodeType === 1 && n.classList.contains('frow') && !n.hasAttribute('data-leaving');
const leaving = new WeakMap(); // container → Set of copies still folding

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function open(row, i) {
  const s = getComputedStyle(row);
  row.getAnimations().forEach((a) => a.cancel());
  row.style.overflow = 'hidden';
  const a = row.animate(
    [
      { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderTopColor: 'transparent' },
      { height: s.height, paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, borderTopWidth: s.borderTopWidth, borderTopColor: s.borderTopColor },
    ],
    { duration: 440, delay: Math.min(i, 6) * 30, easing: SETTLE, fill: 'backwards' },
  );
  const done = () => row.style.removeProperty('overflow');
  a.onfinish = done;
  a.oncancel = done;
  [...row.children].forEach((el, j) =>
    el.animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 420, delay: 90 + Math.min(i, 6) * 45 + j * 50, easing: EASE, fill: 'backwards' },
    ),
  );
}

function copy(row) {
  const ghost = row.cloneNode(true);
  ghost.setAttribute('data-leaving', '');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.removeAttribute('id');
  // Names first: a checked radio copy carrying the real group's name would uncheck the real one.
  ghost.querySelectorAll('[id], [name]').forEach((el) => {
    el.removeAttribute('id');
    el.removeAttribute('name');
  });
  const from = row.querySelectorAll('input, select, textarea');
  const to = ghost.querySelectorAll('input, select, textarea');
  from.forEach((el, i) => {
    if (!to[i]) return;
    if (el.type === 'checkbox' || el.type === 'radio') to[i].checked = el.checked;
    else to[i].value = el.value;
  });
  return ghost;
}

function close(ghost, set) {
  const s = getComputedStyle(ghost);
  ghost.style.overflow = 'hidden';
  ghost.style.pointerEvents = 'none';
  [...ghost.children].forEach((el) =>
    el.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(-6px)' },
      ],
      { duration: 200, easing: EASE, fill: 'forwards' },
    ),
  );
  const a = ghost.animate(
    [
      { height: s.height, paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, borderTopWidth: s.borderTopWidth, borderTopColor: s.borderTopColor },
      { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderTopWidth: '0px', borderTopColor: 'transparent' },
    ],
    { duration: 360, delay: 40, easing: IN_OUT, fill: 'forwards' },
  );
  a.onfinish = () => {
    ghost.remove();
    set.delete(ghost);
  };
}

function finish(root) {
  const set = leaving.get(root);
  if (!set) return;
  set.forEach((g) => g.remove());
  set.clear();
}

// Handles one batch of mutation records under `root`. Returns 'swap' when every row was replaced
// at once (the caller may move the whole container instead), otherwise nothing.
export function moveRows(records, root) {
  if (calm()) return undefined;
  // A tab switch slides the whole body in (Shell's TabStage) and the rows it swaps are the old
  // tab's, not ones a field hid: leave that to the slide.
  if (root.getAnimations?.().length) return undefined;
  // Buttons that come and go in a button row unfold and fold the same way (buttonMotion.js).
  moveButtons(records);
  const removed = new Set(),
    added = [];
  for (const r of records) {
    r.removedNodes.forEach((n) => isRow(n) && removed.add(n));
    r.addedNodes.forEach((n) => isRow(n) && added.push(n));
  }
  // A row taken out and put back (a reorder) neither opens nor leaves.
  const fresh = added.filter((n) => n.isConnected && !removed.has(n));
  const gone = [...removed].filter((n) => !n.isConnected);
  if (!fresh.length && !gone.length) return undefined;
  if (fresh.length) finish(root);

  const kept = root.querySelectorAll('.frow:not([data-leaving])').length - fresh.length;
  if (gone.length && !kept) return 'swap';

  if (gone.length) {
    let set = leaving.get(root);
    if (!set) leaving.set(root, (set = new Set()));
    const copies = new Map();
    // Walk back from the last removal: each row goes in front of whatever followed it, which is
    // either still on the page or a copy already put back.
    for (const r of [...records].reverse()) {
      const parent = r.target;
      if (!parent.isConnected) continue;
      for (const row of [...r.removedNodes].reverse()) {
        if (!gone.includes(row) || copies.has(row)) continue;
        const ghost = copy(row);
        const next = r.nextSibling && (copies.get(r.nextSibling) || (r.nextSibling.parentNode === parent ? r.nextSibling : null));
        const prev = r.previousSibling?.parentNode === parent ? r.previousSibling : null;
        if (next) parent.insertBefore(ghost, next);
        else if (prev) prev.after(ghost);
        else parent.append(ghost);
        copies.set(row, ghost);
        set.add(ghost);
      }
    }
    copies.forEach((ghost) => close(ghost, set));
  }
  fresh.forEach(open);
  return undefined;
}

// For containers with no observer of their own (dialog bodies).
export function watchRows(root) {
  if (!root || typeof MutationObserver !== 'function') return () => {};
  const mo = new MutationObserver((records) => {
    moveRows(records, root);
    mo.takeRecords();
  });
  mo.observe(root, { childList: true, subtree: true });
  return () => {
    mo.disconnect();
    finish(root);
  };
}
