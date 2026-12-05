// The overview's tile types as data: the group each belongs to in the tile library, the widths it
// may take on the twelve-column grid, what it needs from the router (`requires`, a capability
// worked out in hardware.js) and what can be set on it. Icons, titles and drawing live with the
// page (pages/overview/registry.jsx); this file stays free of React so the layout rules can be
// tested on their own.

// The widths the grid allows (design guide 3.5).
export const SPANS = [4, 5, 6, 7, 8, 12];
export const GROUPS = ['network', 'hardware', 'services', 'system'];

// What 关键指标 can show, and what 快捷操作 can do.
export const STAT_ITEMS = ['cpu', 'memory', 'temp', 'rx', 'tx', 'clients', 'conns', 'latency', 'load', 'uptime'];
export const ACTION_ITEMS = ['wan', 'wifi', 'modem', 'dns', 'firewall', 'reboot'];
export const LEVELS = ['warning', 'error'];

const NAME = /^[\w.@:-]{1,64}$/;
// A list option: known values only (or any short name when `allowed` is null), no repeats.
const list = (allowed, max) => (value) => {
  if (!Array.isArray(value)) return undefined;
  const ok = value.filter((v) => typeof v === 'string' && (allowed ? allowed.includes(v) : NAME.test(v)));
  return [...new Set(ok)].slice(0, max);
};
const oneOf = (allowed) => (value) => (allowed.includes(value) ? value : undefined);
const name = (value) => (typeof value === 'string' && NAME.test(value) ? value : undefined);

// `span` is the width a new tile of the type starts at; `min` the narrowest it may be set to.
// `multi`: more than one may be on the overview (each set differently).
export const TYPES = {
  stats: { group: 'system', span: 12, min: 6, opts: { items: list(STAT_ITEMS, 7) } },
  wan: { group: 'network', span: 5 },
  traffic: { group: 'network', span: 7, multi: true, opts: { iface: name } },
  ports: { group: 'network', span: 12, requires: 'ports' },
  lan: { group: 'network', span: 4 },
  wireless: { group: 'network', span: 4, requires: 'wifi' },
  devices: { group: 'network', span: 8, min: 5 },
  connections: { group: 'network', span: 4, requires: 'conntrack' },
  latency: { group: 'network', span: 6, requires: 'latency', opts: { targets: list(null, 8) } },
  multiwan: { group: 'network', span: 7, requires: 'mwan3' },
  vpn: { group: 'network', span: 6, requires: 'vpn' },
  modem: { group: 'hardware', span: 5, requires: 'modem' },
  cpu: { group: 'hardware', span: 8 },
  thermal: { group: 'hardware', span: 4, requires: 'sensors' },
  storage: { group: 'hardware', span: 12, min: 5, requires: 'disks' },
  resources: { group: 'hardware', span: 4 },
  system: { group: 'system', span: 4 },
  services: { group: 'services', span: 6, requires: 'services', opts: { items: list(null, 8) } },
  docker: { group: 'services', span: 6, requires: 'docker' },
  changes: { group: 'system', span: 6, requires: 'history' },
  events: { group: 'system', span: 6, min: 5, opts: { level: oneOf(LEVELS) } },
  actions: { group: 'system', span: 4, opts: { items: list(ACTION_ITEMS, ACTION_ITEMS.length) } },
};
export const TYPE_IDS = Object.keys(TYPES);
export const known = (type) => Object.hasOwn(TYPES, type);

// The widths a tile of `type` may take, narrowest first.
export const spansOf = (type) => SPANS.filter((s) => s >= (TYPES[type]?.min ?? 4));

// Only the settings the type knows, each checked; nothing at all when nothing is set.
export function cleanOpts(type, opts) {
  const defs = TYPES[type]?.opts;
  if (!defs || !opts || typeof opts !== 'object' || Array.isArray(opts)) return undefined;
  const out = {};
  for (const [key, check] of Object.entries(defs)) {
    const value = check(opts[key]);
    if (value !== undefined) out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}
