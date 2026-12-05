import { useSyncExternalStore } from 'react';
import { pluginsInGroup } from './serviceCatalog.js';

// The order of the plugins under 服务: the sidebar, the phone's sheet and 服务总览's list all
// follow it. By default related plugins sit together, most-used kinds first; people rearrange it
// in 服务总览 (调整顺序 in the page header). Kept per browser, like the overview's layout.

// Each kind and its plugins in the default order. Unlisted plugins appear under 其他.
export const CATEGORIES = [
  ['proxy', '代理与分流', ['openclash', 'homeproxy']],
  ['dns', 'DNS 解析', ['adguardhome', 'mosdns', 'https-dns-proxy', 'ddns']],
  ['remote', '组网与远程', ['wireguard', 'tailscale', 'zerotier', 'frp', 'lucky', 'cloudflared', 'wakeonlan']],
  ['traffic', '流量与加速', ['turboacc', 'sqm', 'qosify', 'mwan3', 'upnp']],
  ['storage', '存储与共享', ['samba', 'ksmbd', 'hd-idle']],
  ['security', '安全防护', ['banip', 'suricata']],
  ['monitor', '监测与诊断', ['internet-detector', 'watchcat', 'iperf3', 'flent', 'tcpdump', 'netifyd', 'p0f', 'lldpd']],
];
const OTHER = '其他';
const categoryTitle = new Map(CATEGORIES.flatMap(([, title, ids]) => ids.map((id) => [id, title])));
// Untranslated; pass it through tr() to show it.
export const categoryOf = (id) => categoryTitle.get(id) || OTHER;
// The kind's key ('dns'…), or null for a plugin in none. The sidebar colours each kind's run.
const categoryKey = new Map(CATEGORIES.flatMap(([key, , ids]) => ids.map((id) => [id, key])));
export const kindOf = (id) => categoryKey.get(id) || null;

export const KEY = 'openwrt-panel.services.order';

// Every plugin page under 服务, in the default order.
export function defaultOrder() {
  const ids = pluginsInGroup('services').filter((p) => !p.href).map((p) => p.id);
  const known = new Set(ids);
  const listed = CATEGORIES.flatMap(([, , list]) => list).filter((id) => known.has(id));
  return [...listed, ...ids.filter((id) => !categoryTitle.has(id))];
}

// Anything read back is checked: unknown plugins dropped, and plugins added in a later version
// placed after the one the default puts before them.
export function normalize(saved, base = defaultOrder()) {
  const known = new Set(base);
  const order = [...new Set(Array.isArray(saved) ? saved : [])].filter((id) => known.has(id));
  for (const id of base) {
    if (order.includes(id)) continue;
    const before = base.slice(0, base.indexOf(id)).reverse().find((p) => order.includes(p));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  }
  return order;
}

export const same = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);
export const isDefault = (order) => same(normalize(order), defaultOrder());

export function load(storage = globalThis.localStorage) {
  try {
    return normalize(JSON.parse(storage.getItem(KEY)));
  } catch {
    return defaultOrder();
  }
}

export function save(order, storage = globalThis.localStorage) {
  try {
    if (isDefault(order)) storage.removeItem(KEY);
    else storage.setItem(KEY, JSON.stringify(normalize(order)));
  } catch {
    /* Not kept; still applies until the page is reloaded. */
  }
}

// Moves `id` to sit at `index` of the order.
export function moveTo(order, id, index) {
  const next = order.filter((x) => x !== id);
  next.splice(Math.max(0, Math.min(next.length, index)), 0, id);
  return next;
}

// Sorts anything with an `id` by the order; what the order doesn't name (服务总览 itself) keeps
// its place in front.
export function sortByOrder(items, order) {
  const rank = new Map(order.map((id, i) => [id, i]));
  const at = (item) => rank.get(item.id) ?? -1;
  return items.map((item, i) => [item, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(([item]) => item);
}

// The order in use. One copy for the whole panel, so the sidebar moves as soon as 服务总览 saves;
// another tab saving it moves this one too.
let current = null;
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());
export function getServiceOrder() {
  if (!current) current = load();
  return current;
}
export function setServiceOrder(order) {
  save(order);
  current = normalize(order);
  notify();
}
function subscribe(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}
if (typeof addEventListener === 'function')
  addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    current = load();
    notify();
  });
export const useServiceOrder = () => useSyncExternalStore(subscribe, getServiceOrder);
