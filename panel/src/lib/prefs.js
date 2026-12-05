// Small choices the panel keeps for this router, such as a notice someone has read.
// They live on the router (panel.prefs, /etc/openwrt-panel/prefs.json) so they follow the
// router across browsers. When the router has no panel.prefs yet, or this sign-in may not
// write it, they stay in this browser's localStorage instead, without an error.
import { call } from './ubus.js';

const LOCAL = 'openwrt-panel.prefs';

function readLocal() {
  try {
    const value = JSON.parse(localStorage.getItem(LOCAL));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function writeLocal(key, value) {
  const prefs = readLocal();
  if (value == null) delete prefs[key];
  else prefs[key] = value;
  try {
    if (Object.keys(prefs).length) localStorage.setItem(LOCAL, JSON.stringify(prefs));
    else localStorage.removeItem(LOCAL);
  } catch {
    /* Storage may be unavailable; the choice then lasts until the page reloads. */
  }
}

// The router's value wins; a value kept only in this browser fills in what the router lacks.
// A failed read gives the browser's copy alone, so a notice shows once too often, never too rarely.
export async function readPref(key) {
  const local = readLocal()[key];
  try {
    const r = await call('panel.prefs', 'get', {}, { checkSession: false });
    return r?.prefs?.[key] ?? local ?? null;
  } catch {
    return local ?? null;
  }
}

export async function writePref(key, value) {
  try {
    const r = await call('panel.prefs', 'set', { key, value }, { checkSession: false });
    if (r?.ok) {
      writeLocal(key, null);
      return 'router';
    }
  } catch {
    /* No panel.prefs on this router, or no write access: keep it here instead. */
  }
  writeLocal(key, value);
  return 'browser';
}
