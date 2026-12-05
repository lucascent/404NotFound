import { useLayoutEffect, useRef, useState } from 'react';

// A part of a page that a button shows and hides (Software's 配置软件源: the file picker and the
// editor slab) opens instead of popping in. It sits in the bento as one full-width row:
//
// Opening: the row grows from nothing to its natural height, so the slabs below are pushed down
// rather than jumping, while the content drops the last few pixels into place. The glass frosts
// in on its own (--presence, once the scene has solved it) and Tile raises its body.
// Closing: the content fades (glass on --presence: opacity on glass would leave it clear) and
// lifts away while the row folds up, the gap below it folding too; only then is it unmounted.
// A second click mid-flight turns the motion round from wherever it is.
//
// The row is a one-track grid animated from 0fr to 1fr, so content that changes height while it
// is opening (an editor still reading its file) is followed without measuring.

const SETTLE = 'cubic-bezier(.22, 1, .36, 1)';
const IN_OUT = 'cubic-bezier(.65, 0, .35, 1)';
const OPEN_MS = 560;
const CLOSE_MS = 380;
const LIFT = 8;

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const px = (v) => parseFloat(v) || 0;
const isGlass = (el) => el.classList.contains('glass');
const presence = (el) => (isGlass(el) ? px(getComputedStyle(el).getPropertyValue('--presence')) : px(getComputedStyle(el).opacity));

export function Unfold({ open, children }) {
  const [was, setWas] = useState(open);
  const [leaving, setLeaving] = useState(false);
  // Decided while rendering, so the closing commit still has the content to fold away.
  if (was !== open) {
    setWas(open);
    setLeaving(!open);
  }
  const kept = useRef(children);
  if (open) kept.current = children;
  const box = useRef(null);
  const inner = useRef(null);
  const run = useRef(null); // { anims, timer }
  const mounted = useRef(false);

  useLayoutEffect(() => {
    // Folding away, nothing in it can be reached.
    if (box.current) box.current.inert = !open;
    // Open from the start (the page drawn with it showing): it is simply there.
    if (!mounted.current) {
      mounted.current = true;
      return undefined;
    }
    const el = box.current;
    const body = inner.current;
    if (!el || !body || !el.animate || calm()) {
      if (!open) setLeaving(false);
      return undefined;
    }
    // Where it is now: folded (just mounted), whole, or part way if a motion is turned round.
    const full = body.scrollHeight || 1;
    const f = run.current ? Math.min(1, el.getBoundingClientRect().height / full) : open ? 0 : 1;
    const kids = [...body.children];
    const from = run.current ? kids.map(presence) : null;
    if (run.current) {
      clearTimeout(run.current.timer);
      run.current.anims.forEach((a) => a.cancel());
    }
    const gap = px(getComputedStyle(el.parentElement).rowGap);
    const share = open ? 1 - f : f;
    const duration = Math.max(200, Math.round((open ? OPEN_MS : CLOSE_MS) * share));
    const timing = { duration, easing: open ? SETTLE : IN_OUT, fill: 'forwards' };
    el.dataset.moving = '';
    const anims = [
      el.animate(
        {
          gridTemplateRows: [`${f}fr`, open ? '1fr' : '0fr'],
          marginBottom: [`${-gap * (1 - f)}px`, open ? '0px' : `${-gap}px`],
        },
        timing,
      ),
    ];
    kids.forEach((kid, i) => {
      const was = from ? from[i] : open ? null : 1;
      const lift = [`translateY(${-LIFT * (1 - f)}px)`, open ? 'none' : `translateY(${-LIFT}px)`];
      const fade = isGlass(kid) ? '--presence' : 'opacity';
      // Fresh glass fades in with the scene; only content (or glass turned round) is faded here.
      const frames = was == null ? { transform: lift } : { transform: lift, [fade]: [was, open ? 1 : 0] };
      anims.push(
        kid.animate(frames, {
          ...timing,
          duration: open ? duration : Math.round(duration * 0.8),
          delay: open ? Math.min(i, 4) * 40 : 0,
        }),
      );
    });
    // A timer, not `finished`: a tab in the background draws no frames and would never finish.
    const timer = setTimeout(() => {
      run.current = null;
      if (open) {
        delete el.dataset.moving;
        anims.forEach((a) => a.cancel());
      } else setLeaving(false);
    }, duration + (open ? Math.min(kids.length - 1, 4) * 40 : 0));
    run.current = { anims, timer };
    return undefined;
  }, [open]);

  useLayoutEffect(() => () => run.current && clearTimeout(run.current.timer), []);

  if (!open && !leaving) return null;
  return (
    <div ref={box} className="unfold" aria-hidden={open ? undefined : true}>
      <div ref={inner} className="unfold__inner">
        {open ? children : kept.current}
      </div>
    </div>
  );
}
