// How often the live charts take a sample: the 实时信息 page and the overview's traffic chart.
// One choice for the whole panel, kept in this browser (it is about how this screen reads the
// router, not about the router). Storage can be missing or refuse; the choice still applies to
// this tab.

import { useSyncExternalStore } from 'react';

export const LIVE_RATES = [1000, 2000, 5000, 10000];
export const DEFAULT_LIVE_RATE = 2000;
const KEY = 'openwrt-panel.live-rate';
const listeners = new Set();

function read() {
  try {
    const n = Number(globalThis.localStorage?.getItem(KEY));
    if (LIVE_RATES.includes(n)) return n;
  } catch {
    /* not available: the default */
  }
  return DEFAULT_LIVE_RATE;
}

let rate = read();

export const liveRate = () => rate;

export function setLiveRate(next) {
  if (!LIVE_RATES.includes(next) || next === rate) return;
  rate = next;
  try {
    if (next === DEFAULT_LIVE_RATE) globalThis.localStorage?.removeItem(KEY);
    else globalThis.localStorage?.setItem(KEY, String(next));
  } catch {
    /* not kept, still applied */
  }
  listeners.forEach((f) => f());
}

export function onLiveRate(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Another tab of the panel changed it.
if (typeof addEventListener === 'function')
  addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    const next = read();
    if (next === rate) return;
    rate = next;
    listeners.forEach((f) => f());
  });

export const useLiveRate = () => useSyncExternalStore(onLiveRate, liveRate);
