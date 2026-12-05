import { getLanguage, tr } from '../i18n/language.js';
import {
  IconAt,
  IconCpu,
  IconGlobe,
  IconHistory,
  IconPulse,
  IconBox,
  IconBulb,
  IconCalendar,
  IconChart,
  IconDisk,
  IconGauge,
  IconGear,
  IconHome,
  IconKey,
  IconList,
  IconLog,
  IconPlay,
  IconPlug,
  IconPower,
  IconRadar,
  IconRoute,
  IconServer,
  IconShield,
  IconSplit,
  IconTerminal,
  IconUpload,
  IconWifi,
} from '../components/icons.jsx';
import { pluginsInGroup, serviceCatalog } from '../lib/serviceCatalog.js';
import { getServiceOrder, sortByOrder } from '../lib/serviceOrder.js';

// Every page of the panel. The list follows LuCI's own menu at the commit this source tree pins
// (feeds.conf.default: luci 75a306df): luci-mod-status, luci-mod-network, luci-mod-system,
// luci-app-firewall and luci-app-package-manager, in that menu's order within each group. The
// project's own plugins follow those groups under 服务.
const tab = (id, title, requires) => ({ id, title, requires });
const P = (id, title, icon, extra = {}) => ({ id, title, icon, tabs: [], ...extra });
const serviceIcons = {
  filebrowser: IconList, onliner: IconRadar, poweroff: IconPower, wizard: IconGear,
  'hd-idle': IconDisk, cloudflared: IconGlobe, watchcat: IconPulse, 'https-dns-proxy': IconShield, ksmbd: IconDisk,
  turboacc: IconGauge, upnp: IconPlug, mosdns: IconGlobe,
  samba: IconDisk,
  zerotier: IconRoute, sqm: IconGauge, mwan3: IconSplit, lldpd: IconRadar, tcpdump: IconPulse, openclash: IconGlobe, homeproxy: IconRoute,
  frp: IconSplit, lucky: IconPlug, tailscale: IconRoute, adguardhome: IconShield,
  ttyd: IconTerminal, iperf3: IconGauge, netifyd: IconRadar, qosify: IconChart,
  wireguard: IconKey, flent: IconChart, wakeonlan: IconPower, banip: IconShield,
  ddns: IconGlobe, p0f: IconRadar, 'internet-detector': IconPulse, suricata: IconShield,
};

const pluginPage = plugin => P(plugin.id, plugin.title, serviceIcons[plugin.id], {
  plugin,
  tabs: plugin.id === 'frp' ? [tab('frpc', '客户端'), tab('frps', '服务端')] : (plugin.tabs || []).map(args => tab(...args)),
});
// 关机 (like 重启) sits behind the power button by the user row (shell/Power.jsx), not in the list.
const pluginPages = group => pluginsInGroup(group).filter(plugin => plugin.id !== 'poweroff' && !plugin.href).map(pluginPage);

const sourceGroups = [
  {
    id: 'status',
    title: '状态',
    icon: IconPulse,
    pages: [
      P('overview', '概览', IconGauge),
      ...pluginPages('status'),
      P('routes', '路由表', IconRoute, {
        tabs: [
          tab('arp', 'ARP'),
          tab('ipv4', 'IPv4 路由'),
          tab('ipv6', 'IPv6 路由'),
          tab('neighbors', 'IPv6 邻居'),
        ],
      }),
      P('firewall-status', '防火墙状态', IconShield, { requires: 'nft' }),
      P('logs', '日志', IconLog, { tabs: [tab('system', '系统日志'), tab('kernel', '内核日志')] }),
      P('processes', '进程', IconList),
      P('realtime', '实时信息', IconChart, {
        tabs: [
          tab('load', '负载'),
          tab('bandwidth', '带宽'),
          tab('wifi', '无线', 'wifi'),
          tab('connections', '连接'),
          tab('history', '历史统计'),
        ],
      }),
      P('channels', '信道分析', IconRadar, { requires: 'wifi' }),
    ],
  },
  {
    id: 'network',
    title: '网络',
    icon: IconGlobe,
    pages: [
      ...pluginPages('network'),
      P('interfaces', '接口', IconPlug, {
        tabs: [tab('interfaces', '接口'), tab('devices', '设备'), tab('globals', '全局网络选项')],
      }),
      P('wireless', '无线', IconWifi, { requires: 'wifi' }),
      P('switch', '交换机', IconServer, { requires: 'swconfig' }),
      P('routing', '路由', IconSplit, {
        tabs: [
          tab('routes4', '静态 IPv4 路由'),
          tab('routes6', '静态 IPv6 路由'),
          tab('rules4', 'IPv4 规则'),
          tab('rules6', 'IPv6 规则'),
        ],
      }),
      P('dhcp', 'DHCP', IconHome, {
        requires: 'dhcp',
        tabs: [
          tab('general', '常规设置'),
          tab('devices', '设备与端口'),
          tab('logging', '日志'),
          tab('files', '文件'),
          tab('relay', '中继'),
          tab('tags', '标签'),
          tab('pxe', 'PXE/TFTP'),
          tab('static', '静态地址分配'),
          tab('leases', '租约'),
        ],
      }),
      P('dns', 'DNS', IconAt, {
        requires: 'dnsmasq',
        tabs: [
          tab('general', '常规设置'),
          tab('cache', '缓存'),
          tab('devices', '设备与端口'),
          tab('records', 'DNS 记录'),
          tab('dnssec', 'DNSSEC', 'dnssec'),
          tab('filter', '过滤'),
          tab('forward', '转发'),
          tab('limits', '限制'),
          tab('logging', '日志'),
          tab('files', '解析文件'),
          tab('ipsets', 'IP 集'),
          tab('custom', '自定义解析'),
        ],
      }),
      P('diagnostics', '网络诊断', IconTerminal, {
        tabs: [tab('tools', '常用诊断'), tab('mtr', 'MTR 逐跳线路诊断')],
      }),
      P('firewall', '防火墙', IconShield, {
        tabs: [
          tab('zones', '常规设置'),
          tab('forwards', '端口转发'),
          tab('rules', '通信规则'),
          tab('snats', 'NAT 规则'),
          tab('ipsets', 'IP 集'),
        ],
      }),
    ],
  },
  {
    id: 'system',
    title: '系统',
    icon: IconCpu,
    pages: [
      P('system', '系统', IconGear, {
        tabs: [
          tab('general', '常规设置'),
          tab('logging', '日志'),
          tab('timesync', '时间同步', 'sysntpd'),
          tab('zram', '压缩内存', 'zram'),
        ],
      }),
      P('admin', '管理权', IconKey, {
        tabs: [
          tab('password', '路由器密码'),
          tab('ssh', 'SSH 访问', 'dropbear'),
          tab('keys', 'SSH 密钥', 'dropbear'),
          tab('http', 'HTTP(S) 访问', 'uhttpd'),
          tab('repositories', '软件源公钥', 'apk'),
        ],
      }),
      P('software', '软件包', IconBox, {
        requires: 'apk',
        tabs: [tab('available', '可用'), tab('installed', '已安装'), tab('updates', '可更新')],
      }),
      P('startup', '启动项', IconPlay, { tabs: [tab('init', '初始化脚本'), tab('local', '本地启动脚本')] }),
      P('crontab', '计划任务', IconCalendar),
      P('mounts', '挂载点', IconDisk, { requires: 'block' }),
      P('diskman', '磁盘管理', IconDisk, { tabs: [tab('disks', '磁盘与分区'), tab('pools', 'Btrfs 存储池')] }),
      ...pluginPages('system'),
      P('leds', 'LED 配置', IconBulb, { requires: 'leds' }),
      P('changes', '配置记录', IconHistory, {
        tabs: [tab('history', '更改记录'), tab('baseline', '基准配置')],
      }),
      P('flash', '备份与升级', IconUpload, {
        tabs: [tab('backup', '备份与恢复'), tab('firmware', '刷写固件'), tab('files', '备份文件列表')],
      }),
    ],
  },
  {
    id: 'docker',
    title: 'Docker',
    icon: IconBox,
    pages: [
      P('docker', '引擎概览', IconGauge),
      P('docker-containers', '容器', IconBox),
      P('docker-images', '镜像', IconServer),
      P('docker-networks', '容器网络', IconSplit),
      P('docker-volumes', '数据卷', IconDisk),
    ],
  },
  {
    id: 'services',
    title: '服务',
    icon: IconServer,
    pages: [
      P('services', '服务总览', IconList),
      ...pluginPages('services'),
    ],
  },
];

const addressPage = P('confirm-address', '确认管理地址', IconGear, { group: { title: '系统' } });
// Their pages stay reachable by address: the plugin search in 服务总览 links to 关机.
const powerPages = [
  P('reboot', '重启', IconPower),
  pluginPage(serviceCatalog.find(plugin => plugin.id === 'poweroff')),
].map(page => ({ ...page, group: { id: 'system', title: '系统' } }));
const catalogues = new Map();
function catalogue() {
  const language = getLanguage();
  if (!catalogues.has(language)) {
    const groups = sourceGroups.map(group => ({
      ...group, title: tr(group.title), pages: group.pages.map(page => ({
        // zh: the source title, which the settings search also matches in the other language.
        ...page, zh: page.title, title: tr(page.title), tabs: page.tabs.map(tab => ({ ...tab, zh: tab.title, title: tr(tab.title) })),
      })),
    }));
    const pages = new Map(groups.flatMap(group => group.pages.map(page => [page.id, { ...page, group }])));
    for (const page of [addressPage, ...powerPages])
      pages.set(page.id, { ...page, zh: page.title, title: tr(page.title), tabs: page.tabs.map(tab => ({ ...tab, zh: tab.title, title: tr(tab.title) })), group: { ...page.group, title: tr(page.group.title) } });
    catalogues.set(language, { groups, pages });
  }
  return catalogues.get(language);
}
// The plugins under 服务 follow the order people chose in 服务总览 (lib/serviceOrder.js).
let sorted = {};
export const pageGroups = () => {
  const { groups } = catalogue(), order = getServiceOrder();
  if (sorted.groups !== groups || sorted.order !== order)
    sorted = { groups, order, result: groups.map(g => g.id === 'services' ? { ...g, pages: sortByOrder(g.pages, order) } : g) };
  return sorted.result;
};
export const pageById = id => catalogue().pages.get(id);
export const available = (item, flags) => !item.requires || Boolean(flags[item.requires]);
export const DEFAULT_PAGE = 'overview';
