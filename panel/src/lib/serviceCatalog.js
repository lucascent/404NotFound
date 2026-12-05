// The firmware ingredients in firmware/overlay/include/panel-preload.tsv. FRP ships two independently managed packages.
export const flentDependencies = ['python3-multiprocessing', 'python3-decimal', 'python3-codecs'];
export const serviceCatalog = [
  { id: 'mtr', href: '#/diagnostics/mtr', group: 'network', title: 'MTR 逐跳线路诊断',
    purpose: '从路由器反复探测到目标的路径，查看每一跳的延迟和丢包。', packages: ['mtr-json'] },
  { id: 'collectd', href: '#/realtime/history', group: 'status', title: '历史统计', purpose: '记录带宽、CPU、内存、线路延迟和丢包历史。',
    packages: ['collectd', 'rrdtool1', 'collectd-mod-cpu', 'collectd-mod-memory', 'collectd-mod-load', 'collectd-mod-interface', 'collectd-mod-ping', 'collectd-mod-rrdtool'] },
  { id: 'filebrowser', luciPackage: 'luci-app-filebrowser', group: 'system', title: '文件浏览器', purpose: '浏览路由器目录，上传、下载和删除文件。', builtIn: true, packages: ['openwrt-panel'] },
  { id: 'onliner', luciPackage: 'luci-app-onliner', group: 'status', title: '在线设备', purpose: '查看在线主机、实时速率和分协议流量。', builtIn: true, packages: ['openwrt-panel'], tabs: [['hosts', '在线主机'], ['traffic', '流量分布'], ['protocols', '应用协议'], ['ipv6', 'IPv6']] },
  { id: 'poweroff', luciPackage: 'luci-app-poweroff', group: 'system', title: '关机', purpose: '关闭路由器电源。', builtIn: true, packages: ['openwrt-panel'] },
  { id: 'wizard', luciPackage: 'luci-app-wizard', group: 'network', title: '设置向导', purpose: '设置上网方式、局域网、无线、可选服务和内核模块。', builtIn: true, packages: ['openwrt-panel'], tabs: [['wan', '上网设置'], ['lan', '局域网'], ['wifi', '无线设置', 'wifi'], ['services', '可选服务'], ['modules', '内核模块']] },
  { id: 'hd-idle', luciPackage: 'luci-app-hd-idle', title: '硬盘休眠', purpose: '为每块机械硬盘设置空闲时间。', packages: ['hd-idle'], dependencies: ['lsblk'] },
  { id: 'cloudflared', luciPackage: 'luci-app-cloudflared', title: 'Cloudflare Tunnel', purpose: '配置隧道、查看连接和运行日志。', packages: ['cloudflared'], tabs: [['config', '隧道设置'], ['tunnels', '隧道连接'], ['log', '运行日志']] },
  { id: 'watchcat', luciPackage: 'luci-app-watchcat', title: 'Watchcat', purpose: '按计划或连通性检测结果重启设备、恢复接口或运行脚本。', packages: ['watchcat'] },
  { id: 'https-dns-proxy', luciPackage: 'luci-app-https-dns-proxy', title: 'HTTPS DNS 代理', purpose: '管理 DoH 解析服务商、代理实例和 DNS 转发策略。', packages: ['https-dns-proxy'] },
  { id: 'ksmbd', luciPackage: 'luci-app-ksmbd', title: 'ksmbd 文件共享', purpose: '配置内核 SMB 服务、共享目录和配置模板。', packages: ['ksmbd-server'] },
  { id: 'samba', title: 'Samba 文件共享', purpose: '在局域网共享路由器上的目录，管理 SMB 账户和访问权限。', packages: ['samba4-server'] },
  { id:'zerotier', title:'ZeroTier', purpose:'管理虚拟网络、节点授权选项和对端连接。', packages:['zerotier'] },
  { id:'sqm', title:'SQM', purpose:'管理接口队列、整形带宽和链路层开销。', packages:['sqm-scripts'] },
  { id:'turboacc', title:'Turbo ACC', purpose:'配置流量卸载、全锥形 NAT 和 TCP 拥塞控制。', packages:['luci-app-turboacc'] },
  { id:'upnp', title:'UPnP', purpose:'管理 UPnP IGD、PCP/NAT-PMP、访问规则和活动端口映射。', packages:['miniupnpd-nftables'] },
  { id:'mosdns', title:'MosDNS', purpose:'配置 DNS 分流、缓存和规则，查看查询统计与日志。', packages:['luci-app-mosdns'], dependencies:['mosdns','openwrt-panel-plugin-ui'] },
  { id:'mwan3', title:'mwan3', purpose:'管理多 WAN 跟踪、负载均衡与故障切换。', packages:['mwan3'] },
  { id:'lldpd', title:'LLDP', purpose:'发现链路邻居，配置设备通告和自定义 TLV。', packages:['lldpd'] },
  { id:'tcpdump', title:'tcpdump', purpose:'采集接口流量，筛选、下载并解码 PCAP。', packages:['tcpdump'] },
  { id:'homeproxy', title:'HomeProxy', purpose:'配置 sing-box 客户端、节点订阅、路由、DNS 和服务端。', packages:['luci-app-homeproxy'], dependencies:['openwrt-panel-plugin-ui'] },
  { id:'openclash', title:'OpenClash', purpose:'管理订阅、覆写、代理组、分流规则和运行日志。', packages:['luci-app-openclash'], dependencies:['openwrt-panel-plugin-ui'] },
  { id: 'frp', title: 'FRP', purpose: '通过 FRP 服务器转发本地服务。', packages: ['frpc', 'frps'] },
  { id: 'lucky', title: 'Lucky', purpose: '管理端口转发、反向代理和证书。', packages: ['lucky'] },
  { id: 'tailscale', title: 'Tailscale', purpose: '通过虚拟专网连接设备。', packages: ['tailscale'] },
  {
    id: 'adguardhome',
    title: 'AdGuard Home',
    purpose: '过滤 DNS 查询并管理上游解析。',
    packages: ['adguardhome'],
  },
  { id: 'ttyd', group: 'system', title: 'TTYD 终端', purpose: '在浏览器中打开路由器终端。', packages: ['ttyd'] },
  { id: 'iperf3', title: 'iPerf3', purpose: '运行客户端或服务端，测量吞吐量、抖动和丢包。', packages: ['iperf3'] },
  { id: 'netifyd', title: 'Netify Agent', purpose: '识别接口上的应用和网络协议。', packages: ['netifyd'] },
  { id: 'qosify', title: 'QoSify', purpose: '对接口流量分类并设置上下行带宽。', packages: ['qosify'] },
  {
    id: 'wireguard',
    title: 'WireGuard',
    purpose: '查看 VPN 隧道及对端的最近握手。',
    packages: ['wireguard-tools'],
  },
  {
    id: 'flent',
    title: 'Flent',
    purpose: '运行延迟、吞吐量和负载测试，分析并导出结果。',
    packages: ['flent'],
    dependencies: flentDependencies,
  },
  { id: 'wakeonlan', title: '网络唤醒', purpose: '向局域网设备发送唤醒包。', packages: ['wakeonlan'] },
  { id: 'banip', title: 'banIP', purpose: '按 IP 地址列表过滤网络流量。', packages: ['banip'] },
  { id: 'ddns', title: '动态 DNS', purpose: '将域名记录更新为当前公网地址。', packages: ['ddns-scripts'] },
  {
    id: 'p0f',
    title: 'p0f',
    purpose: '监听本地接口或分析抓包文件，匹配被动网络指纹。',
    packages: ['p0f'],
    nativeFiles: true,
  },
  {
    id: 'internet-detector',
    title: '联网检测',
    purpose: '按设定间隔检查网络连通性。',
    packages: ['internet-detector'],
  },
  {
    id: 'suricata',
    title: 'Suricata',
    purpose: '配置检测规则，运行实时或离线检测并查看告警。',
    packages: ['suricata'],
    nativeFiles: true,
  },
];

export const pluginsInGroup = group => serviceCatalog.filter(plugin => (plugin.group || 'services') === group);

// CLI tools and netifd protocols have no init script. A custom build may also ship one for p0f or Suricata.
export const initScripts = {
  'hd-idle': 'hd-idle', cloudflared: 'cloudflared', watchcat: 'watchcat', 'https-dns-proxy': 'https-dns-proxy', 'ksmbd-server': 'ksmbd',
  'luci-app-turboacc':'turboacc', 'miniupnpd-nftables':'miniupnpd', 'luci-app-mosdns':'mosdns',
  'samba4-server': 'samba4',
  zerotier:'zerotier', 'sqm-scripts':'sqm', mwan3:'mwan3', lldpd:'lldpd', 'luci-app-openclash':'openclash', 'luci-app-homeproxy':'homeproxy',
  dockerd: 'dockerd',
  frpc: 'frpc',
  frps: 'frps',
  lucky: 'lucky',
  tailscale: 'tailscale',
  adguardhome: 'adguardhome',
  ttyd: 'ttyd',
  netifyd: 'netifyd',
  qosify: 'qosify',
  banip: 'banip',
  'ddns-scripts': 'ddns',
  'internet-detector': 'internet-detector',
  p0f: 'p0f',
  suricata: 'suricata',
};

export function packageState(name, inventory) {
  const pkg = inventory.installed.get(name) || inventory.installed.get(({iperf3:'iperf3-ssl',tcpdump:'tcpdump-mini'})[name]);
  return {
    installed: Boolean(pkg),
    present: Boolean(pkg) || inventory.binaries.has(name),
    version: pkg?.version,
    name: pkg?.name || name,
    init: inventory.scripts[initScripts[name]],
  };
}

export function consoleAddress(hostname, port, secure, path = '/') {
  if (!/^\d{1,5}$/.test(String(port)) || +port < 1 || +port > 65535) return '';
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\s]/.test(path)) return '';
  const url = new URL((secure ? 'https://' : 'http://') + hostname);
  url.port = String(port);
  url.pathname = path;
  return url.href;
}
