// The router's side of the overview as the simulator plays it, for the hardware picked with ?hw=
// (hardware.js). It mirrors the panel.overview RPC response and supplies netifd's full device
// status, per-core /proc/stat, conntrack counts, mwan3 status,
// network.wireless up/down, warnings in the log, and which calls a sign-in may make.

const mib = 1024 ** 2;
const gib = 1024 ** 3;
const LAYOUT_LIMIT = 16 * 1024;
const CONNTRACK = '/proc/sys/net/netfilter/nf_conntrack_count';
const CONNTRACK_MAX = '/proc/sys/net/netfilter/nf_conntrack_max';
const fail = (code) => {
  throw Object.assign(new Error('Mock ubus status ' + code), { code });
};
const round1 = (n) => Math.round(n * 10) / 10;

// A byte counter whose rate swings around `base` MiB/s; never runs backwards (wobble/period < base).
// A byte counter whose rate swings `wobble` MiB/s either side of `base`; the swing is kept under
// the base, so the counter never runs backwards (a real one only does that when it wraps).
const counter = (t, base, wobble = 0, period = 5, phase = 0) => {
  const w = Math.min(wobble, base * 0.6);
  return Math.max(0, Math.round((base * t + w * period * (1 - Math.cos(t / period + phase))) * mib));
};

// Calls an old panel on the router may not make: its ACL predates them (+nohelper).
const NEW_CALLS = [
  ['ubus', 'mwan3', 'status'],
  ['ubus', 'network.wireless', 'up'],
  ['ubus', 'network.wireless', 'down'],
  ['file', CONNTRACK, 'read'],
  ['file', CONNTRACK_MAX, 'read'],
  ['file', '/etc/init.d', 'list'],
];

export function createOverviewMock({ hw, configs, services, device, uptime, seconds, catalog = [] }) {
  let layout = null;
  // panel.prefs: one flat object of scalars, changed one key at a time.
  const prefs = {};
  const t = () => uptime();
  const wanUp = () => device.online('wan');
  const modemUp = () => hw.modem && device.online('wwan');
  const hostname = () => configs.system?.[0]?.hostname || 'OpenWrt';

  // ── Processor ──────────────────────────────────────────────────────────────────────────────
  // Each core's busy share swings around its own level; /proc/stat holds the running totals.
  const coreLoad = Array.from({ length: hw.cpu.cores }, (_, i) =>
    hw.x86
      ? { a: [0.12, 0.24, 0.08, 0.31][i % 4], b: [0.06, 0.1, 0.05, 0.12][i % 4], p: 7 + i * 2, f: i }
      : { a: [0.18, 0.11][i % 2], b: [0.08, 0.06][i % 2], p: 6 + i * 3, f: i },
  );
  const busyNow = (c, s) => c.a + c.b * Math.sin(s / c.p + c.f);
  const busyTotal = (c, s) => c.a * s + c.b * c.p * (Math.cos(c.f) - Math.cos(s / c.p + c.f));
  function procStat() {
    const s = t();
    const lines = coreLoad.map((c, i) => {
      const busy = busyTotal(c, s) * 100,
        idle = Math.max(0, s * 100 - busy);
      return [`cpu${i}`, Math.floor(busy * 0.78), 0, Math.floor(busy * 0.18), Math.floor(idle), Math.floor(s * 0.4), 0, Math.floor(busy * 0.04), 0, 0, 0];
    });
    const total = lines[0].map((_, k) => (k ? lines.reduce((sum, l) => sum + l[k], 0) : 'cpu '));
    return [total, ...lines].map((l) => l.join(' ')).join('\n') + '\nintr 0\nctxt 0\nbtime 0\nprocesses 0\n';
  }
  const average = () => coreLoad.reduce((sum, c) => sum + busyNow(c, t()), 0) / coreLoad.length;

  // ── Network devices, as netifd's `network.device status` gives them ──────────────────────
  const mac = (i) =>
    (hw.x86 ? '60:be:b4:0a:00:' : '94:83:c4:1a:2b:') + (0x10 + i).toString(16).padStart(2, '0');
  // [rx, tx] MiB/s around which each device's traffic swings, and the swing.
  function plan() {
    const lanPorts = hw.lanPorts.filter((n) => hw.ports.find((p) => p.name === n)?.link);
    const shares = [0.55, 0.3, 0.15, 0.1];
    const list = new Map();
    const add = (name, spec) => list.set(name, { devtype: 'ethernet', ...spec });
    add('lo', { type: 'Network device', devtype: 'loopback', rate: [0.002, 0.002] });
    if (hw.conduit) add(hw.conduit, { rate: [2.62, 2.85], conduit: true, link: hw.x86 ? null : '2500F', supported: ['2500baseX-F'] });
    hw.ports.forEach((p, i) => {
      const isWan = p.name === hw.wanPort;
      const share = shares[lanPorts.indexOf(p.name)] ?? 0;
      add(p.name, {
        port: p,
        index: i,
        devtype: hw.x86 ? 'ethernet' : 'dsa',
        rate: !p.link ? [0, 0] : isWan ? [wanUp() ? 2.25 : 0.001, wanUp() ? 0.42 : 0.001] : [0.4 * share, 2.1 * share],
        wobble: isWan || share ? 1 : 0,
      });
    });
    add('br-lan', { type: 'bridge', devtype: 'bridge', members: [...hw.lanPorts, ...(hw.wifi ? ['phy0-ap0', 'phy1-ap0'] : [])], rate: [0.42, 2.18], wobble: 1 });
    if (wanUp()) add('pppoe-wan', { devtype: 'ppp', rate: [2.2, 0.4], wobble: 1 });
    if (hw.wifi) {
      add('phy0-ap0', { devtype: 'wlan', rate: [0.06, 0.22], wobble: 0.04 });
      add('phy1-ap0', { devtype: 'wlan', rate: [0.18, 0.85], wobble: 0.2 });
    }
    if (hw.modem) add('wwan0', { devtype: 'wwan', rate: modemUp() ? [0.05, 0.02] : [0, 0], wobble: 0.01, noLink: true });
    for (const r of configs.network.filter((r) => r['.type'] === 'interface' && r.proto === 'wireguard'))
      add(r['.name'], { devtype: 'wireguard', rate: [0.02, 0.03], wobble: 0.01, noLink: true });
    if (services.dockerd?.running) add('docker0', { type: 'bridge', devtype: 'bridge', members: [], rate: [0.01, 0.01] });
    return list;
  }
  function deviceStatus(name, spec, i) {
    const s = t();
    const [rx, tx] = spec.rate;
    const w = spec.wobble ?? 0;
    const rxBytes = counter(s, rx, w * 3 * Math.min(1, rx / 0.5), 3, i);
    const txBytes = counter(s, tx, w * Math.min(1, tx / 0.5), 5, i + 1);
    const p = spec.port;
    const link = p ? p.link : spec.link;
    const supported = p ? p.supported : spec.supported;
    const status = {
      external: false,
      present: true,
      type: spec.type || 'Network device',
      up: true,
      carrier: spec.type === 'bridge' || spec.noLink || spec.devtype === 'loopback' || Boolean(link) || ['wlan', 'ppp'].includes(spec.devtype),
      devtype: spec.devtype,
      mtu: spec.devtype === 'ppp' ? 1492 : spec.devtype === 'wireguard' ? 1420 : 1500,
      mtu6: spec.devtype === 'ppp' ? 1492 : 1500,
      macaddr: spec.devtype === 'loopback' ? '00:00:00:00:00:00' : mac(spec.index ?? i),
      txqueuelen: 1000,
      ipv6: true,
      promisc: false,
      rpfilter: 0,
      acceptlocal: false,
      igmpversion: 0,
      mldversion: 0,
      neigh4reachabletime: 30000,
      neigh6reachabletime: 30000,
      dadtransmits: 1,
      multicast: true,
      sendredirects: true,
      statistics: {
        collisions: 0,
        rx_frame_errors: 0,
        tx_compressed: 0,
        multicast: Math.floor(s * 2),
        rx_length_errors: 0,
        tx_dropped: 0,
        rx_bytes: rxBytes,
        rx_missed_errors: 0,
        tx_errors: 0,
        rx_compressed: 0,
        rx_over_errors: 0,
        tx_fifo_errors: 0,
        rx_crc_errors: 0,
        rx_packets: Math.floor(rxBytes / 920),
        tx_heartbeat_errors: 0,
        rx_dropped: Math.floor(s / 600),
        tx_aborted_errors: 0,
        tx_packets: Math.floor(txBytes / 880),
        rx_errors: 0,
        tx_bytes: txBytes,
        tx_window_errors: 0,
        rx_fifo_errors: 0,
        tx_carrier_errors: 0,
      },
    };
    if (supported) {
      // netifd's link modes; the speed is "<Mbit/s><F|H>", "-1F" while there is no link.
      Object.assign(status, {
        'link-advertising': supported,
        'link-partner-advertising': link ? supported.filter((m) => parseInt(m, 10) <= parseInt(link, 10)) : [],
        'link-supported': supported,
        speed: link || '-1F',
        autoneg: true,
        'flow-control': { autoneg: true, supported: ['rx', 'tx'], negotiated: link ? ['rx', 'tx'] : [] },
        'hw-tc-offload': false,
      });
    }
    if (spec.members) status['bridge-members'] = spec.members;
    if (spec.conduit) status.carrier = true;
    return status;
  }
  // Any other name (an older page may ask for one the hardware hasn't got) answers as before.
  function stranger() {
    const s = t();
    return {
      type: 'Network device',
      up: true,
      carrier: true,
      speed: '1000F',
      statistics: {
        rx_bytes: Math.round((2.2 * s + 3 * Math.sin(s / 3)) * mib),
        tx_bytes: Math.round((0.4 * s + Math.sin(s / 5)) * mib),
      },
    };
  }
  function devices(name) {
    const list = plan();
    const names = [...list.keys()];
    if (name) {
      const spec = list.get(name);
      return spec ? deviceStatus(name, spec, names.indexOf(name)) : stranger();
    }
    return Object.fromEntries(names.map((n, i) => [n, deviceStatus(n, list.get(n), i)]));
  }

  // ── Interfaces the hardware adds to `network.interface dump` ──────────────────────────────
  function patchInterface(row, entry) {
    if (row.proto === 'modemmanager') {
      const up = modemUp();
      return {
        ...entry,
        up,
        l3_device: 'wwan0',
        'ipv4-address': up ? [{ address: '10.142.87.21', mask: 30 }] : [],
        route: up ? [{ target: '0.0.0.0', mask: 0, nexthop: '10.142.87.22', metric: 20 }] : [],
        'dns-server': up ? ['211.136.17.107', '211.136.20.203'] : [],
      };
    }
    if (row.proto === 'wireguard')
      return { ...entry, l3_device: row['.name'], 'ipv4-address': (row.addresses || []).map((a) => ({ address: a.split('/')[0], mask: +a.split('/')[1] })), route: [], 'dns-server': [] };
    return entry;
  }

  // ── system.board and system.info ─────────────────────────────────────────────────────────
  const board = () => ({
    hostname: hostname(),
    system: hw.board.system,
    model: hw.board.model,
    board_name: hw.board.board_name,
    rootfs_type: hw.x86 ? 'ext4' : 'squashfs',
    kernel: '6.12.112',
    release: {
      distribution: 'OpenWrt',
      version: '25.12.6',
      revision: 'r29981-2b0c58ac6a',
      target: hw.board.target,
      description: 'OpenWrt 25.12.6',
    },
  });
  function info() {
    const s = t();
    const load = average() * hw.cpu.cores;
    const total = hw.memory;
    const used = hw.x86 ? 0.21 + 0.02 * Math.sin(s / 40) : 0.36 + 0.03 * Math.sin(s / 40);
    return {
      localtime: seconds(),
      uptime: Math.floor(s),
      load: [load, load * 0.92, load * 0.85].map((l) => Math.round(l * 65536)),
      memory: {
        total,
        free: Math.round(total * (1 - used) * 0.7),
        shared: Math.round(total * 0.01),
        buffered: Math.round(total * 0.02),
        available: Math.round(total * (1 - used)),
        cached: Math.round(total * (1 - used) * 0.28),
      },
      root: hw.x86 ? { total: 1006 * mib, free: 774 * mib, used: 232 * mib, avail: 758 * mib } : { total: 128 * mib, free: 87 * mib, used: 41 * mib, avail: 87 * mib },
      tmp: hw.x86 ? { total: 8 * gib, free: 8 * gib - 3 * mib, used: 3 * mib, avail: 8 * gib - 3 * mib } : { total: 256 * mib, free: 255 * mib, used: mib, avail: 255 * mib },
      swap: hw.swap ? { total: hw.swap.total, free: hw.swap.free } : { total: 0, free: 0 },
    };
  }

  // ── panel.overview ──────────────────────────────────────────────────────────────────────
  const wireguardIfaces = () => configs.network.filter((r) => r['.type'] === 'interface' && r.proto === 'wireguard');
  const software = () => ({
    mwan3: Boolean(services.mwan3),
    wireguard: Boolean(hw.wireguard || wireguardIfaces().length || catalog.some((p) => p.name === 'wireguard-tools' && p.installed)),
    tailscale: Boolean(services.tailscale),
    zerotier: Boolean(services.zerotier),
    modemmanager: hw.modem,
  });
  const probe = () => ({
    arch: hw.arch,
    cpu: { model: hw.cpu.model, cores: hw.cpu.cores, freq: hw.x86, ...(hw.x86 ? { maxMHz: hw.cpu.maxMHz } : {}) },
    ...(hw.dmi ? { dmi: hw.dmi } : {}),
    nics: hw.ports.map((p, i) => ({ name: p.name, driver: p.driver, bus: p.bus, mac: mac(i) })),
    sensors: { temps: hw.temps.length, fans: hw.fans.length },
    modems: hw.modems.length,
    disks: hw.disks.length,
    software: software(),
  });
  const cpu = () => {
    const s = t();
    return {
      mhz: coreLoad.map((c) => (hw.x86 ? Math.round(hw.cpu.minMHz + (hw.cpu.maxMHz - hw.cpu.minMHz) * Math.min(1, busyNow(c, s) * 2.4)) : hw.cpu.maxMHz)),
    };
  };
  function sensors() {
    const s = t();
    const work = average();
    return {
      temps: hw.temps.map((x, i) => {
        const value = x.chip === 'coretemp' || x.chip === 'cpu_thermal' ? x.value + work * 18 + Math.sin(s / 9 + i) : x.value + 0.8 * Math.sin(s / 23 + i);
        const out = { id: x.id, chip: x.chip, label: x.label, value: round1(value) };
        if (x.crit != null) out.crit = x.crit;
        return out;
      }),
      fans: hw.fans.map((f) => ({ id: f.id, chip: f.chip, label: f.label, rpm: Math.round(f.rpm + work * 900 + 40 * Math.sin(s / 11)) })),
    };
  }
  const disks = () => ({
    disks: hw.disks.map(({ temp, ...d }) => ({ ...d, ...(temp != null ? { temp: Math.round(temp + Math.sin(t() / 60)) } : {}) })),
  });
  function modem() {
    const s = t();
    return {
      modems: hw.modems.map((m) => ({
        ...m,
        state: modemUp() ? 'connected' : 'registered',
        quality: Math.round(m.quality + 4 * Math.sin(s / 17)),
        rsrp: Math.round(m.rsrp + 3 * Math.sin(s / 13)),
        rsrq: Math.round(m.rsrq + Math.sin(s / 11)),
        sinr: round1(m.sinr + 2 * Math.sin(s / 7)),
        rssi: Math.round(m.rssi + 2 * Math.sin(s / 13)),
      })),
    };
  }
  function vpn() {
    const s = seconds();
    const wireguard = wireguardIfaces().map((r) => ({
      iface: r['.name'],
      peers: configs.network
        .filter((p) => p['.type'] === 'wireguard_' + r['.name'])
        .map((p, i) => ({
          name: p.description || p.public_key?.slice(0, 8) || 'peer' + (i + 1),
          ...(i < 2 ? { endpoint: ['203.0.113.24:51820', '198.51.100.7:41372'][i] } : {}),
          handshake: i < 2 && device.online(r['.name']) ? s - [38, 104][i] : 0,
          rx: i < 2 ? counter(t(), 0.004 / (i + 1)) : 0,
          tx: i < 2 ? counter(t(), 0.009 / (i + 1)) : 0,
        })),
    }));
    const ts = services.tailscale;
    const zt = services.zerotier;
    return {
      wireguard,
      tailscale: ts ? (ts.running ? { state: 'Running', ip: '100.101.12.7', name: hostname().toLowerCase(), peers: 6, online: 3 } : { state: 'Stopped' }) : null,
      zerotier: zt
        ? {
            online: Boolean(zt.running),
            networks: (configs.zerotier || [])
              .filter((r) => r.id)
              .map((r) => ({ id: r.id, name: r['.name'], status: zt.running ? 'OK' : 'REQUESTING_CONFIGURATION', ips: zt.running ? ['10.147.17.23/24'] : [] })),
          }
        : null,
    };
  }
  function layoutSet(args) {
    const value = args.layout ?? null;
    if (value !== null && (typeof value !== 'object' || Array.isArray(value))) return { error: 'invalid' };
    if (value !== null && JSON.stringify(value).length > LAYOUT_LIMIT) return { error: 'too-large' };
    layout = value === null ? null : structuredClone(value);
    return { ok: true };
  }
  const METHODS = { probe, cpu, sensors, disks, modem, vpn, layout_get: () => ({ layout }), layout_set: layoutSet };

  // ── mwan3 status {section: 'interfaces'}, as its ucode plugin answers ──────────────────
  function mwan3(args) {
    if (args.section && args.section !== 'interfaces') return { [args.section]: {} };
    const s = t();
    const interfaces = {};
    for (const row of (configs.mwan3 || []).filter((r) => r['.type'] === 'interface')) {
      const name = row['.name'];
      const enabled = row.enabled === '1';
      const online = enabled && device.online(name) && (name !== 'wwan' || modemUp());
      const base = name === 'wwan' ? 38 : 9;
      interfaces[name] = {
        age: 3,
        online: online ? Math.floor(s) : 0,
        offline: online ? 0 : Math.floor(s),
        uptime: online ? Math.floor(s) : 0,
        score: online ? 10 : 0,
        lost: 0,
        turn: 0,
        status: !enabled ? 'disabled' : online ? 'online' : 'offline',
        enabled,
        running: enabled,
        tracking: !enabled ? 'disabled' : 'active',
        up: online,
        track_ip: (row.track_ip || []).map((ip, i) => ({
          ip,
          status: online ? 'up' : 'down',
          latency: online ? Math.round(base + i * 4 + 3 * Math.sin(s / 9 + i)) : 0,
          packetloss: online ? (name === 'wwan' && Math.sin(s / 31) > 0.8 ? 20 : 0) : 100,
        })),
      };
    }
    return { interfaces };
  }

  return {
    devices,
    patchInterface,
    board,
    info,
    procStat,
    // What `file read` answers that depends on the hardware; undefined: not ours.
    read(path) {
      if (path === '/proc/stat') return procStat();
      if (path === CONNTRACK) return String(Math.round(812 + 140 * Math.sin(t() / 20) + 30 * Math.sin(t() / 3))) + '\n';
      if (path === CONNTRACK_MAX) return String(hw.conntrackMax) + '\n';
    },
    // Whether a sign-in may make a call (session access with a scope).
    access({ scope, object, function: fn }) {
      if (!scope) return true;
      if (hw.helper) return true;
      if (scope === 'ubus' && ['panel.overview', 'panel.prefs'].includes(object)) return false;
      return !NEW_CALLS.some(([s, o, f]) => s === scope && o === object && (!fn || f === fn));
    },
    // Calls the overview adds; undefined: not ours.
    rpc(object, method, args) {
      if (object === 'panel.overview') {
        if (!hw.helper) fail(-32000);
        const fn = METHODS[method];
        if (!fn) fail(3);
        return fn(args || {});
      }
      if (object === 'panel.prefs') {
        if (!hw.helper) fail(-32000);
        if (method === 'get') return { prefs: { ...prefs } };
        if (method !== 'set') fail(3);
        const { key, value } = args || {};
        if (typeof key !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(key) || value === undefined) return { error: 'invalid' };
        if (value !== null && !['boolean', 'number'].includes(typeof value) && !(typeof value === 'string' && value.length <= 256))
          return { error: 'invalid' };
        if (value === null) delete prefs[key];
        else prefs[key] = value;
        return { ok: true };
      }
      if (object === 'mwan3') {
        if (!services.mwan3) fail(-32000);
        if (!hw.helper) fail(-32002);
        if (method !== 'status') fail(3);
        return mwan3(args || {});
      }
      if (object === 'network.wireless' && (method === 'up' || method === 'down')) {
        if (!hw.helper) fail(-32002);
        return {};
      }
    },
    // Reading conntrack counts is a file read the old ACL doesn't allow.
    denied: (path) => !hw.helper && [CONNTRACK, CONNTRACK_MAX, '/etc/init.d'].includes(path),
    // Warnings and errors among the log's routine lines: [priority, seconds ago, message].
    logs() {
      const lines = [
        [28, 3300, 'dnsmasq[1820]: Maximum number of concurrent DNS queries reached (max: 150)'],
        [27, 2400, 'ntpd[1452]: Could not resolve 0.openwrt.pool.ntp.org: Try again'],
        [4, 1500, hw.x86 ? 'igc 0000:04:00.0 eth3: NIC Link is Down' : 'mt7530-mdio mdio-bus:1f lan3: Link is Down'],
        [28, 900, 'odhcpd[1610]: No default route present, overriding ra_lifetime to 0!'],
      ];
      if (hw.modem) lines.push([28, 420, 'ModemManager[1102]: <warn> [modem0] couldn\'t load operator name: Unknown error']);
      if (hw.x86) lines.push([27, 180, 'dockerd[2950]: level=error msg="Handler for GET /v1.47/containers/backup/json returned error: No such container"']);
      return lines.map(([priority, ago, msg]) => ({ priority, ago, msg }));
    },
  };
}
