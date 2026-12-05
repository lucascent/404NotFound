import { diffSnapshots, sectionEntries, sizeOf } from '../configDiff.js';

// Development-only seed history for the simulated router.
const clone = (value) => structuredClone(value);

// The simulated device uses the same raw file/manifests protocol as rpcd.
export function serializeSnapshot(snapshot) {
  const raw = { ...snapshot.files };
  const quote = (value) => "'" + String(value).replaceAll("'", "'\\''") + "'";
  for (const [name, config] of Object.entries(snapshot.uci)) {
    const lines = [];
    for (const [id, row] of sectionEntries(config)) {
      lines.push('config ' + quote(row['.type']) + (id.startsWith('@') ? '' : ' ' + quote(id)));
      for (const [key, value] of Object.entries(row)) {
        if (key.startsWith('.')) continue;
        for (const part of Array.isArray(value) ? value : [value])
          lines.push('\t' + (Array.isArray(value) ? 'list' : 'option') + ' ' + quote(key) + ' ' + quote(part));
      }
      lines.push('');
    }
    raw['/etc/config/' + name] = lines.join('\n');
  }
  return raw;
}

export const BASELINE = {
  uci: {
    system: {
      '@system[0]': {
        '.type': 'system',
        hostname: 'OpenWrt',
        zonename: 'UTC',
        timezone: 'UTC',
        ttylogin: '0',
        log_size: '128',
        urandom_seed: '0',
      },
      ntp: {
        '.type': 'timeserver',
        enabled: '1',
        enable_server: '0',
        server: ['0.openwrt.pool.ntp.org', '1.openwrt.pool.ntp.org', '2.openwrt.pool.ntp.org'],
      },
    },
    network: {
      loopback: { '.type': 'interface', device: 'lo', proto: 'static', ipaddr: '127.0.0.1', netmask: '255.0.0.0' },
      globals: { '.type': 'globals', ula_prefix: 'fd3c:8a21:5e7b::/48', packet_steering: '1' },
      '@device[0]': { '.type': 'device', name: 'br-lan', type: 'bridge', ports: ['lan1', 'lan2', 'lan3', 'lan4'] },
      lan: {
        '.type': 'interface',
        device: 'br-lan',
        proto: 'static',
        ipaddr: '192.168.1.1',
        netmask: '255.255.255.0',
        ip6assign: '60',
      },
      wan: { '.type': 'interface', device: 'wan', proto: 'dhcp' },
      wan6: { '.type': 'interface', device: 'wan', proto: 'dhcpv6' },
    },
    wireless: {
      radio0: {
        '.type': 'wifi-device',
        type: 'mac80211',
        path: 'platform/soc/18000000.wifi',
        band: '2g',
        channel: '1',
        htmode: 'HE20',
        country: 'CN',
      },
      default_radio0: {
        '.type': 'wifi-iface',
        device: 'radio0',
        network: 'lan',
        mode: 'ap',
        ssid: 'OpenWrt',
        encryption: 'sae-mixed',
        key: 'openwrt-2g-init',
      },
      radio1: {
        '.type': 'wifi-device',
        type: 'mac80211',
        path: 'platform/soc/18000000.wifi+1',
        band: '5g',
        channel: '36',
        htmode: 'HE80',
        country: 'CN',
      },
      default_radio1: {
        '.type': 'wifi-iface',
        device: 'radio1',
        network: 'lan',
        mode: 'ap',
        ssid: 'OpenWrt-5G',
        encryption: 'sae-mixed',
        key: 'openwrt-5g-init',
      },
    },
    dhcp: {
      '@dnsmasq[0]': {
        '.type': 'dnsmasq',
        domainneeded: '1',
        localise_queries: '1',
        local: '/lan/',
        domain: 'lan',
        expandhosts: '1',
        cachesize: '1000',
        authoritative: '1',
        readethers: '1',
        leasefile: '/tmp/dhcp.leases',
        localservice: '1',
      },
      lan: {
        '.type': 'dhcp',
        interface: 'lan',
        start: '100',
        limit: '150',
        leasetime: '12h',
        dhcpv4: 'server',
        dhcpv6: 'server',
        ra: 'server',
      },
      wan: { '.type': 'dhcp', interface: 'wan', ignore: '1' },
    },
    firewall: {
      '@defaults[0]': { '.type': 'defaults', syn_flood: '1', input: 'REJECT', output: 'ACCEPT', forward: 'REJECT' },
      '@zone[0]': { '.type': 'zone', name: 'lan', network: ['lan'], input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' },
      '@zone[1]': {
        '.type': 'zone',
        name: 'wan',
        network: ['wan', 'wan6'],
        input: 'REJECT',
        output: 'ACCEPT',
        forward: 'REJECT',
        masq: '1',
        mtu_fix: '1',
      },
      '@forwarding[0]': { '.type': 'forwarding', src: 'lan', dest: 'wan' },
    },
    dropbear: { main: { '.type': 'dropbear', PasswordAuth: 'on', RootPasswordAuth: 'on', Port: '22' } },
    uhttpd: { main: { '.type': 'uhttpd', listen_http: ['0.0.0.0:80', '[::]:80'], home: '/www', rfc1918_filter: '1' } },
    rpcd: { '@rpcd[0]': { '.type': 'rpcd', socket: '/var/run/ubus/ubus.sock', timeout: '30' } },
    fstab: { '@global[0]': { '.type': 'global', anon_swap: '0', anon_mount: '0', auto_swap: '1', auto_mount: '1' } },
    sqm: { eth1: { '.type': 'queue', enabled: '0', interface: 'wan', download: '0', upload: '0' } },
    upnpd: { config: { '.type': 'upnpd', enabled: '0', internal_iface: 'lan', port: '5000' } },
    ttyd: { '@ttyd[0]': { '.type': 'ttyd', interface: '@lan', command: '/bin/login' } },
  },
  files: {
    '/etc/rc.local':
      '# Put your custom commands here that should be executed once\n' +
      '# the system init finished. By default this file does nothing.\n' +
      '\n' +
      'exit 0\n',
    '/etc/crontabs/root': '',
    '/etc/sysupgrade.conf':
      '## This file contains files and directories that should\n' +
      '## be preserved during an upgrade.\n' +
      '\n' +
      '# /etc/example.conf\n' +
      '# /etc/openvpn/\n',
    '/etc/dropbear/authorized_keys': '',
  },
};

// About the baseline: the build writes version and build time into the image; the snapshot itself is
// taken on the first boot, once the board scripts and uci-defaults have written every config.
export const BASELINE_META = {
  version: '1.0.0-r1',
  firmware: 'OpenWrt 25.12.6',
  panel: 'openwrt-panel 1.0.0-r1',
  builtAt: '2026-12-01T22:10:00+08:00', // when the image was built
  createdAt: '2026-12-01T23:30:00+08:00', // first boot, after every uci-defaults script ran
  fingerprint: '3f9a7c0e41b6d2885e17a9c4f0b3d6e2a8c51f7e09d4b3a6c2e8f1d7a5b9c21e',
};

// Oldest first. `apply` edits the snapshot the save produced; the page never sees it.
//   kind: save      a 保存并应用 that was confirmed
//         file      a text file the panel writes directly (rc.local, crontab, keys…)
//         rollback  applied but never confirmed: the router went back by itself
//         external  found changed when the panel next read the config (SSH, uci, scripts)
//         restore   this page put an older version, or the baseline, back
//         password  the router password changed; its value is never recorded
const STEPS = [
  {
    id: 'h1',
    time: '2026-12-01T23:41:09+08:00',
    kind: 'save',
    page: 'system',
    tab: 'general',
    user: 'root',
    from: '192.168.1.23',
    confirmed: 5,
    apply: (s) => Object.assign(s.uci.system['@system[0]'], { hostname: 'HomeRouter', zonename: 'Asia/Shanghai', timezone: 'CST-8' }),
  },
  {
    id: 'h2',
    time: '2026-12-01T23:47:26+08:00',
    kind: 'save',
    page: 'interfaces',
    object: 'wan',
    user: 'root',
    from: '192.168.1.23',
    confirmed: 7,
    apply: (s) =>
      Object.assign(s.uci.network.wan, { proto: 'pppoe', username: '0755a81f2c@163.gd', password: 'k8Qz2m-7Lw', ipv6: 'auto' }),
  },
  {
    id: 'h3',
    time: '2026-12-01T23:52:40+08:00',
    kind: 'password',
    page: 'admin',
    tab: 'password',
    user: 'root',
    from: '192.168.1.23',
  },
  {
    id: 'h4',
    time: '2026-12-01T23:58:12+08:00',
    kind: 'save',
    page: 'firewall',
    tab: 'forwards',
    user: 'root',
    from: '192.168.1.23',
    confirmed: 4,
    apply: (s) => {
      s.uci.firewall['@redirect[0]'] = {
        '.type': 'redirect',
        name: 'NAS-HTTPS',
        target: 'DNAT',
        src: 'wan',
        dest: 'lan',
        proto: ['tcp'],
        src_dport: '8443',
        dest_ip: '192.168.1.10',
        dest_port: '443',
      };
    },
  },
  {
    id: 'h5',
    time: '2026-12-02T08:30:44+08:00',
    kind: 'external',
    apply: (s) => {
      s.uci.network.wan.mtu = '1480';
      s.uci.dhcp.lan.leasetime = '24h';
    },
  },
  {
    id: 'h6',
    time: '2026-12-02T08:45:03+08:00',
    kind: 'restore',
    page: 'changes',
    target: 'baseline', object: '/etc/config/firewall',
    user: 'root',
    from: '192.168.1.23',
    confirmed: 4,
    apply: (s, base) => {
      s.uci.firewall = clone(base.uci.firewall);
    },
  },
  {
    id: 'h7',
    time: '2026-12-02T09:12:18+08:00',
    kind: 'file',
    page: 'startup',
    tab: 'local',
    user: 'root',
    from: '192.168.1.23',
    apply: (s) => {
      s.files['/etc/rc.local'] =
        '# Put your custom commands here that should be executed once\n' +
        '# the system init finished. By default this file does nothing.\n' +
        '\n' +
        'ethtool -K eth0 gro off\n' +
        'echo 1 > /proc/sys/net/ipv4/tcp_fastopen\n' +
        '\n' +
        'exit 0\n';
    },
  },
  {
    id: 'h8',
    time: '2026-12-02T09:40:52+08:00',
    kind: 'save',
    page: 'wireless',
    object: 'radio1 (5 GHz)',
    user: 'root',
    from: '192.168.1.23',
    confirmed: 9,
    apply: (s) => {
      Object.assign(s.uci.wireless.radio1, { channel: '149', htmode: 'HE160', txpower: '20' });
      Object.assign(s.uci.wireless.default_radio1, { ssid: 'Home-5G', key: 'Lan-5g-2026' });
    },
  },
  {
    id: 'h9',
    time: '2026-12-02T09:58:07+08:00',
    kind: 'rollback',
    page: 'firewall',
    tab: 'zones',
    user: 'root',
    from: '192.168.1.23',
    apply: (s) => {
      s.uci.firewall['@zone[0]'].input = 'REJECT';
    },
  },
  {
    id: 'h10',
    time: '2026-12-02T10:24:31+08:00',
    kind: 'save',
    page: 'dhcp',
    tab: 'static',
    user: 'root',
    from: '192.168.1.23',
    confirmed: 5,
    apply: (s) => {
      s.uci.dhcp['@host[0]'] = {
        '.type': 'host',
        name: 'nas',
        mac: ['3C:7C:3F:21:9A:0E'],
        ip: '192.168.1.10',
        leasetime: 'infinite',
      };
    },
  },
];

// Keep the attempted version for a rolled-back save so it can be inspected and reapplied.
// The next save starts from the last confirmed snapshot.
export function loadSample() {
  let state = clone(BASELINE);
  const entries = [];
  for (const { apply, ...step } of STEPS) {
    const after = clone(state);
    apply?.(after, BASELINE);
    entries.push({ ...step, before: state, changes: diffSnapshots(state, after), snapshot: after });
    if (step.kind !== 'rollback') state = after;
  }
  const current = [...entries].reverse().find((e) => !['rollback', 'password'].includes(e.kind));
  if (current) current.current = true;
  entries.reverse();
  entries.push({
    id: 'baseline',
    time: BASELINE_META.createdAt,
    kind: 'baseline',
    changes: { configs: [], files: [], count: 0 },
    snapshot: BASELINE,
  });
  return { entries, current: state, baseline: { ...BASELINE_META, snapshot: BASELINE, size: sizeOf(BASELINE) }, keep: 200 };
}
