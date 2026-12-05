import { randomBytes } from 'node:crypto';
import { statisticsSimulator } from './statistics.js';
import { createDevice } from './device.js';
import { mockHistory, seedDemoRouter } from './history.js';
import { initialConfig, clients, processes, logLines } from './fixtures.js';
import { hardwareProfile } from './hardware.js';
import { createOverviewMock } from './overview.js';
import { createGuardMock } from './serviceGuard.js';

const fail = (code) => {
  throw Object.assign(new Error('Mock ubus status ' + code), { code });
};
const copy = structuredClone;
const indexRows = (rows) => rows.map((row, i) => ({ ...row, '.index': i }));
const values = (rows) => Object.fromEntries(indexRows(rows).map((row) => [row['.name'], row]));
const executables = new Set([
  '/sbin/block',
  '/usr/sbin/nft',
  '/usr/libexec/ip-full',
  '/usr/sbin/dropbear',
  '/usr/sbin/uhttpd',
  '/usr/sbin/odhcpd',
  '/usr/sbin/dnsmasq',
  '/usr/bin/apk',
  '/usr/sbin/hostapd',
  '/usr/sbin/wpa_supplicant',
  '/sys/class/zram-control',
]);

export function createRouter({ now = Date.now, legacySwitch = false, legacyHistory = false, legacyServices = false, demoHistory = false, historyAccess, serviceAccess, hw = hardwareProfile('') } = {}) {
  const telemetryHistory = statisticsSimulator(now);
  const makeConfig = () => {
    const c = Object.assign(Object.create(null), initialConfig());
    if (legacySwitch)
      c.network.push(
        { '.name': 'switch0', '.type': 'switch', name: 'switch0', enable_vlan: '1' },
        {
          '.name': 'cfg080001',
          '.type': 'switch_vlan',
          '.anonymous': true,
          device: 'switch0',
          vlan: '1',
          vid: '1',
          ports: '0t 1 2 3 4',
        },
      );
    hw.config(c);
    return c;
  };
  const configs = makeConfig();
  const sessions = new Map();
  const files = new Map([
    ['/etc/rc.local', '#!/bin/sh\n\nexit 0\n'],
    ['/etc/crontabs/root', ''],
    ['/etc/sysupgrade.conf', ''],
  ]);
  const services = Object.fromEntries(
    ['network', 'sysntpd', 'rpcd', 'uhttpd', 'dropbear', 'cron', 'firewall', 'dnsmasq', 'odhcpd', 'umdns'].map((name, i) => [
      name,
      { start: 20 + i, enabled: true, running: true },
    ]),
  );
  let boot = now() - 3 * 86400000;
  let clockOffset = 0,
    next = 128,
    pending,
    offlineUntil = 0;
  let history, seedHistory = demoHistory, trackLegacy = legacyHistory;
  const restart = () => {
    boot = now() + 2000;
    offlineUntil = boot;
    sessions.clear();
  };
  const seconds = () => Math.floor((now() + clockOffset) / 1000);
  const device = createDevice({
    configs,
    files,
    services,
    seconds: () => seconds(),
    restart,
    reset: () => {
      for (const name of Object.keys(configs)) delete configs[name];
      Object.assign(configs, makeConfig());
      for (const path of Object.keys(device.historyTexts())) {
        if (!Object.hasOwn(initialTexts, path)) device.removeBlob(path);
      }
      for (const [path, content] of Object.entries(initialTexts)) device.writeText(path, content);
      history = null;
      seedHistory = false;
      trackLegacy = false;
      pending = null;
      restart();
    },
  });
  const initialTexts = device.historyTexts();
  const overview = createOverviewMock({ hw, configs, services, device, uptime: () => (now() - boot) / 1000, seconds });
  if (demoHistory) seedDemoRouter(configs, device);
  const records = () => history ||= mockHistory({
    configs, device, now, legacy: trackLegacy, demo: seedHistory,
    native: (method, args, { s, sid, mode }) => uci(method, args, s, sid, mode),
  });
  const guard = createGuardMock({ configs, services, device, history: records, now,
    native: (method, args, {s, sid, mode}) => uci(method, args, s, sid, mode) });
  function reloadConfiguredServices(changed) {
    for (const [config,unit] of [['upnpd','miniupnpd'],['mosdns','mosdns']]) {
      if (Object.hasOwn(changed,config) && services[unit]?.running)
        services[unit].running = configs[config].find(row=>row['.name']==='config')?.enabled==='1';
    }
  }
  function rollback() {
    if (!pending) return;
    if (pending.original.network) device.syncTunnels(configs.network, pending.original.network);
    for (const [name, rows] of Object.entries(pending.original)) {
      if (rows == null) delete configs[name];
      else configs[name] = rows;
    }
    for (const [path, data] of Object.entries(pending.originalFiles)) device.writeText(path, data);
    reloadConfiguredServices(pending.original);
    // rpcd restores the initiator's staged delta as well as the committed files.
    const owner = sessions.get(pending.sid);
    if (owner) {
      owner.staged = pending.edited;
      owner.changes = pending.changes;
    }
    pending = null;
  }
  function uci(method, args, s, sid, mode) {
    const { config, section, option, type } = args;
    const source = s.staged[config] || configs[config];
    if (method === 'changes') return { changes: config ? s.changes[config] || [] : s.changes };
    if (method === 'revert') {
      delete s.staged[config];
      delete s.changes[config];
      return {};
    }
    if (method === 'apply') {
      if (pending || args.rollback !== true) fail(6);
      const keys = Object.keys(s.staged);
      if (!keys.length) fail(5);
      const filesBefore = device.historyTexts();
      pending = {
        sid,
        original: Object.fromEntries(keys.map((k) => [k, configs[k]])),
        originalFiles: Object.fromEntries(keys.map(k => '/etc/config/' + k).filter(p => Object.hasOwn(filesBefore, p)).map(p => [p, filesBefore[p]])),
        edited: s.staged,
        changes: s.changes,
        ready: now() + 2000,
        deadline: now() + args.timeout * 1000,
        mode,
      };
      if (s.staged.network) device.syncTunnels(configs.network, s.staged.network);
      Object.assign(configs, s.staged);
      reloadConfiguredServices(s.staged);
      s.staged = {};
      s.changes = {};
      return {};
    }
    if (method === 'confirm' || method === 'rollback') {
      if (!pending) fail(5);
      if (pending.sid !== sid) fail(6);
      if (method === 'rollback') rollback();
      else {
        if (now() < pending.ready || pending.mode === 'rollback') fail(6);
        pending = null;
      }
      return {};
    }
    if (!Array.isArray(source)) fail(4);
    if (method === 'get') {
      if (!section) return { values: values(type ? source.filter((r) => r['.type'] === type) : source) };
      const row = values(source)[section];
      if (!row || (option && !(option in row))) fail(4);
      return option ? { value: row[option] } : { values: row };
    }
    if (pending) fail(6);
    const rows = (s.staged[config] ||= copy(source));
    const changes = (s.changes[config] ||= []);
    const recordValues = (name, values) => {
      for (const [key, value] of Object.entries(values || {})) {
        if (Array.isArray(value)) changes.push(...value.map((v) => ['list-add', name, key, v]));
        else changes.push(['set', name, key, value]);
      }
    };
    const index = rows.findIndex((r) => r['.name'] === section);
    if (method === 'add') {
      const name = args.name || 'cfg' + (++next).toString(16).padStart(6, '0');
      if (rows.some((row) => row['.name'] === name)) fail(2);
      rows.push({ ...args.values, '.type': type, '.name': name, '.anonymous': !args.name });
      changes.push(['add', name, type]);
      recordValues(name, args.values);
      return { section: name };
    }
    if (method === 'order') {
      if (
        args.sections.length !== rows.length ||
        new Set(args.sections).size !== rows.length ||
        args.sections.some((k) => !rows.some((r) => r['.name'] === k))
      )
        fail(2);
      changes.push(...args.sections.map((name, i) => ['order', name, i]));
      s.staged[config] = args.sections.map((name) => rows.find((r) => r['.name'] === name));
      return {};
    }
    if (index < 0) fail(4);
    if (method === 'set') {
      Object.assign(rows[index], args.values);
      recordValues(section, args.values);
    } else if (method === 'delete') {
      if (args.options || option)
        for (const k of args.options || [option]) {
          delete rows[index][k];
          changes.push(['remove', section, k]);
        }
      else {
        rows.splice(index, 1);
        changes.push(['remove', section]);
      }
    } else fail(3);
    return {};
  }
  function network() {
    return configs.network
      .filter((r) => r['.type'] === 'interface')
      .map((r) => overview.patchInterface(r, {
        interface: r['.name'],
        up: device.online(r['.name']),
        proto: r.proto,
        device: r.device,
        l3_device: r.proto === 'pppoe' ? 'pppoe-wan' : r.device,
        uptime: Math.floor((now() - boot) / 1000),
        'ipv4-address':
          r['.name'] === 'wan6' ? [] : [{ address: r.ipaddr || '100.64.18.47', mask: r.ipaddr ? 24 : 32 }],
        'ipv6-address': r['.name'] === 'wan6' ? [{ address: '2001:db8:10::1', mask: 64 }] : [],
        route: r['.name'] === 'wan' ? [{ target: '0.0.0.0', mask: 0, nexthop: '100.64.0.1' }] : [],
        'dns-server': r['.name'] === 'wan' ? ['1.1.1.1', '9.9.9.9'] : [],
      }));
  }
  function file(method, { path, data, command, params = [] }) {
    if (path === '/etc/config' || path?.startsWith('/etc/config/')) device.syncConfigFiles();
    if (method === 'stat') {
      if (legacySwitch && path === '/sbin/swconfig') return { path, type: 'file' };
      const binary = device.binaryStat(path);
      if (binary) return binary;
      if (!executables.has(path) && !files.has(path)) fail(4);
      return { path, type: 'file', mode: 33261, size: 4096, mtime: seconds() };
    }
    if (method === 'list') {
      if (path === '/sys/class/leds')
        return { entries: ['green:wan', 'green:lan'].map((name) => ({ name, type: 'link' })) };
      if (overview.denied(path)) fail(6);
      if (path === '/etc/init.d')
        return {
          entries: [...new Set(['boot', 'done', 'led', 'log', 'sysctl', 'sysfixtime', 'umount', 'urandom_seed', ...Object.keys(services)])]
            .sort()
            .map((name) => ({ name, type: 'file', size: 1024, mode: 33261, mtime: seconds() })),
        };
      return { entries: device.list(path) };
    }
    if (method === 'read') {
      if (path === '/tmp/dhcp.leases')
        return {
          data: clients.map((c) => [seconds() + 3600, c.mac, c.ip, c.name, '*'].join(' ')).join('\n'),
        };
      if (overview.denied(path)) fail(6);
      const own = overview.read(path);
      if (own !== undefined) return { data: own };
      if (path === '/proc/net/arp')
        return {
          data:
            'IP address HW type Flags HW address Mask Device\n' +
            clients.map((c) => c.ip + ' 0x1 0x2 ' + c.mac + ' * br-lan').join('\n'),
        };
      if (path === '/etc/board.json')
        return {
          data: JSON.stringify({
            ...hw.boardJson,
            ...(legacySwitch
              ? { switch: { switch0: { ports: [0, 1, 2, 3, 4, 5].map((num) => ({ num })) } } }
              : {}),
          }),
        };
      return { data: device.readBlob(path) ?? (files.has(path) ? files.get(path) : device.read(path)) };
    }
    if (method === 'write') {
      device.writeText(path, data);
      return {};
    }
    if (method === 'remove') {
      if (!device.removeBlob(path)) fail(4);
      return {};
    }
    if (method !== 'exec') fail(3);
    if (command === '/sbin/poweroff' && !params.length) { offlineUntil = Infinity; return {code:0}; }
    let stdout;
    if (legacySwitch && command === '/sbin/swconfig' && params.join(' ') === 'dev switch0 show')
      return {
        code: 0,
        stdout: [0, 1, 2, 3, 4, 5]
          .map(
            (p) =>
              'Port ' +
              p +
              ':\n  link: port:' +
              p +
              ' link:' +
              (p === 4 ? 'down' : 'up speed:1000baseT full-duplex'),
          )
          .join('\n'),
      };
    if (command === '/bin/date' && params.join(' ') === '+%s') stdout = String(seconds());
    else if (command === '/bin/date' && params[0] === '-s' && /^@\d+$/.test(params[1])) {
      clockOffset = Number(params[1].slice(1)) * 1000 - now();
      stdout = String(seconds());
    } else if (command.endsWith('/df'))
      stdout =
        'Filesystem 1K-blocks Used Available Use% Mounted on\n/dev/root 131072 41984 89088 32% /\ntmpfs 262144 1024 261120 1% /tmp\n';
    else if (command.endsWith('/logread') || command.endsWith('/dmesg')) stdout = logLines.join('\n');
    else if (command.endsWith('/ps'))
      stdout = ['PID USER COMMAND', ...processes.map((p) => [p.PID, p.USER, p.COMMAND].join(' '))].join(
        '\n',
      );
    else return device.command(command, params);
    return { code: 0, stdout: stdout + '\n', stderr: '' };
  }
  function dispatch([sid, object, method, args], mode) {
    if (now() < offlineUntil) fail(10);
    if (pending && now() >= pending.deadline) rollback();
    if (sid === '0'.repeat(32) && object === 'session' && method === 'access')
      return { access: args.function === 'login' };
    if (object === 'session' && method === 'login') {
      if (!args.username || args.password === 'wrong') fail(6);
      const owner = pending && sessions.get(pending.sid);
      const key =
        owner?.username === args.username && owner.until > now()
          ? pending.sid
          : randomBytes(16).toString('hex');
      const ttl = mode === 'expire' ? 60 : 3600;
      sessions.set(key, {
        username: args.username,
        staged: key === pending?.sid ? owner.staged : {},
        changes: key === pending?.sid ? owner.changes : {},
        until: now() + ttl * 1000,
        ttl,
        fixed: mode === 'expire',
      });
      return { ubus_rpc_session: key, timeout: ttl, expires: ttl, data: { username: args.username } };
    }
    const s = sessions.get(sid);
    if (!s || s.until <= now()) {
      sessions.delete(sid);
      fail(-32002);
    }
    if (!s.fixed) s.until = now() + s.ttl * 1000;
    if (object === 'session' && method === 'access') return { access: overview.access(args) };
    if (object === 'session' && method === 'destroy') {
      sessions.delete(sid);
      return {};
    }
    if (object === 'panel.services') {
      if (legacyServices) fail(4);
      if (serviceAccess && !serviceAccess(s.username, method) || s.username === 'readonly' && method === 'apply') fail(6);
      return guard.rpc(method, args, {s, sid, mode});
    }
    if (object === 'panel.history') {
      if (historyAccess && !historyAccess(s.username, method)) fail(6);
      if (!legacyServices && ((method === 'record' && args.phase === 'apply') || (method === 'restore' && args.phase === 'begin'))) {
        const request = method === 'record' ? { service:'uci',action:'apply',configs:Object.keys(s.staged) }
          : { service:'history',action:'restore',id:args.id,path:args.path || '',expected:args.expected };
        const result = guard.checkHook(request,args,{s,sid,mode});
        if (result.error) return result;
      }
      return records().rpc(method, args, { s, sid, mode });
    }
    if (object === 'uci') return uci(method, args, s, sid, mode);
    if (object === 'file') {
      if (!legacyServices && method === 'exec') {
        const reason = guard.directCommand(args.command,args.params || [],{s,sid,mode});
        if (reason) return {code:3,stdout:'',stderr:reason};
      }
      return file(method, args);
    }
    if (object === 'panel.statistics') return telemetryHistory(method, args);
    if (object === 'rc' && method === 'list')
      return args.name ? (services[args.name] ? { [args.name]: services[args.name] } : {}) : services;
    if (object === 'rc' && method === 'init') {
      const service = services[args.name];
      if (!service) fail(4);
      if (!legacyServices && guard.direct({service:args.name,action:args.action},{s,sid,mode}))
        return {result:false};
      if (['enable', 'disable'].includes(args.action)) service.enabled = args.action === 'enable';
      else service.running = args.action !== 'stop';
      return { result: true };
    }
    if (object === 'system' && method === 'board') return overview.board();
    if (object === 'system' && method === 'info') return overview.info();
    if (object === 'network.rrdns' && method === 'lookup') return Object.fromEntries(clients.filter(c=>args.addrs?.includes(c.ip)).map(c=>[c.ip,c.name+'.lan']));
    if (object === 'network.interface' && method === 'dump') return { interface: network() };
    if (object === 'network.device' && method === 'status') return overview.devices(args.name);
    if (object === 'iwinfo') {
      const radios = device.wireless();
      if (method === 'devices')
        return { devices: radios.flatMap((r) => r.interfaces.map((n) => n.ifname)) };
      const radio = radios.find((r) => r.interfaces.some((n) => n.ifname === args.device));
      const net = radio?.interfaces.find((n) => n.ifname === args.device);
      if (net && method === 'info') {
        const r = radio.radio,
          channel = Number(r.channel) || (r.band === '2g' ? 6 : 36);
        return {
          phy: 'phy' + radio.i,
          ssid: net.row.ssid,
          channel,
          frequency:
            r.band === '2g'
              ? channel === 14
                ? 2484
                : 2407 + channel * 5
              : r.band === '6g'
                ? 5950 + channel * 5
                : 5000 + channel * 5,
          htmode: r.htmode,
          // Centre of the whole channel: wide channels sit in fixed blocks from 36 (or 149).
          center_chan1: (() => {
            const width = Number(String(r.htmode).match(/\d+$/)?.[0]) || 20,
              span = width / 5;
            if (r.band === '2g') return width >= 40 ? channel + (channel <= 7 ? 2 : -2) : channel;
            const from = channel >= 149 ? 149 : 36;
            return from + Math.floor((channel - from) / span) * span + (span - 4) / 2;
          })(),
          htmodes:
            r.band === '2g'
              ? ['HT20', 'HT40', 'HE20', 'HE40']
              : ['VHT20', 'VHT40', 'VHT80', 'HE20', 'HE40', 'HE80'],
          mode: net.row.mode === 'sta' ? 'Client' : 'Master',
          country: r.country,
          txpower: Number(r.txpower || 20),
          hardware: { name: hw.wifiChip },
          signal: -51,
          noise: -95,
          bitrate: radio.i ? 866700 : 144400,
        };
      }
      if (net && method === 'assoclist')
        return {
          results: clients
            .filter(
              (c) =>
                net.section === 'default_radio' + radio.i && c.radio === radio.i && device.connected(c.mac),
            )
            .map((c) => ({
              mac: c.mac,
              signal: c.signal,
              connected_time: 300,
              rx: { rate: 144000 },
              tx: { rate: 288000 },
            })),
        };
    }
    if (object === 'log' && method === 'read')
      return {
        log: [
          ...overview.logs().map(({ priority, ago, msg }) => ({ msg, priority, time: now() - ago * 1000, source: priority < 8 ? 0 : 1 })),
          ...logLines.map((msg) => ({ msg, priority: 30, time: 0, source: 1 })),
        ]
          .map((entry, i, list) => ({ ...entry, time: entry.time || now() - (list.length - i) * 1000 }))
          .sort((a, b) => a.time - b.time)
          .map((entry, id) => ({ id, ...entry })),
      };
    const own = overview.rpc(object, method, args);
    if (own !== undefined) return own;
    return device.rpc(object, method, args);
  }
  const handleBody = (body, mode) => {
    const handle = (r) => {
      try {
        if (r?.method !== 'call' || !Array.isArray(r.params) || r.params.length !== 4) fail(2);
        return { jsonrpc: '2.0', id: r.id, result: [0, copy(dispatch(r.params, mode))] };
      } catch (e) {
        return e.code === -32002 || e.code === -32000
          ? { jsonrpc: '2.0', id: r.id, error: { code: e.code, message: e.code === -32000 ? 'Object not found' : 'Access denied' } }
          : { jsonrpc: '2.0', id: r?.id, result: [Number.isInteger(e.code) ? e.code : 9] };
      }
    };
    return Array.isArray(body) ? body.map(handle) : handle(body);
  };
  handleBody.transfer = (action, fields) => {
    dispatch([fields.sessionid, 'session', 'access', {}]);
    if (action === 'download' && fields.path?.startsWith('/tmp/openwrt-panel-history-export/'))
      return records().download(fields.path, fields.sessionid);
    return device.transfer(action, fields);
  };
  return handleBody;
}
