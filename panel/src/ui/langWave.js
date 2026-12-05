import { flushSync } from 'react-dom';
import { getLanguage, setLanguage } from '../i18n/language.js';

// Changing the language. The switch turns its drum to the new language, and the language falls
// from it into the page like a drop: a ring spreads from the button to the far corner of the
// screen, and everything behind it is in the other language. The ring is a band of refraction,
// so what is under it goes soft and a little brighter: text loses focus as the front reaches it
// and comes back sharp, in the new language, once it has passed. A weaker ring follows a beat behind, like water.
//
// It is a view transition. The browser keeps a picture of the page as it was, the panel changes
// language underneath at once, and the new page shows inside the growing ring. The switch is
// taken out of both pictures and drawn live above them, so its drum turns from the first frame and
// is never blurred. The page takes no clicks while it plays (under a second).
//
// No view transitions, reduced motion, or the language changed in another tab: it just changes.
// The styles are in login.css, next to the switch.

const VARS = ['--wave-x', '--wave-y', '--wave-far', '--wave-ms'];

export function switchLanguage(value, chip) {
  if (value === getLanguage()) return;
  const root = document.documentElement;
  const group = chip?.closest('.lang');
  if (
    typeof document.startViewTransition !== 'function' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    !group?.isConnected ||
    root.hasAttribute('data-lang-wave')
  ) {
    setLanguage(value);
    return;
  }

  // The ring starts at the button and runs until it has left the farthest corner, the
  // weaker ring behind it included. A longer way goes a little longer, not proportionally.
  const box = chip.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const w = innerWidth;
  const h = innerHeight;
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  const ms = Math.round(Math.min(940, Math.max(620, 420 + far * 0.32)));
  root.style.setProperty('--wave-x', `${x}px`);
  root.style.setProperty('--wave-y', `${y}px`);
  root.style.setProperty('--wave-far', `${Math.ceil(far + 240)}px`);
  root.style.setProperty('--wave-ms', `${ms}ms`);
  root.setAttribute('data-lang-wave', '');
  group.style.viewTransitionName = 'lang-switch';

  // Only in the new picture: the browser makes a layer of it, and that layer is the ring.
  const ring = document.createElement('div');
  ring.className = 'lang-wave';
  ring.setAttribute('aria-hidden', 'true');

  const done = () => {
    ring.remove();
    group.style.removeProperty('view-transition-name');
    root.removeAttribute('data-lang-wave');
    for (const name of VARS) root.style.removeProperty(name);
  };
  try {
    const flow = document.startViewTransition(() => {
      flushSync(() => setLanguage(value));
      document.body.append(ring);
    });
    // Skipped (the tab went to the background, say): the language has still changed.
    flow.ready.catch(() => {});
    flow.finished.then(done, done);
  } catch {
    done();
    setLanguage(value);
  }
}
