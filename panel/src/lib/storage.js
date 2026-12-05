// Keep local state tab-scoped, including when the browser denies Web Storage.
const memory = new Map();
export function read(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
export function write(key, value) {
  if (value == null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* The in-memory copy lasts until this tab is reloaded. */
  }
}
export function clearDrafts() {
  const keys = new Set(memory.keys());
  try {
    Object.keys(sessionStorage).forEach((k) => keys.add(k));
  } catch {
    /* unavailable */
  }
  for (const key of keys) if (key.startsWith('openwrt-panel.draft.')) write(key, null);
}
