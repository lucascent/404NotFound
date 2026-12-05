import defaults from './defaults.json' with { type: 'json' };

const section = (type, name, values) => ({
  '.type': type,
  '.name': name,
  '.anonymous': name.startsWith('cfg'),
  ...values,
});
export const ntpServers = [0, 1, 2, 3].map((i) => i + '.openwrt.pool.ntp.org');
export function initialConfig() {
  return {
    ...structuredClone(defaults),
    'hd-idle': [section('hd-idle','cfg900001',{disk:'sda',enabled:'0',idle_time_interval:'10',idle_time_unit:'minutes'})],
    watchcat: [section('watchcat','cfg900002',{mode:'ping_reboot',period:'6h',pinghosts:['8.8.8.8'],forcedelay:'30'})],
    cloudflared: [section('cloudflared','config',{enabled:'0',interfaces:['wan'],protocol:'auto',loglevel:'info',logfile:'/var/log/cloudflared.log'})],
    ksmbd: [section('globals','cfg900003',{workgroup:'WORKGROUP',description:'Ksmbd on OpenWrt'})],
    nlbwmon: [section('nlbwmon','cfg900004',{refresh_interval:'30s'})],
    'https-dns-proxy': [
      section('main','config',{dnsmasq_config_update:'*',force_dns:'1',notrack_dns:'1',force_dns_port:['53','853'],force_dns_src_interface:['lan'],listen_addr:'127.0.0.1',force_ip_family:'auto',canary_domains_mozilla:'1',canary_domains_icloud:'1'}),
      section('https-dns-proxy','cfg900005',{resolver_url:'https://cloudflare-dns.com/dns-query',bootstrap_dns:'1.1.1.1,1.0.0.1',listen_port:'5053'}),
      section('https-dns-proxy','cfg900006',{resolver_url:'https://dns.google/dns-query',bootstrap_dns:'8.8.8.8,8.8.4.4',listen_port:'5054'}),
    ],
    turboacc: [section('turboacc','config',{fastpath:'disabled'})],
    upnpd: [
      section('upnpd','config',{enabled:'1',enable_upnp:'1',enable_natpmp:'1',igdv1:'1',secure_mode:'1',internal_iface:'lan',port:'5000',upnp_lease_file:'/var/run/miniupnpd.leases'}),
      section('perm_rule','cfg621001',{action:'allow',int_addr:'0.0.0.0/0',ext_ports:'1024-65535',int_ports:'1024-65535',comment:'Allow high ports'}),
      section('perm_rule','cfg621002',{action:'deny',int_addr:'0.0.0.0/0',ext_ports:'0-65535',int_ports:'0-65535',comment:'Default deny'}),
    ],
    mosdns: [section('mosdns','config',{enabled:'0',configfile:'/var/etc/mosdns.json',listen_address:'0.0.0.0',listen_port:'5335',listen_port_api:'9091',remote_dns:['tls://8.8.8.8'],cache:'1',redirect:'1',stats_collector:'1'})],
    zerotier: [
      section('zerotier','global',{enabled:'1',port:'9993'}),
      section('network','office',{id:'0123456789abcdef',allow_managed:'1',allow_default:'0',allow_dns:'0'}),
    ],
    sqm: [section('queue','wan',{interface:'wan',enabled:'1',download:'85000',upload:'10000',qdisc:'cake',script:'piece_of_cake.qos',linklayer:'none'})],
    mwan3: [
      section('globals','globals',{mmx_mask:'0x3F00'}),
      section('interface','wan',{enabled:'1',family:'ipv4',track_ip:['192.0.2.1'],track_method:'ping'}),
      section('member','wan_m1_w1',{interface:'wan',metric:'1',weight:'1'}),
      section('policy','balanced',{use_member:['wan_m1_w1'],last_resort:'unreachable'}),
      section('rule','default_rule_v4',{family:'ipv4',proto:'all',dest_ip:'0.0.0.0/0',use_policy:'balanced'}),
    ],
    lldpd: [section('lldpd','config',{enable_lldp:'1',lldp_description:'OpenWrt',interface:['br-lan']})],
    openclash: [section('openclash','config',{enable:'0',proxy_mode:'rule',en_mode:'fake-ip',mixed_port:'7893',dns_port:'7874'})],
    homeproxy: [
      section('homeproxy','config',{main_node:'nil',main_udp_node:'same',routing_mode:'bypass_mainland_china',proxy_mode:'redirect_tproxy',ipv6_support:'1',log_level:'warn'}),
      section('homeproxy','subscription',{auto_update:'0',filter_nodes:'blacklist'}),
    ],
    samba4: [
      section('samba', 'cfg5a0001', { workgroup: 'WORKGROUP', charset: 'UTF-8', description: 'Samba on OpenWrt' }),
      section('sambashare', 'cfg5a0002', { name: 'Media', path: '/mnt/data', read_only: 'yes', browseable: 'yes', guest_ok: 'no', users: 'media' }),
    ],
    frpc: [
      section('conf', 'common', { server_addr: '192.0.2.20', server_port: '7000' }),
      section('conf', 'web', { type: 'tcp', local_ip: '127.0.0.1', local_port: '8080', remote_port: '6080' }),
    ],
    frps: [section('conf', 'common', { bind_port: '7000' })],
    lucky: [section('lucky', 'cfg500001', { enabled: '1', logger: '1' })],
    tailscale: [section('settings', 'settings', { port: '41641', fw_mode: 'nftables', log_stdout: '1', log_stderr: '1' })],
    adguardhome: [section('adguardhome', 'config', { verbose: '0', maxprocs: '0', memlimit: '0' })],
    ttyd: [section('ttyd', 'cfg510001', { interface: '@lan', command: '/bin/login' })],
    netifyd: [section('netifyd', 'cfg520001', { enabled: '1', autoconfig: '1' })],
    qosify: [section('interface', 'wan', { name: 'wan', disabled: '1', bandwidth_up: '100mbit', bandwidth_down: '100mbit' })],
    banip: [section('banip', 'global', { ban_enabled: '0', ban_autodetect: '1' })],
    ddns: [section('service', 'myddns_ipv4', {
      enabled: '0', service_name: 'dyndns.org', domain: 'router.example.org', lookup_host: 'router.example.org',
      interface: 'wan', ip_source: 'network', ip_network: 'wan',
    })],
    'internet-detector': [
      section('main', 'config', { mode: '1' }),
      section('instance', 'internet', { enabled: '1', hosts: ['1.1.1.1'], check_type: '0', tcp_port: '53', interval_up: '30', interval_down: '5' }),
    ],
    system: [
      section('system', 'cfg010001', {
        hostname: 'OpenWrt',
        timezone: 'CST-8',
        zonename: 'Asia/Taipei',
        ttylogin: '0',
        log_size: '128',
      }),
      section('timeserver', 'ntp', { enabled: '1', enable_server: '0', server: [...ntpServers] }),
    ],
    network: [
      section('interface', 'loopback', {
        device: 'lo',
        proto: 'static',
        ipaddr: '127.0.0.1',
        netmask: '255.0.0.0',
      }),
      section('globals', 'globals', { ula_prefix: 'fd12:3456:789a::/48' }),
      section('device', 'cfg020001', {
        name: 'br-lan',
        type: 'bridge',
        ports: ['lan1', 'lan2', 'lan3', 'lan4'],
      }),
      section('interface', 'lan', {
        device: 'br-lan',
        proto: 'static',
        ipaddr: '192.168.1.1',
        netmask: '255.255.255.0',
        ip6assign: '60',
      }),
      section('interface', 'wan', { device: 'wan', proto: 'pppoe' }),
      section('interface', 'wan6', { device: '@wan', proto: 'dhcpv6' }),
      section('route', 'cfg021001', {
        interface: 'lan',
        target: '192.168.20.0/24',
        gateway: '192.168.1.2',
        metric: '10',
      }),
      section('route6', 'cfg021002', {
        interface: 'lan',
        target: 'fd12:3456:20::/64',
        gateway: 'fd12:3456:789a::2',
      }),
      section('rule', 'cfg021003', { priority: '12000', src: '192.168.1.0/24', lookup: 'main' }),
      section('rule6', 'cfg021004', { priority: '12010', src: 'fd12:3456:789a::/64', lookup: 'main' }),
    ],
    wireless: [
      ...['2g', '5g'].map((band, i) =>
        section('wifi-device', 'radio' + i, {
          type: 'mac80211',
          band,
          channel: i ? '149' : '6',
          htmode: i ? 'HE80' : 'HE20',
          country: 'TW',
        }),
      ),
      ...['OpenWrt', 'OpenWrt-5G'].map((ssid, i) =>
        section('wifi-iface', 'default_radio' + i, {
          device: 'radio' + i,
          network: 'lan',
          mode: 'ap',
          ssid,
          encryption: 'sae',
          key: 'example-wifi-only',
        }),
      ),
    ],
    fstab: [section('global', 'cfg030001', { anon_mount: '0', auto_mount: '1', auto_swap: '1' })],
  };
}
export const clients = ['MacBook-Pro', 'iPhone', 'NAS', 'Living-Room-TV', 'iPad', 'Printer'].map(
  (name, i) => ({
    name,
    mac: '02:00:00:00:01:' + String(20 + i),
    ip: '192.168.1.' + [120, 131, 10, 142, 137, 25][i],
    radio: [1, 1, null, 1, 0, 0][i],
    signal: [-48, -57, 0, -63, -66, -71][i],
  }),
);
const units = ['netifd', 'dnsmasq', 'odhcpd', 'procd', 'dropbear', 'ntpd', 'uhttpd', 'rpcd'];
export const logLines = Array.from(
  { length: 64 },
  (_, i) =>
    'Tue Dec  1 12:' +
    String(i % 60).padStart(2, '0') +
    ':02 2026 daemon.info ' +
    units[i % units.length] +
    '[' +
    (150 + i) +
    ']: ' +
    ['interface is up', 'lease renewed', 'service started', 'link is ready'][i % 4],
);
export const processes = Array.from({ length: 48 }, (_, i) => ({
  PID: 1 + i * 13,
  USER: 'root',
  COMMAND: i ? units[i % units.length] : '/sbin/procd',
  '%CPU': (i % 7) / 4,
  '%MEM': (i % 9) / 5,
}));
export const packages = Array.from({ length: 260 }, (_, i) => ({
  name:
    i < units.length
      ? units[i]
      : ['lib', 'kmod-', 'ucode-mod-', 'collectd-mod-'][i % 4] +
        ['net', 'usb', 'crypto', 'core', 'utils'][i % 5] +
        '-' +
        Math.floor(i / 20),
  version: '1.' + (i % 9) + '.0-r1',
  size: 2048 + i * 512,
  installed: i < 105,
})).concat(Object.entries({
  collectd: '5.12.0-r56', rrdtool1: '1.0.50-r7', 'mtr-json': '0.95-r3',
  ...Object.fromEntries(['cpu', 'load', 'memory', 'interface', 'ping', 'rrdtool'].map(name => ['collectd-mod-' + name, '5.12.0-r56'])),
  'luci-app-turboacc':'2026.11.05-r1', 'miniupnpd-nftables':'2.3.9-r2',
  mosdns:'5.3.4-r15','luci-app-mosdns':'1.7.15-r1',
  frpc: '0.66.0-r1', frps: '0.66.0-r1', lucky: '3.5.0-r1', tailscale: '1.104.1-r1',
  adguardhome: '0.107.79-r1', ttyd: '1.7.7-r1', iperf3: '3.20-r1', netifyd: '4.4.7-r2',
  qosify: '2024.09.20~1501e093-r1', 'wireguard-tools': '1.0.20260223-r1', flent: '2.2.0-r2',
  wakeonlan: '0.41-r1', banip: '1.9.1-r2', 'ddns-scripts': '2.8.4-r8', 'internet-detector': '1.7.4-r2',
  'python3-multiprocessing': '3.13.18-r1', 'python3-decimal': '3.13.18-r1', 'python3-codecs': '3.13.18-r1',
  docker: '29.6.1-r1', dockerd: '29.6.1-r1',
  zerotier:'1.16.2-r1', 'sqm-scripts':'1.7.2-r1', mwan3:'2.12.0-r3', lldpd:'1.0.20-r1', tcpdump:'4.99.6-r1',
  'luci-app-openclash':'0.48.002-r1','luci-app-homeproxy':'2026.10.02-r1','openwrt-panel-plugin-ui':'1.0-r1',
  'hd-idle':'1.05-r2', lsblk:'2.41.5-r1', cloudflared:'2026.8.3-r1', watchcat:'1-r25', 'https-dns-proxy':'2026.05.06-r1', 'ksmbd-server':'3.5.6-r1', nlbwmon:'2025.06.02~29236be6-r1',
  'samba4-server': '4.22.7-r3', 'shadow-useradd': '4.19.4-r2',
}).map(([name, version]) => ({ name, version, size: 65536, installed: name !== 'frps' })));
