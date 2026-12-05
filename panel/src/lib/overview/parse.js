// Readings from the router turned into plain values for the overview's tiles. These return kinds
// and numbers, never words: the tiles choose what to call each kind.

// ── Ports ────────────────────────────────────────────────────────────────────────────────────

// netifd reports `speed` as "1000F", "100H" or "2500F" ("-1" or nothing without a link) and has
// no separate duplex field. Older simulator data used a number with `duplex`; both are read.
export function speedOf(speed, duplex) {
  if (typeof speed === 'number') {
    if (!(speed > 0)) return null;
    return { mbps: speed, duplex: duplex === 'half' || duplex === 'full' ? duplex : undefined };
  }
  const m = /^(\d+)([FH])?$/.exec(String(speed ?? '').trim());
  if (!m || !(+m[1] > 0)) return null;
  return { mbps: +m[1], duplex: m[2] === 'H' ? 'half' : m[2] === 'F' ? 'full' : undefined };
}

// The fastest mode a port supports, from netifd's `link-supported` ("2500baseT-F", "10000baseSR-F").
export function maxSpeed(modes) {
  let max = 0;
  for (const mode of Array.isArray(modes) ? modes : []) {
    const n = parseInt(mode, 10);
    if (n > max) max = n;
  }
  return max || null;
}

// A twisted-pair (RJ45) socket, or a cage for a module: optical and direct-attach modes
// ("…baseSR", "…baseX", "…baseCR") have no "baseT". Unknown without any modes.
export function medium(modes) {
  const list = (Array.isArray(modes) ? modes : []).filter((m) => /^\d+base/i.test(m));
  if (!list.length) return null;
  return list.some((m) => /^\d+baseT(?:\d|-|$)/i.test(m)) ? 'rj45' : 'sfp';
}

// "100M", "1G", "2.5G", "10G".
export function speedLabel(mbps) {
  if (!(mbps > 0)) return '';
  return mbps >= 1000 ? `${+(mbps / 1000).toFixed(1)}G` : `${mbps}M`;
}

// Bytes per second between two readings of a counter. Nothing across a counter reset, a reading
// out of order, or a gap longer than `maxGap` ms (the page was hidden; the average would lie).
export function rateOf(prev, now, maxGap = Infinity) {
  if (!prev || !now || !Number.isFinite(prev.v) || !Number.isFinite(now.v)) return null;
  const ms = now.t - prev.t;
  if (!(ms > 0) || ms > maxGap || now.v < prev.v) return null;
  return ((now.v - prev.v) * 1000) / ms;
}

// ── Processor ────────────────────────────────────────────────────────────────────────────────

// /proc/stat: the `cpu` line for the whole processor and one `cpuN` line per core.
export function cpuTimes(text) {
  const out = { all: null, cores: [] };
  for (const line of String(text || '').split('\n')) {
    const m = /^cpu(\d*)\s+(.+)$/.exec(line.trim());
    if (!m) continue;
    const v = m[2].trim().split(/\s+/).slice(0, 8).map(Number);
    const total = v.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
    const times = { total, idle: (v[3] || 0) + (v[4] || 0) };
    if (m[1] === '') out.all = times;
    else out.cores[+m[1]] = times;
  }
  out.cores = Array.from(out.cores, (c) => c || null);
  return out;
}

// The share of time busy between two readings (0–1), or null when there is nothing to compare.
export function busy(prev, now) {
  if (!prev || !now || !(now.total > prev.total)) return null;
  return Math.max(0, Math.min(1, 1 - (now.idle - prev.idle) / (now.total - prev.total)));
}

export function cpuUsage(prev, now) {
  return {
    all: busy(prev?.all, now?.all),
    cores: (now?.cores || []).map((c, i) => busy(prev?.cores?.[i], c)),
  };
}

// ── Temperatures ─────────────────────────────────────────────────────────────────────────────

// What a sensor measures, from hwmon's chip name and the channel's label. coretemp labels its
// channels "Package id 0" and "Core 0"; k10temp "Tctl", "Tdie", "Tccd1"; nvme "Composite"; Wi-Fi
// chips register as "mt7915_phy0", "ath11k_hwmon", "iwlwifi_1"; SoC thermal zones as
// "cpu_thermal", "soc-thermal".
export function sensorKind({ chip = '', label = '' } = {}) {
  const c = String(chip).toLowerCase();
  const l = String(label).toLowerCase();
  if (c === 'coretemp') return /^package/.test(l) ? 'package' : /^core/.test(l) ? 'core' : 'cpu';
  if (c === 'k10temp' || c === 'zenpower') return /^tccd/.test(l) ? 'core' : 'package';
  if (c.startsWith('nvme')) return 'nvme';
  if (c === 'drivetemp') return 'disk';
  if (/^(mt7|ath\d|ath1\dk|iwlwifi|rtw|brcmf|qca|mwlwifi)/.test(c) || /_phy\d/.test(c)) return 'wifi';
  if (/^sfp/.test(c)) return 'sfp';
  if (c === 'acpitz' || /^(nct|it8|f71|w83|asus|dell_smm)/.test(c)) return 'board';
  if (/^(pch|i915|amdgpu|radeon)/.test(c)) return 'chipset';
  if (/cpu|soc|cluster|core|thermal/.test(c)) return 'soc';
  return 'other';
}

const ORDER = ['package', 'core', 'cpu', 'soc', 'nvme', 'disk', 'wifi', 'sfp', 'chipset', 'board', 'other'];

// The readings to list, hottest kind first: the cores of one processor become one line (the
// hottest of them), the rest stay one line each, numbered when a kind repeats.
export function thermalLines(temps) {
  const valid = (Array.isArray(temps) ? temps : []).filter((t) => Number.isFinite(t?.value));
  const lines = [];
  const cores = new Map();
  for (const t of valid) {
    const kind = sensorKind(t);
    const line = { id: t.id ?? `${t.chip}:${t.label}`, kind, value: t.value, crit: Number.isFinite(t.crit) ? t.crit : null, chip: t.chip, label: t.label };
    if (kind === 'core') {
      const group = cores.get(t.chip);
      if (!group) cores.set(t.chip, { ...line, count: 1 });
      else {
        group.count += 1;
        if (t.value > group.value) Object.assign(group, { value: t.value, crit: line.crit ?? group.crit });
      }
    } else lines.push(line);
  }
  lines.push(...cores.values());
  lines.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const seen = {};
  for (const line of lines) seen[line.kind] = (seen[line.kind] || 0) + 1;
  const n = {};
  for (const line of lines) if (seen[line.kind] > 1) line.index = n[line.kind] = (n[line.kind] || 0) + 1;
  return lines;
}

// How close a reading is to its limit: `danger` within 10 °C of the critical temperature (or
// past 90 °C when the sensor gives none). `fill` is the bar's share, up to the limit.
export function heat(value, crit) {
  const limit = crit > 0 ? crit : 100;
  return {
    fill: Math.max(0, Math.min(1, value / limit)),
    danger: crit > 0 ? value >= crit - 10 : value >= 90,
  };
}

// ── Logs, multi-WAN, modems ──────────────────────────────────────────────────────────────────

// syslog priority (facility × 8 + severity): 0–3 errors, 4 warnings.
export function logKind(priority) {
  const severity = Number(priority) & 7;
  return severity <= 3 ? 'error' : severity === 4 ? 'warning' : 'info';
}

const MWAN_STATES = ['online', 'offline', 'connecting', 'disconnecting', 'disabled'];
// mwan3's `status {section: 'interfaces'}`: each line's state, how long it has been in it (the
// `online`/`offline` seconds) and its tracking probes averaged.
export function mwan3Lines(status) {
  return Object.entries(status?.interfaces || {}).map(([name, s]) => {
    const probes = (Array.isArray(s?.track_ip) ? s.track_ip : []).filter((t) => t && t.status !== 'skipped');
    const answered = probes.filter((t) => t.status === 'up' && Number.isFinite(t.latency));
    const state = MWAN_STATES.includes(s?.status) ? s.status : 'unknown';
    return {
      name,
      state,
      enabled: s?.enabled !== false,
      tracking: s?.tracking,
      since: state === 'online' ? s.online : state === 'offline' ? s.offline : undefined,
      latency: answered.length ? Math.round(answered.reduce((a, t) => a + t.latency, 0) / answered.length) : null,
      loss: probes.length ? Math.round(probes.reduce((a, t) => a + (Number(t.packetloss) || 0), 0) / probes.length) : null,
    };
  });
}

// Signal bars (0–4) from the best reading a modem gives: RSRP on LTE and 5G, else ModemManager's
// quality percentage, else RSSI.
export function signalLevel({ rsrp, quality, rssi } = {}) {
  if (Number.isFinite(rsrp)) return rsrp >= -85 ? 4 : rsrp >= -95 ? 3 : rsrp >= -105 ? 2 : rsrp >= -115 ? 1 : 0;
  if (Number.isFinite(quality)) return quality >= 75 ? 4 : quality >= 50 ? 3 : quality >= 25 ? 2 : quality > 0 ? 1 : 0;
  if (Number.isFinite(rssi)) return rssi >= -65 ? 4 : rssi >= -75 ? 3 : rssi >= -85 ? 2 : rssi >= -95 ? 1 : 0;
  return null;
}

// The newest generation among ModemManager's access technologies ("lte", "5gnr", "umts", …).
export function generation(tech) {
  const t = (Array.isArray(tech) ? tech : [tech]).map((s) => String(s ?? '').toLowerCase());
  if (t.some((x) => /5g|nr/.test(x))) return '5G';
  if (t.some((x) => /lte/.test(x))) return '4G';
  if (t.some((x) => /umts|hspa|hsdpa|hsupa|wcdma|evdo|td-?scdma/.test(x))) return '3G';
  if (t.some((x) => /gsm|gprs|edge|1xrtt/.test(x))) return '2G';
  return null;
}

// Interface protocols that ride on a cellular modem.
export const CELLULAR = ['modemmanager', 'qmi', 'mbim', 'ncm', '3g', 'wwan', 'quectel'];

// ── Board ────────────────────────────────────────────────────────────────────────────────────

// Text firmware vendors leave in DMI fields they never filled in. OpenWrt's x86 preinit filters
// some of it, but can still pass on the last placeholder ("Default string Default string").
const FILLERS = [
  'default string', 'to be filled by o.e.m.', 'to be filled by oem', 'system product name', 'system manufacturer',
  'system version', 'not applicable', 'not specified', 'type1productconfigid', 'o.e.m.', 'oem', 'none', 'unknown', 'n/a',
];
export function isFiller(text) {
  let rest = ` ${String(text ?? '').toLowerCase()} `;
  for (const f of FILLERS) rest = rest.split(f).join(' ');
  return !rest.replace(/[\s,._/-]+/g, '');
}

// The name to show for the router: its model, else what DMI says (x86), else the processor.
export function boardName(board, probe) {
  const model = String(board?.model ?? '').trim();
  if (model && !isFiller(model)) return { name: model, from: 'model' };
  const dmi = probe?.dmi || {};
  const pick = (...parts) => parts.filter((p) => p && !isFiller(p)).map((p) => String(p).trim()).join(' ');
  const product = pick(dmi.sys_vendor, dmi.product_name);
  if (dmi.product_name && !isFiller(dmi.product_name)) return { name: product, from: 'dmi' };
  const mainboard = pick(dmi.board_vendor, dmi.board_name);
  if (dmi.board_name && !isFiller(dmi.board_name)) return { name: mainboard, from: 'dmi' };
  const cpu = String(board?.system || probe?.cpu?.model || '').trim();
  if (cpu) return { name: cpu, from: 'cpu' };
  return { name: String(board?.board_name ?? ''), from: 'board' };
}

// ── LAN ──────────────────────────────────────────────────────────────────────────────────────

// dnsmasq's lease file: "expiry mac ip name client-id".
export function parseLeases(text) {
  const out = [];
  for (const line of String(text || '').trim().split('\n')) {
    const [, mac, ip, name] = line.trim().split(/\s+/);
    if (mac && ip) out.push({ mac: mac.toUpperCase(), ip, name: name && name !== '*' ? name : '' });
  }
  return out;
}

// /proc/net/arp, complete entries only (flags not 0x0).
export function parseArp(text) {
  const out = [];
  for (const line of String(text || '').trim().split('\n').slice(1)) {
    const [ip, , flags, mac, , dev] = line.trim().split(/\s+/);
    if (ip && mac && Number(flags) && mac !== '00:00:00:00:00:00') out.push({ ip, mac: mac.toUpperCase(), dev });
  }
  return out;
}

const toInt = (ip) => ip.split('.').reduce((v, p) => v * 256 + Number(p), 0);
const toIp = (n) => [24, 16, 8, 0].map((k) => (n >>> k) & 255).join('.');
// The DHCP pool, first and last address, from the LAN address and the pool's start and limit.
export function lanRange(address, mask, start, limit) {
  if (!address || !(mask >= 0 && mask <= 32) || !(+limit > 0)) return null;
  const size = 2 ** (32 - mask);
  const net = Math.floor(toInt(address) / size) * size;
  const first = net + Number(start || 100);
  return `${toIp(first)} – ${toIp(first + Number(limit) - 1)}`;
}

// Prefer the active IPv4 or IPv6 default route. Keep a known WAN visible when its route goes away.
export function defaultRoute(interfaces, fallback = 'wan') {
  const list = Array.isArray(interfaces) ? interfaces : [];
  return (
    list.find((i) => i.up && i.route?.some((r) => r.target === '0.0.0.0' && r.mask === 0)) ||
    list.find((i) => i.up && i.route?.some((r) => r.target === '::' && r.mask === 0)) ||
    list.find((i) => i.interface === fallback) ||
    list.find((i) => i.interface === 'wan') ||
    list.find((i) => ['wwan', 'wan6'].includes(i.interface)) ||
    null
  );
}
