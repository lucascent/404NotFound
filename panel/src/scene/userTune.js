// The glass as this browser's user has adjusted it in the sidebar's tuning panel, over the
// hand-tuned defaults (tuning.js). Only known knobs of known sets are read back, so an old or
// edited entry can't feed the solver anything it doesn't expect.
import { DEFAULT_TUNE, knobsOf, SETS } from './tuning.js';

const KEY = 'openwrt-panel.glass';

export function loadTune() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY));
  } catch {
    /* unreadable: defaults */
  }
  if (!saved || typeof saved !== 'object') return DEFAULT_TUNE;
  return Object.fromEntries(
    SETS.map((set) => [
      set,
      Object.fromEntries(
        knobsOf(set).map((k) => {
          const v = saved[set]?.[k.key];
          return [k.key, typeof v === 'number' && Number.isFinite(v) ? v : DEFAULT_TUNE[set][k.key]];
        }),
      ),
    ]),
  );
}

export function saveTune(tune) {
  try {
    if (tune === DEFAULT_TUNE) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(tune));
  } catch {
    /* The change still applies; it just isn't remembered. */
  }
}
