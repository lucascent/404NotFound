// Entries of a list field (DynamicList: DUID/IAIDs, tags, DNS servers…) open and fold instead of
// popping. 添加 opens a new entry from nothing to its height, pushing the add button down, while the
// field and its remove button rise in after it. 移除 folds the entry shut: React has already taken
// it out, so an inert copy is put back where it was and folds, and the entries below slide up with
// it. The list's grid gap opens and closes with the entry, so nothing below it jumps by the gap.
//
// Same curves and timings as rowMotion.js, which does this for whole form rows.

const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
const IN_OUT = 'cubic-bezier(.65, 0, .35, 1)';
const EASE = 'cubic-bezier(.2, .8, .2, 1)';

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const gapOf = (row) => parseFloat(getComputedStyle(row.parentElement).rowGap) || 0;

export function entryIn(row) {
  if (!row?.animate || calm()) return;
  const h = row.offsetHeight;
  const gap = gapOf(row);
  row.style.overflow = 'hidden';
  const a = row.animate(
    [
      { height: '0px', marginBottom: `${-gap}px` },
      { height: `${h}px`, marginBottom: '0px' },
    ],
    { duration: 420, easing: SETTLE, fill: 'backwards' },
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
      { duration: 400, delay: 80 + j * 50, easing: EASE, fill: 'backwards' },
    ),
  );
}

// A copy of `row` to put back after React removes it. Taken before the removal, so the field
// still shows what was typed.
export function entryCopy(row) {
  if (!row?.animate || calm()) return null;
  const ghost = row.cloneNode(true);
  ghost.setAttribute('data-leaving', '');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.querySelectorAll('[id], [name], [list]').forEach((el) => {
    el.removeAttribute('id');
    el.removeAttribute('name');
    el.removeAttribute('list');
  });
  const from = row.querySelectorAll('input');
  ghost.querySelectorAll('input').forEach((el, i) => from[i] && (el.value = from[i].value));
  return ghost;
}

// Puts the copy back in front of `next` (the entry that followed it, or the add button) and folds it.
export function entryOut(ghost, next) {
  if (!ghost || !next?.isConnected) return;
  next.before(ghost);
  const h = ghost.offsetHeight;
  const gap = gapOf(ghost);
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
      { height: `${h}px`, marginBottom: '0px' },
      { height: '0px', marginBottom: `${-gap}px` },
    ],
    { duration: 340, delay: 40, easing: IN_OUT, fill: 'forwards' },
  );
  // A timer as well as onfinish: a background tab draws no frames and would keep the copy.
  const gone = () => ghost.remove();
  a.onfinish = gone;
  setTimeout(gone, 600);
}

// The form row centres its label beside an empty list (only the add button) and puts it at the
// top once there are entries (ui.css), so the first entry in, or the last one out, would make the
// label column hop. Where each column of the row stood before the change…
export function columnTops(el) {
  const frow = el?.closest('.frow');
  return frow ? [...frow.children].map((c) => c.getBoundingClientRect().top) : null;
}

// …and, once the list has changed, each column glides from there to where it now sits.
export function columnsGlide(el, tops) {
  const frow = el?.closest('.frow');
  if (!frow || !tops || calm()) return;
  [...frow.children].forEach((c, i) => {
    const dy = (tops[i] ?? 0) - c.getBoundingClientRect().top;
    if (Math.abs(dy) < 0.5) return;
    c.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 420, easing: SETTLE });
  });
}
