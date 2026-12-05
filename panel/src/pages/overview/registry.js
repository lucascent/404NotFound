// The overview's tile types as the page shows them: icon, name, a line for the tile library,
// the component that draws it and whether it has settings. Which widths each may take and what it
// needs from the router are in lib/overview/catalog.js.
import { tr } from '../../i18n/language.js';
import {
  IconAlert,
  IconBolt,
  IconBox,
  IconChart,
  IconClock,
  IconCpu,
  IconDevices,
  IconDisk,
  IconGauge,
  IconGlobe,
  IconHistory,
  IconHome,
  IconKey,
  IconList,
  IconPlug,
  IconPulse,
  IconRadar,
  IconServer,
  IconSignal,
  IconSplit,
  IconThermo,
  IconWifi,
} from '../../components/icons.jsx';
import {
  ConnectionsTile,
  DevicesTile,
  LanTile,
  LatencyTile,
  ModemTile,
  MultiwanTile,
  PortsTile,
  TrafficTile,
  VpnTile,
  WanTile,
  WirelessTile,
} from './tiles/network.jsx';
import { CpuTile, ResourcesTile, StorageTile, ThermalTile } from './tiles/hardware.jsx';
import { DockerTile, ServicesTile } from './tiles/services.jsx';
import { ActionsTile, ChangesTile, EventsTile, StatsTile, SystemTile } from './tiles/system.jsx';

import { liveRate } from '../../lib/liveRate.js';

export const TILES = {
  stats: { icon: IconPulse, title: () => tr('关键指标'), blurb: () => tr('处理器、内存、流量等几项数字和最近的走势'), Component: StatsTile, settings: true },
  wan: { icon: IconGlobe, title: () => tr('外网'), blurb: () => tr('外网地址、网关、DNS 和已连接时长'), Component: WanTile },
  traffic: { icon: IconChart, title: () => tr('实时流量'), blurb: () => tr('一个接口的上下行速率，每 {0} 秒更新', liveRate() / 1000), Component: TrafficTile, settings: true },
  ports: { icon: IconPlug, title: () => tr('网口'), blurb: () => tr('每个网口的连接、协商速率和实时流量'), Component: PortsTile },
  lan: { icon: IconHome, title: () => tr('局域网'), blurb: () => tr('局域网地址、DHCP 和地址池'), Component: LanTile },
  wireless: { icon: IconWifi, title: () => tr('无线'), blurb: () => tr('各频段的网络名称、信道和设备数'), Component: WirelessTile },
  devices: { icon: IconDevices, title: () => tr('终端设备'), blurb: () => tr('在线设备的名称、地址和连接方式'), Component: DevicesTile },
  connections: { icon: IconRadar, title: () => tr('连接数'), blurb: () => tr('当前连接数和连接跟踪表的占用'), Component: ConnectionsTile },
  latency: { icon: IconClock, title: () => tr('网络延迟'), blurb: () => tr('到探测目标的延迟和丢包，最近 2 小时'), Component: LatencyTile, settings: true },
  multiwan: { icon: IconSplit, title: () => tr('多线路'), blurb: () => tr('mwan3 各条线路的状态、延迟和丢包'), Component: MultiwanTile },
  vpn: { icon: IconKey, title: () => tr('组网'), blurb: () => tr('WireGuard 对端、Tailscale 和 ZeroTier 的连接'), Component: VpnTile },
  modem: { icon: IconSignal, title: () => tr('蜂窝网络'), blurb: () => tr('4G/5G 模块的运营商、信号和连接'), Component: ModemTile },
  cpu: { icon: IconCpu, title: () => tr('处理器'), blurb: () => tr('总占用、频率和每个核心的占用'), Component: CpuTile },
  thermal: { icon: IconThermo, title: () => tr('温度'), blurb: () => tr('处理器、硬盘、无线网卡的温度和风扇转速'), Component: ThermalTile },
  storage: { icon: IconDisk, title: () => tr('存储设备'), blurb: () => tr('磁盘的型号、温度、健康状况和用量'), Component: StorageTile },
  resources: { icon: IconGauge, title: () => tr('资源'), blurb: () => tr('处理器、内存、交换分区和存储空间的用量'), Component: ResourcesTile },
  system: { icon: IconServer, title: () => tr('系统'), blurb: () => tr('型号、固件、内核和运行时间'), Component: SystemTile },
  services: { icon: IconList, title: () => tr('常用服务'), blurb: () => tr('选几个插件，看运行状态，一键启停'), Component: ServicesTile, settings: true },
  docker: { icon: IconBox, title: () => 'Docker', blurb: () => tr('容器的运行情况和镜像数'), Component: DockerTile },
  changes: { icon: IconHistory, title: () => tr('最近更改'), blurb: () => tr('配置记录里最近的几次更改'), Component: ChangesTile },
  events: { icon: IconAlert, title: () => tr('日志告警'), blurb: () => tr('系统日志里最近的错误和警告'), Component: EventsTile, settings: true },
  actions: { icon: IconBolt, title: () => tr('快捷操作'), blurb: () => tr('重新连接外网、重启无线等常用操作'), Component: ActionsTile, settings: true },
};

// Why the router can't show a tile (hardware.js reason codes).
const REASONS = {
  unreadable: () => tr('当前面板无法读取这项数据'),
  'no-ports': () => tr('没有找到物理网口'),
  'no-wifi': () => tr('没有无线网卡'),
  'no-conntrack': () => tr('读不到连接跟踪'),
  'no-statistics': () => tr('没有安装历史统计'),
  'no-target': () => tr('历史统计里还没有设延迟探测目标'),
  'no-mwan3': () => tr('没有安装 mwan3'),
  'no-mwan3-iface': () => tr('mwan3 里还没有接口'),
  'no-vpn': () => tr('没有 WireGuard、Tailscale 或 ZeroTier'),
  'no-modem': () => tr('没有识别到 4G/5G 模块'),
  'no-sensors': () => tr('没有温度传感器'),
  'no-disks': () => tr('没有识别到磁盘'),
  'no-services': () => tr('没有安装可以启停的插件'),
  'no-docker': () => tr('没有安装 Docker'),
  'no-history': () => tr('没有配置记录'),
};
export const reasonText = (reason) => REASONS[reason]?.() || tr('这台路由器不支持');

export const GROUP_TITLES = {
  network: () => tr('网络'),
  hardware: () => tr('硬件'),
  services: () => tr('服务'),
  system: () => tr('系统'),
};
