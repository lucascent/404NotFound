import { createHash } from 'node:crypto';
import { clients } from './fixtures.js';

const success = (value = '') => ({
  code: 0,
  stdout: typeof value === 'string' ? value : JSON.stringify(value),
  stderr: '',
});
const failure = (reason) => ({ code: 1, stdout: '', stderr: reason });
export function createUtilityMock({ files, blobs, configs, services, seconds }) {
  const directories = new Set([
    '/',
    '/tmp',
    '/mnt',
    '/mnt/data',
    '/etc/config',
    '/etc/cloudflared',
    '/etc/ksmbd',
    '/etc/apk/keys',
    '/var/log',
  ]);
  for (const [name, contents] of [
    ['/etc/cloudflared/config.yml', 'ingress:\n  - service: http_status:404\n'],
    [
      '/etc/ksmbd/ksmbd.conf.template',
      '[global]\n\tworkgroup = |WORKGROUP|\n\tserver string = |DESCRIPTION|\n',
    ],
    [
      '/var/log/cloudflared.log',
      JSON.stringify({ time: '2026-12-01T12:00:00Z', level: 'info', message: 'Connector ready' }) + '\n',
    ],
    ['/mnt/data/.keep', ''],
  ])
    files.set(name, contents);
  const modes = new Map(),
    mtimes = new Map();
  const parent = (path) => path.slice(0, path.lastIndexOf('/')) || '/';
  const paths = () => new Set([...directories, ...files.keys(), ...blobs.keys()]);
  const directory = (path) => directories.has(path) || [...paths()].some((p) => p.startsWith(path + '/'));
  const valid = (path) =>
    typeof path === 'string' &&
    /^\/[^/\0]+(?:\/[^/\0]+)*$/.test(path) &&
    !path.split('/').some((s) => s === '.' || s === '..');
  const stat = (path) => {
    if (directory(path))
      return { path, type: 'directory', size: 0, mode: 0o40755, mtime: mtimes.get(path) || seconds() };
    if (!files.has(path) && !blobs.has(path)) return null;
    return {
      path,
      type: 'file',
      size: blobs.get(path)?.length ?? Buffer.byteLength(files.get(path)),
      mode: 0o100000 | (modes.get(path) ?? 0o644),
      mtime: mtimes.get(path) || seconds(),
    };
  };
  const list = (path) => {
    if (!directory(path)) return null;
    const prefix = path === '/' ? '/' : path + '/';
    const names = new Set(
      [...paths()]
        .filter((p) => p !== path && p.startsWith(prefix))
        .map((p) => p.slice(prefix.length).split('/')[0]),
    );
    return [...names].map((name) => ({ name, ...stat(prefix + name) }));
  };
  function remove(path) {
    if (!valid(path) || !stat(path)) return false;
    for (const p of paths())
      if (p === path || p.startsWith(path + '/')) {
        files.delete(p);
        blobs.delete(p);
        directories.delete(p);
        modes.delete(p);
        mtimes.delete(p);
      }
    return true;
  }
  const groups = {
    wireguard: 'wireguard',
    openvpn_tun: 'ovpn tun',
    gre_sit: 'ip_gre ip6_gre sit',
    vlan: 'ipvlan macvlan',
    qos: 'sch_cake sch_htb',
    alg: 'nf_nat_sip nf_conntrack_sip',
    crypto: 'cryptodev algif_hash',
    usb: 'usbcore usb-common usb-storage usbnet usbserial',
    ppp: 'pppoe pptp ppp_generic pppox ppp_async ppp_mppe',
  };
  const disabled = new Set();
  const revision = () =>
    createHash('sha256')
      .update([...disabled].sort().join(' '))
      .digest('hex');
  const periods = () => [
    ...new Set(
      [0, 1, 2].map((n) => {
        const d = new Date(seconds() * 1000);
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() - n);
        return d.toISOString().slice(0, 10);
      }),
    ),
  ];
  function command(path, args) {
    const [op, id, mode, expected] = args;
    if (path === '/usr/libexec/openwrt-panel-wizard-modules') {
      if (op === 'status')
        return success(
          [
            revision(),
            ...Object.entries(groups).map(([k, mods]) => [k, disabled.has(k) ? 'off' : 'on', mods].join(' ')),
          ].join('\n'),
        );
      if (
        op !== 'set' ||
        !Object.hasOwn(groups, id) ||
        !['on', 'off'].includes(mode) ||
        revision() !== expected
      )
        return failure('Settings changed');
      if (mode === 'off') disabled.add(id);
      else disabled.delete(id);
      return success();
    }
    if (path === '/usr/bin/lsblk')
      return success({
        blockdevices: [
          { name: 'sda', tran: 'sata', rota: true, rm: false, vendor: 'ATA', model: 'Data disk' },
          { name: 'nvme0n1', tran: 'nvme', rota: false, rm: false, model: 'System SSD' },
        ],
      });
    if (path === '/sbin/modinfo' && op === 'ksmbd')
      return success('filename: ksmbd.ko\nvermagic: 6.12.112 SMP');
    if (path === '/usr/sbin/ksmbd.mountd' && op === '-V') return success('ksmbd-tools version : 3.5.6');
    if (path === '/usr/sbin/https-dns-proxy' && op === '-V')
      return success('https-dns-proxy (libcurl, nghttp2)');
    if (path === '/usr/sbin/nlbw' && op === '-c')
      return id === 'list'
        ? success(periods().join('\n'))
        : id === 'commit'
          ? success()
          : failure('Invalid command');
    if (path !== '/usr/libexec/openwrt-panel-utility') return null;
    if (op === 'tunnels')
      return success([
        {
          id: '00000000-0000-4000-a000-000000000001',
          name: 'home',
          created_at: '2026-10-20T12:00:00Z',
          connections: [
            {
              id: 'connector-1',
              origin_ip: '192.0.2.10',
              opened_at: '2026-12-01T12:00:00Z',
              colo_name: 'TPE',
            },
          ],
        },
      ]);
    if (op === 'doh-status') {
      const svc = 'https-dns-proxy',
        rows = configs[svc],
        global = rows.find((r) => r['.type'] === 'main');
      const instances = services[svc]?.running
        ? Object.fromEntries(
            rows
              .filter((r) => r['.type'] === svc)
              .map((r, i) => [
                r['.name'],
                {
                  running: true,
                  command: [
                    svc,
                    '-r',
                    r.resolver_url,
                    '-a',
                    r.listen_addr || global.listen_addr,
                    '-p',
                    r.listen_port || String(5053 + i),
                  ],
                  data: {
                    firewall:
                      global.force_dns === '1'
                        ? (global.force_dns_port || []).map((dest_port) => ({ dest_port }))
                        : [],
                  },
                },
              ]),
          )
        : {};
      return success({ [svc]: { instances } });
    }
    if (op === 'traffic' && (id === 'current' || periods().includes(id))) {
      const delta = id === 'current' ? seconds() % 100000 : 1234;
      const data = clients.flatMap((c, i) =>
        [4, ...(i % 2 ? [] : [6])].map((family) => [
          family,
          'TCP',
          i % 3 === 0 ? 80 : 443,
          c.mac,
          family === 4 ? c.ip : '2001:db8::' + (i + 1),
          i + 10,
          2000000 * (i + 1) + delta * 80,
          1110 + i,
          500000 * (i + 1) + delta * 20,
          300 + i,
          i % 3 === 0 ? 'HTTP' : 'HTTPS',
        ]),
      );
      return success({
        columns: [
          'family',
          'proto',
          'port',
          'mac',
          'ip',
          'conns',
          'rx_bytes',
          'rx_pkts',
          'tx_bytes',
          'tx_pkts',
          'layer7',
        ],
        data,
      });
    }
    return failure('Unsupported operation');
  }
  return {
    stat,
    list,
    remove,
    command,
    canUpload: (path) =>
      valid(path) &&
      !directory(path) &&
      (directory(parent(path)) ||
        /^\/(?:tmp\/openwrt-panel-input\/[\w-]+\/|etc\/openwrt-panel\/wifi\/)[^/]+$/.test(path)),
    upload(path, data, mode) {
      files.delete(path);
      blobs.set(path, data);
      modes.set(path, parseInt(mode || '0600', 8) & 0o777);
      mtimes.set(path, seconds());
    },
  };
}
