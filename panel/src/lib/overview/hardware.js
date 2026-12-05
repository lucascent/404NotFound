// Device capabilities determine available readings, optional cards and their settings.
// An undefined capability means that its reading is still unknown.
import { TYPES } from './catalog.js';
import { CELLULAR, defaultRoute } from './parse.js';
import { initScripts, serviceCatalog } from '../serviceCatalog.js';

// The outcome of one reading: its value, or why there is none. `missing`: the router has no such
// object, method or file; `denied`: this sign-in may not read it (an older panel on the router,
// or a sign-in from before the router's panel was updated); `failed`: try again later.
export function outcome(result) {
  if (result === undefined) return 'skipped';
  if (!(result instanceof Error)) return 'ok';
  if ([3, 4, -32000].includes(result.code)) return 'missing';
  if ([6, -32002].includes(result.code)) return 'denied';
  return 'failed';
}

// Plugins with an init script that 常用服务 can start and stop: script name → catalog entry.
const DOCKER_SCRIPT = 'dockerd';
export const serviceEntries = (() => {
  const entries = new Map();
  for (const entry of serviceCatalog)
    for (const pkg of entry.packages || []) {
      const script = initScripts[pkg];
      if (script && script !== DOCKER_SCRIPT && !entries.has(script)) entries.set(script, entry);
    }
  return entries;
})();
// The order 常用服务 picks its first few in: traffic and DNS first, then remote access.
const SERVICE_ORDER = ['openclash', 'homeproxy', 'mosdns', 'adguardhome', 'https-dns-proxy', 'tailscale', 'zerotier',
  'frpc', 'frps', 'cloudflared', 'lucky', 'ddns', 'samba4', 'ksmbd', 'mwan3', 'sqm', 'qosify', 'miniupnpd', 'ttyd'];

// Physical Ethernet ports, in the order board.json gives them. board.json doesn't list the extra
// NICs of a generic x86 machine, so those come from the panel's probe; without it, other "ethN"
// devices are added only where board.json itself names ports "ethN" (on a DSA switch, "eth0" is
// the CPU's link to the switch, not a port).
export function physicalPorts({ boardJson, devices, probe }) {
  const names = [];
  for (const entry of Object.values(boardJson?.network || {}))
    for (const port of entry?.ports || (entry?.device ? [entry.device] : [])) if (!names.includes(port)) names.push(port);
  const cellularOrWireless = (n) => /^(wwan|usb|rmnet|mhi|wlan|phy|ra|rai|apcli)\d*/.test(n);
  if (Array.isArray(probe?.nics)) {
    for (const nic of probe.nics) if (nic?.name && !names.includes(nic.name) && !cellularOrWireless(nic.name)) names.push(nic.name);
  } else if (names.length && names.every((n) => /^eth\d+$/.test(n))) {
    const extra = Object.entries(devices || {})
      .filter(([n, d]) => /^eth\d+$/.test(n) && !names.includes(n) && (d?.devtype ?? 'ethernet') === 'ethernet')
      .map(([n]) => n)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    names.push(...extra);
  }
  return names.filter((n) => !cellularOrWireless(n));
}

// Everything the tiles need to know about the router. `boot` holds the first readings, each a
// value or an Error (see sources.js): board, info, stat, interfaces, devices, boardJson, radios,
// rc, features, access, probe, mwan3, statistics, history, conntrack.
export function capabilities(boot) {
  const caps = { why: {} };
  const set = (flag, ok, reason) => {
    caps[flag] = ok;
    if (ok === false) caps.why[flag] = reason;
  };
  const access = boot.access || {};
  const interfaces = Array.isArray(boot.interfaces) ? boot.interfaces : null;

  // panel.overview: present and readable by this sign-in.
  const probe = outcome(boot.probe);
  if (access.probe === false || probe === 'denied' || probe === 'missing') set('helper', false, 'unreadable');
  else if (probe === 'ok') set('helper', true);
  const helper = caps.helper;
  const info = probe === 'ok' ? boot.probe : null;
  // Capabilities that only the probe can tell.
  const fromProbe = (flag, count, reason) => {
    if (helper === false) set(flag, false, 'unreadable');
    else if (helper) set(flag, count > 0, reason);
  };

  if (interfaces) {
    caps.wanIface = defaultRoute(interfaces)?.interface ?? null;
    caps.modemIfaces = interfaces.filter((i) => CELLULAR.includes(i.proto)).map((i) => i.interface);
    caps.wgIfaces = interfaces.filter((i) => i.proto === 'wireguard').map((i) => i.interface);
  }

  const ports = physicalPorts({ boardJson: boot.boardJson, devices: boot.devices, probe: info });
  caps.portNames = ports;
  if (boot.boardJson !== undefined || info) set('ports', ports.length > 0, 'no-ports');

  const radios = outcome(boot.radios);
  if (radios === 'ok') {
    caps.radios = Array.isArray(boot.radios.devices) ? boot.radios.devices : [];
    set('wifi', caps.radios.length > 0, 'no-wifi');
  } else if (radios === 'missing' || radios === 'denied') {
    caps.radios = [];
    set('wifi', false, radios === 'denied' ? 'unreadable' : 'no-wifi');
  }

  const conntrack = outcome(boot.conntrack);
  if (access.conntrack === false || conntrack === 'denied') set('conntrack', false, 'unreadable');
  else if (conntrack === 'ok') set('conntrack', true);
  else if (conntrack === 'missing') set('conntrack', false, 'no-conntrack');

  const statistics = outcome(boot.statistics);
  if (access.statistics === false || statistics === 'denied') set('latency', false, 'unreadable');
  else if (statistics === 'missing') set('latency', false, 'no-statistics');
  else if (statistics === 'ok') {
    caps.targets = Array.isArray(boot.statistics.targets) ? boot.statistics.targets.filter(Boolean) : [];
    set('latency', boot.statistics.enabled !== false && caps.targets.length > 0, 'no-target');
  }

  const rc = outcome(boot.rc);
  const scripts = rc === 'ok' ? new Set(Object.keys(boot.rc || {})) : null;
  if (scripts) {
    const installed = [...serviceEntries.keys()].filter((s) => scripts.has(s));
    installed.sort((a, b) => (SERVICE_ORDER.indexOf(a) + 1 || 99) - (SERVICE_ORDER.indexOf(b) + 1 || 99));
    caps.serviceList = installed;
    caps.dnsmasq = scripts.has('dnsmasq');
    caps.firewall = scripts.has('firewall');
    set('services', installed.length > 0, 'no-services');
  }

  const mwan3 = outcome(boot.mwan3);
  if (scripts && !scripts.has('mwan3') && mwan3 !== 'ok') set('mwan3', false, 'no-mwan3');
  else if (access.mwan3 === false || mwan3 === 'denied') set('mwan3', false, 'unreadable');
  else if (mwan3 === 'missing') set('mwan3', false, 'no-mwan3');
  else if (mwan3 === 'ok') {
    set('mwan3', Object.keys(boot.mwan3?.interfaces || {}).length > 0, 'no-mwan3-iface');
  }

  const software = info?.software || {};
  if (helper === false) set('vpn', false, 'unreadable');
  else if (helper) set('vpn', Boolean(software.wireguard || software.tailscale || software.zerotier || caps.wgIfaces?.length), 'no-vpn');
  fromProbe('modem', Number(info?.modems) || 0, 'no-modem');
  fromProbe('sensors', Number(info?.sensors?.temps) || 0, 'no-sensors');
  fromProbe('disks', Number(info?.disks) || 0, 'no-disks');
  caps.freq = Boolean(info?.cpu?.freq);
  caps.fans = Number(info?.sensors?.fans) || 0;

  const docker = boot.features?.docker;
  if (docker === true || docker === false) set('docker', docker, 'no-docker');

  const history = outcome(boot.history);
  if (access.history === false || history === 'denied') set('history', false, 'unreadable');
  else if (history === 'missing') set('history', false, 'no-history');
  else if (history === 'ok') set('history', true);

  caps.cores = Number(info?.cpu?.cores) || boot.cores || 0;
  caps.writable = access.layoutSet === true && helper === true;
  caps.wifiRestart = access.wifiUp === true && access.wifiDown === true;
  return caps;
}

// Whether the router can show a tile of `type`: `ok` true, false (with `reason`) or undefined.
export function availability(caps, type) {
  const flag = TYPES[type]?.requires;
  if (!flag) return { ok: true };
  const ok = caps?.[flag];
  return ok === false ? { ok, reason: caps.why?.[flag] } : { ok };
}

// What a tile shows until it is set otherwise.
export function defaultStats(caps) {
  return ['cpu', 'memory', caps?.sensors ? 'temp' : 'load', 'rx', 'tx', caps?.conntrack ? 'conns' : 'clients', 'uptime'];
}
export function actionAvailable(caps, id) {
  switch (id) {
    case 'wan':
      return Boolean(caps?.wanIface);
    case 'wifi':
      return Boolean(caps?.wifi && caps.wifiRestart);
    case 'modem':
      return Boolean(caps?.modemIfaces?.length);
    case 'dns':
      return caps?.dnsmasq !== false;
    case 'firewall':
      return caps?.firewall !== false;
    case 'reboot':
      return true;
    default:
      return false;
  }
}
export function defaultActions(caps) {
  return ['wan', 'wifi', 'modem', 'dns', 'reboot'].filter((id) => actionAvailable(caps, id));
}
export const defaultServices = (caps) => (caps?.serviceList || []).slice(0, 6);
