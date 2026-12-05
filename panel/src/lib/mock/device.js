import { serviceSimulator } from './services.js';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { tarGzip } from './archive.js';
import { isHistoryPath } from '../historyPaths.js';
import { uciPackageName } from '../configDiff.js';
import { configFileRows, configFileText } from './history.js';
import { clients, packages, processes } from './fixtures.js';
import { flentDependencies, initScripts } from '../serviceCatalog.js';
import { mtrSimulator } from './mtr.js';
import { createDockerMock } from './docker.js';
import { createUtilityMock } from './utilities.js';
import { createDiskManMock } from './diskman.js';
import { host, macaddr, port } from '../validate.js';

const bad = (code) => {
  throw Object.assign(new Error('Unsupported simulator request'), { code });
};
const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
const error = (stderr) => ({ code: 1, stdout: '', stderr });
const systemMounts = '/dev/root / squashfs ro,relatime 0 0\ntmpfs /tmp tmpfs rw,nosuid,nodev 0 0\noverlayfs:/overlay /overlay overlay rw 0 0\n';
const routes = [
  { dst: 'default', gateway: '100.64.0.1', dev: 'pppoe-wan', protocol: 'static', table: 'main' },
  { dst: '192.168.1.0/24', dev: 'br-lan', protocol: 'kernel', prefsrc: '192.168.1.1', table: 'main' },
];
const firewall = {
  nftables: [
    { metainfo: { json_schema_version: 1 } },
    { table: { family: 'inet', name: 'fw4', handle: 1 } },
    ...['input', 'forward', 'output'].flatMap((name, i) => [
      {
        chain: {
          family: 'inet',
          table: 'fw4',
          name,
          type: 'filter',
          hook: name,
          prio: 0,
          policy: name === 'output' ? 'accept' : 'drop',
        },
      },
      {
        rule: {
          family: 'inet',
          table: 'fw4',
          chain: name,
          handle: i + 5,
          expr: [{ counter: { packets: 32 + i, bytes: 3200 + i } }, { accept: null }],
        },
      },
    ]),
  ],
};
const ledNames = ['green:wan', 'green:lan'];
const digest = (buffer) => createHash('sha256').update(buffer).digest('hex');

// Backups are real tar.gz files with a simulator-specific member. Only this member is restored.
function backupArchive(configs) {
  return tarGzip([{ path: 'etc/openwrt-panel-simulator.json', data: JSON.stringify(configs) }]);
}
function unpackArchive(buffer) {
  const tar = gunzipSync(buffer, { maxOutputLength: 4 * 1024 * 1024 });
  if (tar.subarray(0, 32).toString() !== 'etc/openwrt-panel-simulator.json') throw new Error('archive');
  const length = parseInt(tar.subarray(124, 136).toString(), 8);
  const data = JSON.parse(tar.subarray(512, 512 + length).toString());
  if (!data || !Array.isArray(data.system) || !Array.isArray(data.network)) throw new Error('config');
  return data;
}
export function createDevice({ configs, files, services, seconds, restart, reset }) {
  const catalog = structuredClone(packages),
    tasks = structuredClone(processes),
    offline = new Set(),
    disconnected = new Set(),
    blobs = new Map();
  const plugins = serviceSimulator({files,blobs,configs,services,catalog});
  const mtr = mtrSimulator(seconds, () => catalog.some(pkg => pkg.name === 'mtr-json' && pkg.installed));
  const diskman = createDiskManMock();
  const utility = createUtilityMock({ files, blobs, configs, services, seconds });
  const configRevisions = new Map();
  function syncConfigFiles() {
    for (const [name, rows] of Object.entries(configs)) {
      const revision = JSON.stringify(rows);
      if (configRevisions.get(name) === revision) continue;
      const path = '/etc/config/' + name;
      files.set(path, configFileText(name, rows));
      blobs.delete(path);
      configRevisions.set(name, revision);
    }
    for (const name of configRevisions.keys()) if (!Object.hasOwn(configs, name)) {
      files.delete('/etc/config/' + name);
      blobs.delete('/etc/config/' + name);
      configRevisions.delete(name);
    }
  }
  function readConfigWrite(path, data) {
    const name = uciPackageName(path);
    if (!name) return;
    configs[name] = configFileRows(path, data, configs[name] || []);
    configRevisions.set(name, JSON.stringify(configs[name]));
  }
  const portMappings = [
    {proto:'TCP',extport:51413,intaddr:'192.168.1.10',intport:51413,remote:'',description:'NAS',until:0},
    {proto:'UDP',extport:3074,intaddr:'192.168.1.142',intport:3074,remote:'',description:'Media',until:seconds()+3600},
  ];
  let countersReset = false;
  function syncPlugin(name, installed) {
    const init = initScripts[name];
    if (!init) return;
    if (installed) services[init] ??= { start: 95, enabled: false, running: false };
    else delete services[init];
  }
  for (const pkg of catalog) syncPlugin(pkg.name, pkg.installed);
  services.miniupnpd.running = true;
  for (const init of ['frpc', 'tailscale', 'adguardhome', 'ttyd', 'lucky', 'internet-detector', 'dockerd', 'zerotier','sqm','mwan3','lldpd'])
    Object.assign(services[init], { running: true, enabled: true });
  const docker = createDockerMock({ catalog, services, seconds });
  Object.assign(services.samba4, { running: true, enabled: true });
  const sambaUsers = new Set(['media']), kernelUsers = new Set(), smbIdentities = new Set(sambaUsers);
  const arp = () => clients.filter((c) => !disconnected.has(c.mac));
  const wireless = () =>
    configs.wireless
      .filter((r) => r['.type'] === 'wifi-device')
      .map((radio, i) => {
        const counts = new Map(),
          up = radio.disabled !== '1';
        const interfaces = configs.wireless
          .filter((r) => r['.type'] === 'wifi-iface' && r.device === radio['.name'])
          .map((row) => {
            const mode = row.mode || 'ap',
              n = counts.get(mode) || 0;
            counts.set(mode, n + 1);
            return { ifname: row.ifname || 'phy' + i + '-' + mode + n, section: row['.name'], row };
          })
          .filter((v) => up && v.row.disabled !== '1');
        return { radio, interfaces, up, i };
      });
  const radios = ({ device }) =>
    wireless().find((r) => r.radio['.name'] === device || r.interfaces.some((n) => n.ifname === device))
      ?.i ?? -1;
  function rpc(object, method, args) {
    if (object === 'service' && method === 'list' && args.name === 'miniupnpd')
      return services.miniupnpd ? {miniupnpd:{instances:{main:{running:services.miniupnpd.running}}}} : {};
    if (object === 'miniupnpd') {
      if (!services.miniupnpd?.running) bad(4);
      const active = portMappings.filter(row=>!row.until || row.until>seconds());
      if (method === 'list') return {rules:active.map(({until,...row})=>({...row,expires:until ? until-seconds() : 0}))};
      if (method !== 'remove') bad(3);
      const row = active.find(r=>['proto','extport','intaddr','intport','remote'].every(key=>r[key]===args[key]));
      if (!row) bad(4);
      portMappings.splice(portMappings.indexOf(row),1);
      return {};
    }
    if (object === 'luci.turboacc' && method === 'getSystemFeatures')
      return {hasIPV6:true,hasNFTFULLCONENAT:true,hasFLOWOFFLOADING:true,hasHWFLOWOFFLOADING:false,hasTCPCCA:'reno cubic bbr'};
    if (object === 'luci.diskman') return diskman.rpc(method, args);
    if (object === 'panel.samba' || object === 'panel.ksmbd') {
      const smbUsers = object === 'panel.ksmbd' ? kernelUsers : sambaUsers;
      if (!services[object === 'panel.ksmbd' ? 'ksmbd' : 'samba4']) return { error: 'missing' };
      if (method === 'status') return { custom: false };
      const canCreateLocal = catalog.some((p) => p.name === 'shadow-useradd' && p.installed);
      if (method === 'accounts') return { users: [...smbUsers].sort(), canCreateLocal };
      const name = args.name;
      if (!name || ['root', 'nobody'].includes(name)) return { error: 'name' };
      if (method !== 'remove' && !args.password) return { error: 'password' };
      if (method === 'add') {
        if (smbUsers.has(name)) return { error: 'exists' };
        if (!/^[a-z_][a-z0-9_.-]{0,31}$/.test(name)) return { error: 'name' };
        if (!smbIdentities.has(name) && !canCreateLocal) return { error: 'useradd' };
        smbUsers.add(name);
        smbIdentities.add(name);
      } else if (!smbUsers.has(name)) return { error: 'unknown' };
      else if (method === 'remove') smbUsers.delete(name);
      else if (method !== 'password') bad(3);
      return { ok: true };
    }
    if (object === 'network' && method === 'get_proto_handlers') {
      const protocols = ['static', 'dhcp', 'dhcpv6', 'ppp', 'pppoe', 'none'];
      if (catalog.some((p) => p.name === 'wireguard-tools' && p.installed)) protocols.push('wireguard');
      return Object.fromEntries(protocols.map((p) => [p, {}]));
    }
    if (object === 'system' && method === 'reboot') {
      restart();
      return {};
    }
    if (object === 'system' && method === 'validate_firmware_image')
      return {
        valid: validFirmware(blobs.get(args.path)),
        forceable: false,
        allow_backup: true,
        tests: {},
      };
    if (object === 'rpc-sys' && ['password_set', 'password_set_async'].includes(method))
      return { result: args.user === 'root' && Boolean(args.password) };
    if (object === 'network.wireless' && method === 'status')
      return Object.fromEntries(
        wireless().map(({ radio, up, interfaces }) => [
          radio['.name'],
          { up, interfaces: interfaces.map(({ ifname, section }) => ({ ifname, section })) },
        ]),
      );
    if (object.startsWith('network.interface.') && ['up', 'down'].includes(method)) {
      const name = object.slice('network.interface.'.length);
      if (!configs.network.some((r) => r['.name'] === name)) bad(4);
      if (method === 'up') offline.delete(name);
      else offline.add(name);
      return {};
    }
    if (object.startsWith('hostapd.') && method === 'del_client') {
      disconnected.add(String(args.addr).toUpperCase());
      return {};
    }
    if (object === 'dhcp' && method === 'ipv6leases')
      return {
        device: {
          'br-lan': {
            leases: arp()
              .slice(0, 3)
              .map((c, i) => ({
                hostname: c.name,
                duid: '00010001' + c.mac.replaceAll(':', ''),
                ip6addrs: [{ address: 'fd12:3456:789a::' + (20 + i), preferred: 1800, valid: 3600 }],
                valid: 3600,
              })),
          },
        },
      };
    if (object === 'iwinfo') {
      const i = radios(args);
      if (i < 0) bad(4);
      const channels = i
        ? [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 149, 153, 157, 161, 165]
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
      if (method === 'freqlist')
        return {
          results: channels.map((channel) => ({
            channel,
            mhz: (i ? 5000 : 2407) + channel * 5,
            restricted: false,
          })),
        };
      if (method === 'txpowerlist')
        return { results: [5, 10, 15, 20].map((dbm) => ({ dbm, mw: Math.round(10 ** (dbm / 10)) })) };
      if (method === 'countrylist')
        return {
          results: ['TW', 'US', 'JP', 'DE'].map((cc, j) => ({
            cc,
            iso3166: cc,
            country: ['Taiwan', 'United States', 'Japan', 'Germany'][j],
          })),
        };
      if (method === 'scan') {
        // A believable neighbourhood: shared SSIDs, look-alike router names, hidden and wide
        // networks (HT 40 MHz is channel_width 2040; VHT gives centres, 160 MHz the 802.11-2016 way).
        const ht = (side) => ({ primary_channel: 0, secondary_channel_offset: side, channel_width: 2040 });
        const vht = (channel_width, center_freq_1, center_freq_2 = 0) => ({ channel_width, center_freq_1, center_freq_2 });
        const near = i
          ? [
              ['Studio-5G', 36, -54, ht('above'), vht(80, 42)],
              ['TP-LINK_5G_3C1E', 44, -67, ht('above'), vht(40, 0)],
              ['ChinaNet-7F2A-5G', 157, -71, ht('below'), vht(80, 155)],
              ['Office-5G', 100, -79, ht('above'), vht(80, 106, 114)],
              ['Guest-5G', 161, -63],
              ['', 64, -86],
            ]
          : [
              ['Studio', 1, -47],
              ['Studio', 1, -66],
              ['ChinaNet-7F2A', 1, -72],
              ['TP-LINK_3C1E', 6, -58, ht('above')],
              ['TP-LINK_3C1F', 6, -77],
              ['Home', 9, -69, ht('below')],
              ['Guest', 11, -61],
              ['', 11, -83],
              ['Office', 3, -88],
            ];
        return {
          results: near.map(([ssid, channel, signal, ht_operation, vht_operation], k) => ({
            ...(ssid && { ssid }),
            bssid: '02:00:00:1' + i + ':00:' + String(k).padStart(2, '0'),
            mode: 'Master',
            band: i ? '5GHz' : '2.4GHz',
            channel,
            mhz: (i ? 5000 : 2407) + channel * 5,
            signal,
            quality: Math.max(0, Math.min(70, signal + 110)),
            quality_max: 70,
            ...(ht_operation && { ht_operation }),
            ...(vht_operation && { vht_operation }),
            encryption: ssid === 'Guest' ? { enabled: false } : { enabled: true, wpa: [2], authentication: ['psk'], ciphers: ['ccmp'] },
          })),
        };
      }
    }
    bad(3);
  }
  function read(path) {
    if (path === '/usr/lib/sqm/piece_of_cake.qos.help') return 'CAKE with a single best-effort tin.';
    if (path === '/usr/lib/sqm/simple.qos.help') return 'Three-band shaping with a fair queue.';
    if (path === '/proc/mounts') return systemMounts + diskman.mountRows()
      .map(d => d.path + ' ' + d.mount.replaceAll(' ', '\\040') + ' ' + d.fs_type + ' rw,relatime 0 0\n').join('');
    if (path === '/proc/net/route')
      return 'Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\npppoe-wan 00000000 01004064 0003 0 0 0 00000000 0 0 0\nbr-lan 0001A8C0 00000000 0001 0 0 0 00FFFFFF 0 0 0\n';
    if (path === '/proc/net/ipv6_route')
      return (
        '0'.repeat(32) +
        ' 00 ' +
        '0'.repeat(32) +
        ' 00 ' +
        '0'.repeat(32) +
        ' 00000100 00000001 00000000 00000001 wan6\n'
      );
    if (path === '/proc/net/nf_conntrack')
      return arp()
        .map(
          (c, i) =>
            'ipv4 2 ' +
            (i % 2 ? 'udp 17 48' : 'tcp 6 431999 ESTABLISHED') +
            ' src=' +
            c.ip +
            ' dst=192.0.2.1 sport=52349 dport=443 packets=8 bytes=1296 src=192.0.2.1 dst=' +
            c.ip +
            ' sport=443 dport=52349 [ASSURED] use=1',
        )
        .join('\n');
    if (path === '/tmp/hosts/odhcpd')
      return arp()
        .slice(0, 3)
        .map((c, i) => 'fd12:3456:789a::' + (i + 20) + ' ' + c.name)
        .join('\n');
    if (/^\/sys\/class\/leds\/(green:wan|green:lan)\/trigger$/.test(path))
      return 'none timer heartbeat [netdev] default-on';
    if (path === '/etc/apk/repositories.d/distfeeds.list')
      return 'https://downloads.openwrt.org/releases/25.12.6/packages/\n';
    if (path === '/etc/dropbear/authorized_keys') return '';
    bad(4);
  }
  const validFirmware = (buf) =>
    Boolean(buf && buf.length > 16 && buf.subarray(0, 15).toString() === 'OPENWRT-MOCK-FW');
  function command(path, args) {
    const [action, ...rest] = args;
    const utilityResult = utility.command(path, args);
    if (utilityResult) return utilityResult;
    switch (path) {
      case '/usr/libexec/luci-turboacc-status': {
        const defaults = configs.firewall.find(row=>row['.type']==='defaults');
        return ok(JSON.stringify({nat_mode:({'1':'fullcone','2':'nat1'})[defaults?.fullcone] || 'disabled',
          tcp_cca:defaults?.tcpcca || 'cubic',hnat_available:false,ecm_available:false}));
      }
      case '/usr/libexec/openwrt-panel-frp-config':return plugins.frpMode(args[0], args[1]);
      case '/usr/libexec/openwrt-panel-ops': return plugins.exec(args);
      case '/usr/libexec/openwrt-panel-assets': return plugins.assets(args);
      case '/usr/libexec/openwrt-panel-docker': return docker(args);
      case '/usr/sbin/dnsmasq':
        return action === '--version'
          ? ok('Compile time options: IPv6 DHCP DHCPv6 DNSSEC nftset')
          : error('unsupported option');
      case '/usr/sbin/hostapd':
      case '/usr/sbin/wpa_supplicant':
        return ['-vsae', '-vowe', '-veap', '-vmesh', '-v11r'].includes(action)
          ? ok()
          : error('feature unavailable');
      case '/bin/tar':
        try {
          unpackArchive(blobs.get(args.at(-1)));
          return ok('etc/openwrt-panel-simulator.json\n');
        } catch {
          return error('invalid backup archive');
        }
      case '/usr/libexec/openwrt-panel-apk': {
        if (action === 'catalog') {
          const filtered = catalog.filter((p) => rest[0] === 'available' || p.installed);
          const rows = filtered.map((p) => ({
            ...p,
            'installed-size': p.size,
            description: 'OpenWrt package: ' + p.name,
            depends: p.name.startsWith('kmod-') ? ['kernel'] : ['libc'],
          }));
          blobs.set('/tmp/openwrt-panel-' + rest[0] + '.json', Buffer.from(JSON.stringify(rows)));
          return ok();
        }
        if (action === 'updates')
          return ok(
            catalog
              .filter((p, i) => p.installed && i % 17 === 0 && p.version !== '2.0.0-r1')
              .map((p) => p.name + '-' + p.version + ' < 2.0.0-r1')
              .join('\n'),
          );
        if (action === 'update') return ok('OK: ' + catalog.length + ' packages available');
        const [operation, name] = rest;
        if (!['preview', 'apply'].includes(action) || !['add', 'del', 'upgrade'].includes(operation))
          return error('unsupported package operation');
        let found = catalog.find((p) => p.name === name);
        if (!found && name?.endsWith('.apk') && blobs.has(name)) {
          const uploaded = blobs.get(name);
          if (!uploaded.subarray(0, 3).equals(Buffer.from('ADB'))) return error('invalid APK package');
          found = {
            name: 'uploaded-' + digest(uploaded).slice(0, 8),
            version: '1.0-r1',
            size: uploaded.length,
            installed: false,
          };
          if (action === 'apply') catalog.push(found);
        }
        if (!found) return error('package not found');
        if (action === 'apply') {
          found.installed = operation !== 'del';
          syncPlugin(found.name, found.installed);
          if (operation === 'upgrade') found.version = '2.0.0-r1';
        }
        const extra = operation === 'add' && found.name === 'flent' ? flentDependencies : [];
        if (action === 'apply') {
          for (const dep of catalog.filter((p) => extra.includes(p.name))) dep.installed = true;
        }
        return ok((action === 'preview' ? 'Simulate ' : 'OK: ') + operation + ' ' + [found.name, ...extra].join(' '));
      }
      case '/usr/libexec/openwrt-panel-service': {
        if (action==='choices' && rest[0]==='sqm-devices') return ok('br-lan\neth0\npppoe-wan');
        // One standalone tool and one missing source-only tool exercise both discovery paths.
        if (action === 'sqm-active') return ok(services.sqm?.running ? configs.sqm.filter(row => row.enabled === '1').map(row => row.interface).join('\n') : '');
        const menu = {'sqm-scripts':['piece_of_cake.qos','layer_cake.qos','simple.qos'], 'sqm-qdiscs':['cake','fq_codel'], 'mwan-track':['ping','arping']};
        if (action === 'choices' && menu[rest[0]]) return ok(menu[rest[0]].join('\n'));
        if(action==='choices') return ok(rest[0]==='banip'?'{"firehol1":{"descr":"FireHOL"},"spamhaus":{"descr":"Spamhaus"}}':rest[0]==='countries'?'tw\tAPNIC\tTaiwan\nus\tARIN\tUnited States':'cloudflare.com-v4\ndyndns.org');
        if(action==='console-address') return ok(({lucky:16601,adguardhome:3000,frpc:7400,frps:7500}[rest[0]]||7681)+'\nhttp\n/');
        if (action === 'source-tools') return ok('p0f\n');
        if (action === 'p0f-interfaces') return ok('1. br-lan\n2. wan\n');
        if (action === 'suricata-info') return error('suricata: not found');
        const packageName = { 'flent-tests': 'flent', 'flent-ping': 'flent', wireguard: 'wireguard-tools' }[action] || action;
        if (!catalog.some((p) => p.name === packageName && p.installed)) return error('package not installed');
        switch (action) {
          case 'tailscale':
            return services.tailscale?.running
              ? ok('100.64.0.1  openwrt  router  linux  -\n100.64.0.2  laptop  router  macOS  active\n')
              : error('tailscaled is stopped');
          case 'wireguard':
            return ok(configs.network.filter((r) => r.proto === 'wireguard' && !offline.has(r['.name'])).map((r) => r['.name']).join(' '));
          case 'flent-tests': return ok('Available tests:\n  ping · ICMP latency\n  tcp_download · TCP download\n  rrul · Realtime Response Under Load\n');
          case 'flent-ping': return rest.length === 1 && host(rest[0])
            ? ok('Ping to ' + rest[0] + '\nPing (ms) avg: 8.24  min: 7.90  max: 8.60\n') : error('invalid host');
          case 'wakeonlan':
            return rest.length === 1 && macaddr(rest[0]) ? ok('Sending magic packet to 255.255.255.255:9 with ' + rest[0]) : error('invalid MAC address');
          case 'iperf3':
            return rest.length === 2 && host(rest[0]) && port(rest[1]) && +rest[1] > 0
              ? ok('Connecting to host ' + rest[0] + ', port ' + rest[1] + '\n0.00-5.00 sec  552 MBytes  926 Mbits/sec  receiver\n')
              : error('invalid server');
          default: return error('unsupported service command');
        }
      }
      case '/etc/init.d/sysntpd':
        if (!['restart', 'enable'].includes(action)) return error('unsupported action');
        if (action === 'enable') services.sysntpd.enabled = true;
        else services.sysntpd.running = true;
        return ok();
      case '/bin/top':
      case '/usr/bin/top':
        return ok(
          'Mem: 191488K used, 332800K free\nCPU: 16% usr 2% sys 82% idle\n  PID  PPID USER     STAT   VSZ %VSZ %CPU COMMAND\n' +
            tasks
              .map((p) =>
                [p.PID, 1, p.USER, 'S', Math.round(p['%MEM'] * 5242), p['%MEM'], p['%CPU'], p.COMMAND].join(
                  ' ',
                ),
              )
              .join('\n'),
        );
      case '/bin/kill': {
        const i = tasks.findIndex((p) => p.PID === Number(rest[0]));
        if (i < 0 || !['-HUP', '-TERM', '-KILL', '-1', '-15', '-9'].includes(action))
          return error('process not found');
        if (action !== '-HUP' && action !== '-1') tasks.splice(i, 1);
        return ok();
      }
      case '/sbin/ip': {
        let rows = routes;
        if (args.includes('neigh'))
          rows = arp().map((c) => ({ dst: c.ip, dev: 'br-lan', lladdr: c.mac, state: ['REACHABLE'] }));
        if (args.includes('-6'))
          rows = args.includes('neigh')
            ? [{ dst: 'fe80::1', dev: 'wan6', lladdr: '02:00:00:00:00:01', state: ['STALE'] }]
            : [{ dst: 'default', gateway: 'fe80::1', dev: 'wan6', metric: 512 }];
        if (args.includes('neigh') && !args.includes('-j')) return ok(rows.map(r=>[r.dst,'dev',r.dev,'lladdr',r.lladdr,r.state[0]].join(' ')).join('\n'));
        return ok(JSON.stringify(rows));
      }
      case '/usr/sbin/nft': {
        if (args.includes('reset')) countersReset = true;
        const state = structuredClone(firewall);
        if (countersReset)
          for (const item of state.nftables) {
            const counter = item.rule?.expr[0].counter;
            if (counter) {
              counter.bytes = 0;
              counter.packets = 0;
            }
          }
        return ok(JSON.stringify(state));
      }
      case '/bin/ping':
      case '/usr/libexec/openwrt-panel-diagnose':
        if (path.endsWith('diagnose')) {
          if (action?.startsWith('mtr-')) return mtr(args);
          const target = {
            ping4: '/bin/ping',
            ping6: '/bin/ping6',
            trace4: '/usr/bin/traceroute',
            trace6: '/usr/bin/traceroute6',
            dns: '/usr/bin/nslookup',
          }[action];
          return target ? command(target, rest) : error('unsupported probe');
        }
      case '/bin/ping6':
        return ok(
          'PING ' +
            args.at(-1) +
            ' (192.0.2.1): 56 data bytes\n64 bytes from 192.0.2.1: seq=0 ttl=56 time=8.21 ms\n5 packets transmitted, 5 packets received, 0% packet loss\n',
        );
      case '/usr/bin/traceroute':
      case '/usr/bin/traceroute6':
        return ok('traceroute to ' + args.at(-1) + '\n 1  100.64.0.1  2.1 ms\n 2  192.0.2.1  8.2 ms\n');
      case '/usr/bin/nslookup':
        return ok('Server: 192.168.1.1\nName: ' + args.at(-1) + '\nAddress: 192.0.2.1\n');
      case '/sbin/block':
        if (action === 'mount') {
          if (!diskman.mountRows().some(d => d.path === '/dev/sda1'))
            diskman.rpc('mount_device', { device: '/dev/sda1', target: '/mnt/data' });
          return ok();
        }
        if (action === 'detect')
          return ok(
            "config global\n option auto_mount '1'\nconfig mount\n option target '/mnt/data'\n option device '/dev/sda1'\n option enabled '1'\n",
          );
        return ok(diskman.rpc('get_disk_info').disks.flatMap(d => d.partitions)
          .filter(p => p.fs_type !== 'unknown')
          .map(p => p.path + ': ' + (p.path === '/dev/sda1' ? 'UUID="8ec60481-9ffd-42c1-a020-68e17cbce244" ' : '')
            + 'TYPE="' + p.fs_type + '"' + (p.mount ? ' MOUNT="' + p.mount + '"' : '')).join('\n'));
      case '/usr/libexec/openwrt-panel-mount':
      case '/bin/umount':
        {
          const d = diskman.mountRows().find(disk => disk.mount === args.at(-1));
          if (!d) return error('not a removable mount');
          const result = diskman.rpc('umount_device', { device: d.path });
          return result.code === 0 ? ok() : error(result.error);
        }
      case '/usr/bin/apk': {
        if (['list', 'info', 'search'].includes(action))
          return ok(
            catalog
              .filter((p) => !args.includes('--installed') || p.installed)
              .map((p) => p.name + '-' + p.version + ' ' + (p.installed ? '[installed]' : ''))
              .join('\n'),
          );
        if (action === 'update') return ok('OK: ' + catalog.length + ' packages available');
        const item = catalog.find((p) => p.name === args.at(-1));
        if (!item || !['add', 'del', 'upgrade', 'fix'].includes(action)) return error('package not found');
        if (!args.includes('--simulate') && !args.includes('-s')) {
          item.installed = action !== 'del';
          syncPlugin(item.name, item.installed);
          if (action === 'upgrade') item.version = '2.0.0-r1';
        }
        return ok('OK: ' + item.name);
      }
      case '/usr/bin/sha256sum':
      case '/bin/sha256sum': {
        const f = blobs.get(args.at(-1));
        return f ? ok(digest(f) + '  ' + args.at(-1) + '\n') : error('file not found');
      }
      case '/sbin/firstboot':
        reset();
        return ok();
      case '/sbin/reboot':
        restart();
        return ok();
      case '/usr/libexec/openwrt-panel-restore-backup':
        return command('/sbin/sysupgrade', ['--restore-backup', args[0]]);
      case '/sbin/sysupgrade': {
        if (args.includes('--list-backup') || args.includes('-l'))
          return ok(
            Object.keys(configs)
              .map((k) => '/etc/config/' + k)
              .join('\n'),
          );
        const f = blobs.get(args.at(-1));
        if (args.includes('-r') || args.includes('--restore-backup')) {
          try {
            const data = unpackArchive(f);
            for (const k of Object.keys(configs)) if (Array.isArray(data[k])) configs[k] = data[k];
            return ok();
          } catch {
            return error('invalid simulator backup');
          }
        }
        if (!validFirmware(f)) return error('invalid simulator firmware');
        if (!args.includes('-T') && !args.includes('--test')) restart();
        return ok();
      }
      default:
        bad(4);
    }
  }
  return {
    rpc,
    read,
    command,
    wireless,
    online: (name) => !offline.has(name),
    installed: (names) => catalog.some(pkg => names.includes(pkg.name) && pkg.installed),
    syncTunnels: (before, after) => {
      const previous = new Set(before?.filter(row => row.proto === 'wireguard').map(row => row['.name']));
      for (const row of after || []) if (row.proto === 'wireguard' && !previous.has(row['.name'])) {
        if (row.auto === '0') offline.add(row['.name']);
        else offline.delete(row['.name']);
      }
    },
    connected: (mac) => !disconnected.has(mac),
    list: (path) => utility.list(path) ?? bad(4),
    binaryStat: utility.stat,
    syncConfigFiles,
    removeBlob(path) {
      if (!utility.remove(path)) return false;
      const name = uciPackageName(path);
      if (name) delete configs[name];
      return true;
    },
    historyTexts() {
      syncConfigFiles();
      return Object.fromEntries([...files, ...blobs].filter(([path]) => isHistoryPath(path)));
    },
    readBlob: (path) => blobs.get(path)?.toString(),
    writeText(path, data) {
      readConfigWrite(path, data);
      if (ArrayBuffer.isView(data)) {
        files.delete(path);
        blobs.set(path, Buffer.from(data));
      } else {
        blobs.delete(path);
        files.set(path, data);
      }
    },
    transfer: (action, fields) => {
      syncConfigFiles();
      if (action === 'backup') return { body: backupArchive(configs), type: 'application/gzip' };
      const path = fields.filename;
      if (action === 'upload') {
        if (!utility.canUpload(path) || !Buffer.isBuffer(fields.filedata)) bad(2);
        utility.upload(path, fields.filedata, fields.filemode);
        readConfigWrite(path, fields.filedata);
        return {
          body: JSON.stringify({ size: fields.filedata.length, sha256sum: digest(fields.filedata) }),
          type: 'application/json',
        };
      }
      if (action === 'download') {
        const data = blobs.get(fields.path) ?? files.get(fields.path) ?? read(fields.path);
        return { body: Buffer.from(data), type: 'application/octet-stream' };
      }
      bad(4);
    },
  };
}
