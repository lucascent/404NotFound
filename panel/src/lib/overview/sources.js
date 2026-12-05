// The overview's readings, kept in one store for the whole panel.
//
// Tiles subscribe to sources (useSource) and the store reads only what is subscribed to, each
// source at its own pace, while the page is visible. Every reading that falls due within the same
// moment goes to the router in one batch, so a full overview costs a request every couple of
// seconds, not one per tile. Values outlive the page: going back to the overview (or zooming back
// out of a page) draws the last values at once while fresh ones are read.
//
// Before the first tiles are drawn, startOverview() reads what the tiles and their arrangement
// depend on in two batches: the router's basics plus which optional calls this sign-in may make
// (rpcd answers a call to an object the session may not use with -32002, which ubus.js takes for
// an expired session and signs the user out, so nothing optional is called before it is known to
// be allowed), then the optional readings themselves and the saved layout. The answers settle
// what the router can show (hardware.js) and fill the store, so most tiles start with content.

import { useMemo, useRef, useSyncExternalStore } from 'react';
import { callMany, currentSession, unwrap } from '../ubus.js';
import { initWithStatus, observedInit } from '../serviceGuard.js';
import { dockerHelper } from '../docker.js';
import { cpuTimes, cpuUsage, defaultRoute, logKind, mwan3Lines, parseArp, parseLeases, rateOf } from './parse.js';
import { capabilities, outcome } from './hardware.js';
import { DEFAULT_LAYOUT, isDefault, loadLocal, normalize, saveLocal } from './layout.js';
import { liveRate, onLiveRate } from '../liveRate.js';

const CONNTRACK = '/proc/sys/net/netfilter/nf_conntrack_count';
const CONNTRACK_MAX = '/proc/sys/net/netfilter/nf_conntrack_max';
const UNAVAILABLE = [3, 4, 6, -32000, -32002];
const now = () => Date.now();
const int = (text) => {
  const n = parseInt(String(text ?? '').trim(), 10);
  return Number.isFinite(n) ? n : null;
};
const fileText = (reply) => unwrap(reply).data ?? '';

// What each source asks the router and makes of the answer. `every`: ms between readings
// (Infinity: read once; `live`: as often as the live charts are set to, see liveRate.js); `keep`: how many past samples to keep (`sample` picks what a sample is);
// `optional`: the router may lack it, and then the tile says it is unavailable rather than failed.
// `reduce(replies, previous value, param)` may throw (the reply was an error).
const DEFS = {
  board: { every: Infinity, calls: () => [['system', 'board', {}]], reduce: ([r]) => unwrap(r) },
  info: {
    every: 5000,
    keep: 60,
    calls: () => [['system', 'info', {}]],
    reduce: ([r]) => unwrap(r),
    sample: (v) => {
      const m = v.memory || {};
      const free = m.available ?? m.free;
      return {
        memory: m.total > 0 && Number.isFinite(free) ? (m.total - free) / m.total : null,
        load: Number.isFinite(v.load?.[0]) ? v.load[0] / 65536 : null,
      };
    },
  },
  stat: {
    every: 5000,
    keep: 60,
    calls: () => [['file', 'read', { path: '/proc/stat' }]],
    reduce: ([r], prev) => {
      const times = cpuTimes(fileText(r));
      return { times, ...cpuUsage(prev?.times, times) };
    },
    sample: (v) => v.all,
  },
  netdump: { every: 5000, calls: () => [['network.interface', 'dump', {}]], reduce: ([r]) => unwrap(r).interface || [] },
  // Every device's status, with each one's receive and send rate since the last reading.
  netdev: {
    every: 5000,
    calls: () => [['network.device', 'status', {}]],
    reduce: ([r], prev) => {
      const devices = unwrap(r);
      const t = now();
      const rates = {};
      for (const [name, d] of Object.entries(devices)) {
        const s = d?.statistics;
        const p = prev?.devices?.[name]?.statistics;
        if (!s || !p) continue;
        rates[name] = {
          rx: rateOf({ t: prev.t, v: p.rx_bytes }, { t, v: s.rx_bytes }, 15000),
          tx: rateOf({ t: prev.t, v: p.tx_bytes }, { t, v: s.tx_bytes }, 15000),
        };
      }
      return { devices, rates, t };
    },
  },
  // One device's rates, for the live chart (`param`: the device), at the live charts' pace.
  traffic: {
    every: 2000,
    live: true,
    keep: 92,
    calls: (dev) => [['network.device', 'status', { name: dev }]],
    reduce: ([r], prev) => {
      const s = unwrap(r).statistics || {};
      const t = performance.now();
      const counters = { rx: s.rx_bytes, tx: s.tx_bytes, t };
      const old = prev?.counters;
      // Older than three readings' worth (the page was put away): no rate, rather than an average.
      const gap = 3 * Math.max(2000, liveRate());
      return {
        counters,
        rx: old ? rateOf({ t: old.t, v: old.rx }, { t, v: counters.rx }, gap) : null,
        tx: old ? rateOf({ t: old.t, v: old.tx }, { t, v: counters.tx }, gap) : null,
        t,
      };
    },
    sample: (v) => (v.rx == null || v.tx == null ? undefined : { rx: v.rx, tx: v.tx, t: v.t }),
  },
  // Who is on the network: DHCP leases and neighbours, and each radio with its stations.
  clients: {
    every: 10000,
    calls: (_, boot) => [
      ['file', 'read', { path: '/tmp/dhcp.leases' }],
      ['file', 'read', { path: '/proc/net/arp' }],
      ...(boot?.radios || []).flatMap((device) => [
        ['iwinfo', 'info', { device }],
        ['iwinfo', 'assoclist', { device }],
      ]),
    ],
    reduce: ([leases, arp, ...radios], _prev, _param, boot) => {
      const devices = new Map();
      const text = (r) => (r instanceof Error ? '' : r?.data || '');
      if (leases instanceof Error && arp instanceof Error) throw leases;
      for (const l of parseLeases(text(leases))) devices.set(l.mac, { mac: l.mac, ip: l.ip, name: l.name, via: 'lan' });
      for (const a of parseArp(text(arp)))
        if (!devices.has(a.mac) && !boot?.wanDevs?.includes(a.dev)) devices.set(a.mac, { mac: a.mac, ip: a.ip, name: '', via: 'lan' });
      const list = [];
      for (let i = 0; i < radios.length; i += 2) {
        const info = radios[i];
        if (info instanceof Error) continue;
        const peers = radios[i + 1] instanceof Error ? [] : radios[i + 1]?.results || [];
        const band = info.frequency >= 5925 ? '6' : info.frequency >= 4900 ? '5' : '2.4';
        for (const p of peers) {
          const mac = String(p.mac).toUpperCase();
          devices.set(mac, { name: '', ip: '', ...devices.get(mac), mac, via: band, signal: p.signal });
        }
        list.push({
          id: info.phy || i / 2,
          band,
          ssid: info.ssid,
          channel: info.channel,
          width: String(info.htmode || '').replace(/[^\d]/g, ''),
          clients: peers.length,
          up: info.ssid != null,
        });
      }
      const sorted = [...devices.values()].sort((a, b) => (a.ip || '~').localeCompare(b.ip || '~', 'en', { numeric: true }));
      return { devices: sorted, radios: list };
    },
  },
  dhcp: { every: 60000, calls: () => [['uci', 'get', { config: 'dhcp' }]], reduce: ([r]) => unwrap(r).values || {} },
  df: {
    every: 30000,
    calls: () => [['file', 'exec', { command: '/bin/df', params: ['-kP', '/', '/tmp'] }]],
    reduce: ([r]) => {
      const out = {};
      for (const line of String(unwrap(r).stdout || '').trim().split('\n').slice(1)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length >= 6) out[cols.at(-1)] = { total: Number(cols[1]) * 1024, used: Number(cols[2]) * 1024 };
      }
      return out;
    },
  },
  cpufreq: { every: 5000, optional: true, calls: () => [['panel.overview', 'cpu', {}]], reduce: ([r]) => unwrap(r) },
  sensors: {
    every: 5000,
    keep: 60,
    optional: true,
    calls: () => [['panel.overview', 'sensors', {}]],
    reduce: ([r]) => {
      const v = unwrap(r);
      return { temps: Array.isArray(v.temps) ? v.temps : [], fans: Array.isArray(v.fans) ? v.fans : [] };
    },
    sample: (v) => {
      const values = v.temps.map((t) => t.value).filter(Number.isFinite);
      return values.length ? Math.max(...values) : null;
    },
  },
  conntrack: {
    every: 5000,
    keep: 60,
    optional: true,
    calls: () => [['file', 'read', { path: CONNTRACK }], ['file', 'read', { path: CONNTRACK_MAX }]],
    reduce: ([count, max]) => ({ count: int(fileText(count)), max: max instanceof Error ? null : int(max.data) }),
    sample: (v) => v.count ?? undefined,
  },
  mwan3: {
    every: 10000,
    optional: true,
    calls: () => [['mwan3', 'status', { section: 'interfaces' }]],
    reduce: ([r]) => mwan3Lines(unwrap(r)),
    // Each line's latency, for its trend (ten minutes of readings).
    keep: 60,
    sample: (lines) => Object.fromEntries(lines.map((l) => [l.name, l.latency])),
  },
  modem: {
    every: 10000,
    optional: true,
    calls: () => [['panel.overview', 'modem', {}]],
    reduce: ([r]) => (Array.isArray(unwrap(r).modems) ? unwrap(r).modems : []),
  },
  // The chosen services' state (`param`: init script names joined by "|").
  services: {
    every: 15000,
    calls: (names, boot) => {
      const ids = String(names || '').split('|').filter(Boolean);
      return [...ids.map(name => ['rc','list',{name}]), ...(boot?.access?.serviceStatus
        ? ids.filter(name => observedInit.has(name)).map(service => ['panel.services','status',{service}]) : [])];
    },
    reduce: (replies, _prev, names) => {
      const ids = String(names || '').split('|').filter(Boolean), observed = ids.filter(name => observedInit.has(name));
      return ids.map((name, i) => {
        const r = replies[i];
        const pos = observed.indexOf(name);
        const s = initWithStatus(r instanceof Error ? null : r?.[name],pos >= 0 ? replies[ids.length+pos] : null);
        return { name, installed: Boolean(s), running: !!Number(s?.running), enabled: !!Number(s?.enabled),
          ...(s?.kind && {kind:s.kind}), ...(s?.starting && {starting:true}) };
      });
    },
  },
  vpn: { every: 15000, optional: true, calls: () => [['panel.overview', 'vpn', {}]], reduce: ([r]) => unwrap(r) },
  docker: {
    every: 30000,
    calls: () => [
      ['file', 'exec', { command: dockerHelper, params: ['info'] }],
      ['file', 'exec', { command: dockerHelper, params: ['containers'] }],
    ],
    reduce: ([info, list]) => {
      const i = unwrap(info);
      if (i.code !== 0) return { running: false, detail: String(i.stderr || i.stdout || '').trim() };
      const parse = (text) => {
        try {
          return JSON.parse(text);
        } catch {
          return null;
        }
      };
      const rows = list instanceof Error || list.code !== 0 ? [] : String(list.stdout || '').trim().split('\n').filter(Boolean).map(parse).filter(Boolean);
      return { running: true, info: parse(i.stdout) || {}, containers: rows };
    },
  },
  events: {
    every: 30000,
    calls: () => [['log', 'read', { lines: 300, stream: false, oneshot: true }]],
    reduce: ([r]) => {
      const log = unwrap(r).log;
      if (!Array.isArray(log)) throw Object.assign(new Error('log'), { code: 3 });
      return log
        .map((l) => ({ time: l.time, text: String(l.msg ?? ''), kind: logKind(l.priority) }))
        .filter((l) => l.kind !== 'info')
        .reverse();
    },
  },
  disks: {
    every: 60000,
    optional: true,
    calls: () => [['panel.overview', 'disks', {}]],
    reduce: ([r]) => (Array.isArray(unwrap(r).disks) ? unwrap(r).disks : []),
  },
  // Round-trip time and loss to the chosen targets over the last two hours, from 历史统计
  // (`param`: targets joined by "|").
  latency: {
    every: 60000,
    optional: true,
    calls: (targets) =>
      String(targets || '').split('|').filter(Boolean).flatMap((source) => [
        ['panel.statistics', 'series', { metric: 'latency', period: '2h', source }],
        ['panel.statistics', 'series', { metric: 'loss', period: '2h', source }],
      ]),
    reduce: (replies, _prev, targets) => {
      const list = String(targets || '').split('|').filter(Boolean);
      if (list.length && replies.every((r) => r instanceof Error)) throw replies[0];
      const values = (r) => {
        if (r instanceof Error || r?.error || !Array.isArray(r?.rows)) return [];
        const i = (r.columns || []).indexOf('value');
        return r.rows.map((row) => row[(i < 0 ? 0 : i) + 1]);
      };
      return list.map((target, i) => ({ target, latency: values(replies[i * 2]), loss: values(replies[i * 2 + 1]) }));
    },
  },
  changes: {
    every: 60000,
    optional: true,
    calls: () => [['panel.history', 'list', { offset: 0, limit: 5 }]],
    reduce: ([r]) => {
      const v = unwrap(r);
      if (v.error || !Array.isArray(v.entries)) throw Object.assign(new Error(String(v.error || 'list')), { code: 9 });
      return v.entries;
    },
  },
};

// ── The store ────────────────────────────────────────────────────────────────────────────────

const EMPTY = Object.freeze({ status: 'loading', value: undefined, error: null, at: 0, history: Object.freeze([]) });
const entries = new Map(); // id → { status: loading | ready | error | unavailable, value, error, at, history }
const meta = new Map(); // id → { name, param, demand, due, inflight, prev }
const listeners = new Map(); // id → Set of callbacks
let timer = null;
let sid = null;
let boot = null; // what startOverview() found: { sid, at, access, caps, radios }
let booting = null;
let state = null; // { caps, layout: { saved, defaults, remote, writable } } for the page
const stateListeners = new Set();

const idOf = (name, param) => (param == null || param === '' ? name : `${name}:${param}`);
const hidden = () => typeof document !== 'undefined' && document.hidden;
const emit = (id) => listeners.get(id)?.forEach((f) => f());
const emitState = () => stateListeners.forEach((f) => f());
const everyOf = (def) => (def.live ? liveRate() : def.every);

// A new sign-in starts from nothing: another router, or another user's view of it.
function current() {
  const s = currentSession()?.sid ?? null;
  if (s !== sid) {
    resetOverview();
    sid = s;
  }
  return sid;
}

export function resetOverview() {
  clearTimeout(timer);
  timer = null;
  entries.clear();
  meta.clear();
  boot = null;
  booting = null;
  state = null;
  sid = null;
  listeners.forEach((set) => set.forEach((f) => f()));
  emitState();
}

function metaOf(id, name, param) {
  let m = meta.get(id);
  if (!m) {
    m = { name, param, demand: 0, due: 0, inflight: false, prev: undefined };
    meta.set(id, m);
  }
  return m;
}

// Takes a reading's replies into the store.
function settle(id, replies) {
  const m = meta.get(id);
  if (!m) return;
  const def = DEFS[m.name];
  const old = entries.get(id) || EMPTY;
  const at = now();
  m.inflight = false;
  let next;
  try {
    const value = def.reduce(replies, m.prev, m.param, boot);
    m.prev = value;
    let history = old.history;
    if (def.keep) {
      const sample = def.sample ? def.sample(value) : value;
      if (sample !== undefined) history = [...history, sample].slice(-def.keep);
    }
    next = { status: 'ready', value, error: null, at, history };
    m.due = at + everyOf(def);
  } catch (error) {
    if (def.optional && UNAVAILABLE.includes(error?.code)) next = { ...old, status: 'unavailable', error };
    else next = { ...old, status: old.value === undefined ? 'error' : 'ready', error };
    m.due = at + Math.min(everyOf(def), 10000);
  }
  entries.set(id, next);
  emit(id);
}

function wanted(id, m) {
  if (m.demand <= 0 || m.inflight) return false;
  const e = entries.get(id);
  if (e?.status === 'unavailable') return false;
  return !(DEFS[m.name].every === Infinity && e?.status === 'ready');
}

function plan(soon) {
  clearTimeout(timer);
  timer = null;
  if (hidden() || !sid) return;
  let next = Infinity;
  for (const [id, m] of meta) if (wanted(id, m)) next = Math.min(next, m.due);
  if (next === Infinity) return;
  timer = setTimeout(tick, Math.max(soon ? 16 : 0, next - now()));
}

// Reads every source that is due (or nearly so) in one batch.
async function tick() {
  timer = null;
  if (hidden() || !sid) return;
  const t = now();
  // Optional readings go in a batch of their own that can't end the session: an object the
  // sign-in may not use answers -32002, which would otherwise sign the user out.
  const batches = [
    { calls: [], parts: [] },
    { calls: [], parts: [], options: { checkSession: false } },
  ];
  for (const [id, m] of meta) {
    if (!wanted(id, m) || m.due > t + 300) continue;
    let list = [];
    try {
      list = DEFS[m.name].calls(m.param, boot);
    } catch {
      /* Nothing to ask: settles as an empty reading below. */
    }
    m.inflight = true;
    const b = batches[DEFS[m.name].optional ? 1 : 0];
    b.parts.push([id, b.calls.length, list.length]);
    b.calls.push(...list);
  }
  if (!batches.some((b) => b.parts.length)) return plan();
  const session = sid;
  await Promise.all(
    batches.map(async (b) => {
      if (!b.parts.length) return;
      let replies;
      try {
        replies = b.calls.length ? await callMany(b.calls, b.options) : [];
      } catch (error) {
        replies = b.calls.map(() => error);
      }
      if (session !== sid) return;
      for (const [id, start, n] of b.parts) settle(id, replies.slice(start, start + n));
    }),
  );
  if (session === sid) plan();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => (hidden() ? clearTimeout(timer) : plan(true)));
  addEventListener('panel-session-expired', resetOverview);
}

// The live charts were set to another pace: the next reading falls due at the new one.
onLiveRate(() => {
  for (const [id, m] of meta) {
    if (!DEFS[m.name].live || m.inflight) continue;
    const at = entries.get(id)?.at;
    if (at) m.due = at + liveRate();
  }
  plan(true);
});

function attach(id, name, param, fn) {
  current();
  const m = metaOf(id, name, param);
  m.demand += 1;
  let set = listeners.get(id);
  if (!set) listeners.set(id, (set = new Set()));
  set.add(fn);
  // Mounting tiles subscribe one after another in the same commit; the short wait in plan()
  // lets their first readings share a batch.
  plan(true);
  return () => {
    set.delete(fn);
    m.demand -= 1;
  };
}

// One source's latest: `{ status, value, error, at, history, refresh }`.
export function useSource(name, param) {
  const id = idOf(name, param);
  const subscribe = useMemo(() => (fn) => attach(id, name, param, fn), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const entry = useSyncExternalStore(subscribe, () => entries.get(id) || EMPTY);
  return useMemo(() => ({ ...entry, refresh: () => refreshSource(name, param) }), [entry, id]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Several sources at once (a tile whose sources depend on its settings): `{ [id]: entry }`.
export function useSources(list) {
  const ids = list.map(([n, p]) => idOf(n, p));
  const key = ids.join(' ');
  const subscribe = useMemo(
    () => (fn) => {
      const offs = list.map(([n, p], i) => attach(ids[i], n, p, fn));
      return () => offs.forEach((off) => off());
    },
    [key], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const cache = useRef(null);
  const get = () => {
    const es = ids.map((id) => entries.get(id) || EMPTY);
    const c = cache.current;
    if (c && c.key === key && c.es.every((e, i) => e === es[i])) return c.out;
    const out = Object.fromEntries(ids.map((id, i) => [id, { ...es[i], refresh: () => refreshSource(...list[i]) }]));
    cache.current = { key, es, out };
    return out;
  };
  return useSyncExternalStore(subscribe, get);
}
export { idOf as sourceId };

export function refreshSource(name, param) {
  const m = meta.get(idOf(name, param));
  if (!m) return;
  m.due = 0;
  plan(true);
}

// Puts a reading taken elsewhere (the first batches) into the store, as if the source had read it.
function prime(name, param, replies) {
  const id = idOf(name, param);
  const m = metaOf(id, name, param);
  settle(id, replies);
  return m;
}

// ── First readings and the layout ────────────────────────────────────────────────────────────

const ACCESS = [
  ['probe', 'ubus', 'panel.overview', 'probe'],
  ['layoutGet', 'ubus', 'panel.overview', 'layout_get'],
  ['layoutSet', 'ubus', 'panel.overview', 'layout_set'],
  ['mwan3', 'ubus', 'mwan3', 'status'],
  ['wifiUp', 'ubus', 'network.wireless', 'up'],
  ['wifiDown', 'ubus', 'network.wireless', 'down'],
  ['statistics', 'ubus', 'panel.statistics', 'status'],
  ['history', 'ubus', 'panel.history', 'list'],
  ['serviceStatus', 'ubus', 'panel.services', 'status'],
  ['conntrack', 'file', CONNTRACK, 'read'],
  ['scripts', 'file', '/etc/init.d', 'list'],
];

const BASE = [
  ['board', ['system', 'board', {}]],
  ['info', ['system', 'info', {}]],
  ['stat', ['file', 'read', { path: '/proc/stat' }]],
  ['netdump', ['network.interface', 'dump', {}]],
  ['netdev', ['network.device', 'status', {}]],
  ['boardJson', ['file', 'read', { path: '/etc/board.json' }]],
  ['radios', ['iwinfo', 'devices', {}]],
  ['leases', ['file', 'read', { path: '/tmp/dhcp.leases' }]],
  ['arp', ['file', 'read', { path: '/proc/net/arp' }]],
  ['dhcp', ['uci', 'get', { config: 'dhcp' }]],
  ['df', DEFS.df.calls()[0]],
];

const pick = (names, replies) => Object.fromEntries(names.map((n, i) => [n, replies[i]]));

// The saved layout to start from: the router's when it has one; this browser's copy when the
// router has none and the copy was never the router's (saved here before the router could keep
// it, or from version 1); the default otherwise.
function applyLayout(caps, remote, remoteLayout) {
  const defaults = DEFAULT_LAYOUT;
  let source = loadLocal();
  if (remote === 'ok') {
    if (remoteLayout) {
      source = remoteLayout;
      saveLocal({ ...normalize(remoteLayout, defaults), stored: 'router' });
    } else if (source?.stored === 'router') {
      // The router's copy is gone (reset to the default elsewhere): so is this one.
      source = null;
      saveLocal(null);
    }
  }
  return { saved: normalize(source, defaults), defaults, remote, writable: caps.writable };
}

async function readAll(features) {
  const session = current();
  const first = await callMany([
    ...BASE.map(([, c]) => c),
    ...ACCESS.map(([, scope, object, fn]) => ['session', 'access', { scope, object, function: fn }]),
  ]);
  if (session !== sid) throw Object.assign(new Error('session'), { code: -1 });
  const base = pick(BASE.map(([n]) => n), first);
  const access = {};
  ACCESS.forEach(([name], i) => {
    const r = first[BASE.length + i];
    access[name] = r instanceof Error ? undefined : r?.access === true;
  });
  const json = (r) => {
    try {
      return r instanceof Error ? undefined : JSON.parse(r.data || '{}');
    } catch {
      return {};
    }
  };
  const interfaces = base.netdump instanceof Error ? null : base.netdump.interface || [];
  const radios = base.radios instanceof Error ? [] : base.radios.devices || [];
  // Neighbours on these are the provider's side, not devices on the network.
  const wanDevs = (interfaces || [])
    .filter((i) => /^(wan|wwan)/.test(i.interface) || i.route?.some((r) => r.target === '0.0.0.0' && r.mask === 0))
    .flatMap((i) => [i.l3_device, i.device])
    .filter(Boolean);

  // Second batch: what may be asked now that it is known to be allowed.
  const second = [];
  const add = (name, call) => second.push([name, call]);
  // The init scripts: a directory listing where the ACL allows it (cheap), else rc's own list
  // (which runs every script once to see if it is running).
  add('scripts', access.scripts ? ['file', 'list', { path: '/etc/init.d' }] : ['rc', 'list', {}]);
  if (access.probe) add('probe', ['panel.overview', 'probe', {}]);
  if (access.layoutGet) add('layout', ['panel.overview', 'layout_get', {}]);
  if (access.mwan3) add('mwan3', DEFS.mwan3.calls()[0]);
  if (access.statistics) add('statistics', ['panel.statistics', 'status', {}]);
  if (access.history) add('history', DEFS.changes.calls()[0]);
  if (access.conntrack) DEFS.conntrack.calls().forEach((c, i) => add(i ? 'conntrackMax' : 'conntrack', c));
  for (const device of radios) {
    add('radio', ['iwinfo', 'info', { device }]);
    add('assoc', ['iwinfo', 'assoclist', { device }]);
  }
  const replies = await callMany(second.map(([, c]) => c), { checkSession: false });
  if (session !== sid) throw Object.assign(new Error('session'), { code: -1 });
  const more = {};
  const radioReplies = [];
  second.forEach(([name], i) => {
    if (name === 'radio' || name === 'assoc') radioReplies.push(replies[i]);
    else more[name] = replies[i];
  });
  const listed = more.scripts;
  const scripts =
    listed instanceof Error || !listed
      ? null
      : new Set(Array.isArray(listed.entries) ? listed.entries.map((e) => e.name) : Object.keys(listed));
  const stat = base.stat instanceof Error ? null : cpuTimes(base.stat.data);
  const caps = capabilities({
    board: base.board,
    interfaces,
    devices: base.netdev instanceof Error ? null : base.netdev,
    boardJson: json(base.boardJson),
    radios: base.radios,
    rc: scripts ? Object.fromEntries([...scripts].map((n) => [n, {}])) : new Error('scripts'),
    features,
    access,
    probe: more.probe,
    mwan3: more.mwan3,
    statistics: more.statistics,
    history: more.history,
    conntrack: more.conntrack,
    cores: stat?.cores.length || 0,
  });
  caps.radios = radios;
  caps.probe = more.probe instanceof Error ? null : more.probe || null;

  // What the first batches read goes into the store.
  prime('board', null, [base.board]);
  prime('info', null, [base.info]);
  prime('stat', null, [base.stat]);
  prime('netdump', null, [base.netdump]);
  prime('netdev', null, [base.netdev]);
  prime('dhcp', null, [base.dhcp]);
  prime('df', null, [base.df]);
  prime('clients', null, [base.leases, base.arp, ...radioReplies]);
  if (more.mwan3) prime('mwan3', null, [more.mwan3]);
  if (more.history) prime('changes', null, [more.history]);
  if (more.conntrack) prime('conntrack', null, [more.conntrack, more.conntrackMax]);
  // The WAN device's counters, so the live chart's first reading is already a rate.
  const wan = interfaces && defaultRoute(interfaces);
  const dev = wan?.l3_device || wan?.device;
  const counters = dev && !(base.netdev instanceof Error) ? base.netdev[dev]?.statistics : null;
  if (counters) {
    const m = metaOf(idOf('traffic', dev), 'traffic', dev);
    m.prev = { counters: { rx: counters.rx_bytes, tx: counters.tx_bytes, t: performance.now() } };
  }

  const layout = more.layout;
  const remote = !access.layoutGet ? 'off' : outcome(layout) === 'ok' ? 'ok' : outcome(layout) === 'failed' ? 'failed' : 'off';
  return { caps, access, radios, wanDevs, remote, remoteLayout: remote === 'ok' ? layout.layout ?? null : null };
}

// Reads what the overview needs before its tiles are drawn, once per sign-in; later calls
// return at once and refresh in the background when the last reading is a minute old.
export function startOverview(features) {
  current();
  if (boot && state) {
    if (now() - boot.at > 60000 && !booting) refreshOverview(features);
    return Promise.resolve(state);
  }
  if (!booting) {
    booting = readAll(features).then(
      (r) => {
        booting = null;
        boot = { sid, at: now(), access: r.access, caps: r.caps, radios: r.radios, wanDevs: r.wanDevs };
        state = { caps: r.caps, layout: applyLayout(r.caps, r.remote, r.remoteLayout) };
        emitState();
        plan(true);
        return state;
      },
      (error) => {
        booting = null;
        throw error;
      },
    );
  }
  return booting;
}

function refreshOverview(features) {
  booting = readAll(features).then(
    (r) => {
      booting = null;
      if (!state) return;
      boot = { sid, at: now(), access: r.access, caps: r.caps, radios: r.radios, wanDevs: r.wanDevs };
      state = { caps: r.caps, layout: applyLayout(r.caps, r.remote, r.remoteLayout) };
      emitState();
    },
    () => {
      booting = null;
    },
  );
}

const subscribeState = (fn) => {
  stateListeners.add(fn);
  return () => stateListeners.delete(fn);
};
// `{ caps, layout: { saved, defaults, remote, writable } }`, or null before startOverview().
export const useOverviewState = () => useSyncExternalStore(subscribeState, () => state);

// Keeps a layout: on the router when this sign-in may write it there, else in this browser.
// The default is not kept at all (the overview then follows the router's default).
export async function saveLayout(layout) {
  if (!state) return;
  const { defaults, writable } = state.layout;
  const plain = isDefault(layout, defaults) ? null : { v: 2, tiles: layout.tiles, seen: layout.seen };
  if (writable) {
    const [r] = await callMany([['panel.overview', 'layout_set', { layout: plain }]], { checkSession: false });
    const v = unwrap(r);
    if (v?.error) throw Object.assign(new Error('layout ' + v.error), { code: v.error === 'too-large' ? 2 : 9, reason: v.error });
  }
  saveLocal(plain && { ...plain, stored: writable ? 'router' : 'browser' });
  state = { ...state, layout: { ...state.layout, saved: normalize(plain, defaults), remote: writable ? 'ok' : state.layout.remote } };
  emitState();
}

// Reads the router's copy again (before editing, when the first reading of it failed).
export async function rereadLayout() {
  if (!state || !boot?.access?.layoutGet) return state?.layout;
  const [r] = await callMany([['panel.overview', 'layout_get', {}]], { checkSession: false });
  const kind = outcome(r);
  if (kind === 'failed') return state.layout;
  const remote = kind === 'ok' ? 'ok' : 'off';
  state = { ...state, layout: applyLayout(state.caps, remote, kind === 'ok' ? r.layout ?? null : null) };
  emitState();
  return state.layout;
}
