import schemas from '../data/network-plugin-options.json' with { type: 'json' };
import { field } from './formSchema.js';
import { tr } from '../i18n/language.js';

const value = (key, title, extra = {}) => field(key, title, 'Value', extra);
const flag = (key, title, initial = false) => field(key, title, 'Flag', { default: initial });
const list = (key, title) => field(key, title, 'DynamicList');
const table = (type, title, cols, defs, extra = {}) => ({ type, title, cols, defs, table: true, ...extra });
const rows = (key) => schemas[key].map((f) => ({ ...f }));
const sqm = rows('sqm.queue');
for (const f of sqm) {
  f.tab = { tab_basic: 'general', tab_qdisc: '队列算法', tab_linklayer: '链路层' }[f.tab];
}
sqm.push(flag('use_mq', '使用多队列整形'), value('target', '双向延迟目标', { tab: '队列算法' }));
const interfaces = rows('mwan3.interface');
for (const f of interfaces) {
  if (f.key === 'timeout') f.choices = Array.from({ length: 10 }, (_, i) => [String(i + 1), String(i + 1)]);
  if (
    [
      'timeout',
      'up',
      'down',
      'interval',
      'reliability',
      'count',
      'size',
      'max_ttl',
      'failure_interval',
      'recovery_interval',
      'keep_failure_interval',
    ].includes(f.key)
  )
    f.tab = '链路跟踪';
  if (f.key.includes('loss') || f.key.includes('latency') || f.key === 'check_quality') f.tab = '链路质量';
}
const lldp = rows('lldpd.lldpd');
for (const f of lldp) {
  if (f.key === 'interface' || f.key === 'cid_interface') f.kind = 'DynamicList';
  if (f.key === 'lldp_syscapabilities' || f.key === 'lldp_mgmt_ip') {
    f.kind = 'DynamicList';
    f.separator = ',';
    delete f.multiple;
  }
  if (f.key === 'filter') {
    f.kind = 'Value';
    f.datatype = 'range(0,31)';
  }
  if (f.key === 'lldp_location') {
    f.kind = 'Value';
    delete f.depends;
    f.placeholder = 'address country TW city Taipei';
  }
  if (f.key.match(/^(enable_|force_|cdp_version)/)) f.tab = '发现协议';
  else if (f.key.match(/lldpmed|lldp_(policy|class|location)/)) f.tab = 'LLDP-MED';
  else if (f.key.match(/agent|subtype|filter|readonly|no_version/)) f.tab = 'advanced';
}
for (const [key, title] of Object.entries({
  hardware_revision: '硬件版本',
  firmware_revision: '固件版本',
  software_revision: '软件版本',
  serial_number: '设备序列号',
  manufacturer_name: '制造商',
  model_name: '设备型号',
  asset_id: '资产编号',
}))
  lldp.push(
    value('lldp_med_inv_' + key, title, { tab: 'LLDP-MED', depends: [{ lldpmed_no_inventory: '0' }] }),
  );
const mwanTable = (type, title, cols, defs, more = {}) =>
  table(type, title, cols, defs, { nameLabel: '配置名称', nameMaxLength: 15, ...more });
const mask = rows('mwan3.globals');
delete mask.find((f) => f.key === 'mmx_mask').datatype;
const rule = rows('mwan3.rule');
rule.push(value('src_iface', '来源接口'));
const select = (key, title, choices) =>
  field(key, title, 'ListValue', { choices: choices.map((v) => [v, v]) });
export const networkPluginSettings = {
  'miniupnpd-nftables': [
    {
      type: 'upnpd',
      name: 'config',
      title: '端口映射服务',
      defs: [
        flag('enabled', '启用自动端口映射'),
        flag('enable_upnp', '启用 UPnP IGD', true),
        flag('enable_natpmp', '启用 PCP/NAT-PMP', true),
        field('igdv1', 'IGDv1 兼容模式', 'Flag', { default: true, depends: [{ enable_upnp: '1' }] }),
        value('download', '通告下载速度（KiB/s）', { datatype: 'uinteger', depends: [{ enable_upnp: '1' }] }),
        value('upload', '通告上传速度（KiB/s）', { datatype: 'uinteger', depends: [{ enable_upnp: '1' }] }),
        field('internal_iface', '内网接口', 'DynamicList', { separator: ' ', placeholder: 'lan' }),
        value('external_iface', 'IPv4 外网接口'),
        value('external_iface6', 'IPv6 外网接口'),
        value('external_zone', '外网防火墙区域'),
        value('external_ip', '通告外网 IPv4 地址', { datatype: 'ip4addr(1)' }),
        ...[
          flag('secure_mode', '仅允许客户端映射自身地址', true),
          flag('use_stun', '使用 STUN'),
          value('stun_host', 'STUN 主机', { datatype: 'host', depends: [{ use_stun: '1' }] }),
          value('stun_port', 'STUN 端口', {
            datatype: 'port',
            placeholder: '3478',
            depends: [{ use_stun: '1' }],
          }),
          flag('ipv6_disable', '停用 IPv6'),
          value('notify_interval', 'SSDP 通告间隔（秒）', { datatype: 'uinteger', placeholder: '900' }),
          value('port', 'SOAP/HTTP 端口', { datatype: 'port', placeholder: '5000' }),
          value('presentation_url', '设备展示 URL'),
          value('uuid', '设备 UUID'),
          value('model_number', '通告型号'),
          value('serial_number', '通告序列号'),
          flag('system_uptime', '通告系统运行时间', true),
          flag('log_output', '详细日志'),
          value('upnp_lease_file', '映射租约文件', { placeholder: '/var/run/miniupnpd.leases' }),
          value('config_file', '自定义 miniupnpd 配置文件', { hint: '填写后，服务从该文件读取运行参数。' }),
        ].map((f) => ({ ...f, tab: 'advanced' })),
      ],
    },
    table(
      'perm_rule',
      '映射访问规则',
      [
        ['action', '动作'],
        ['int_addr', '客户端地址'],
        ['int_ports', '内部端口'],
        ['ext_ports', '外部端口'],
        ['comment', '备注'],
      ],
      [
        field('action', '动作', 'ListValue', {
          choices: [
            ['allow', '允许'],
            ['deny', '拒绝'],
          ],
          default: 'deny',
          rmempty: false,
        }),
        value('int_addr', '客户端地址', { datatype: 'ip4addr', placeholder: '0.0.0.0/0' }),
        value('int_ports', '内部端口', { datatype: 'upnp_portrange', placeholder: '0-65535' }),
        value('ext_ports', '外部端口', { datatype: 'upnp_portrange', placeholder: '0-65535' }),
        value('comment', '备注'),
      ],
      {
        ordered: true,
        nameRequired: false,
        defaults: { action: 'deny', int_addr: '0.0.0.0/0', int_ports: '0-65535', ext_ports: '0-65535' },
      },
    ),
  ],
  'luci-app-mosdns': [
    {
      type: 'mosdns',
      name: 'config',
      title: 'DNS 服务设置',
      defs: [
        flag('enabled', '启用 MosDNS'),
        field('configfile', '运行配置', 'ListValue', {
          choices: [
            ['/var/etc/mosdns.json', '预设配置'],
            ['/etc/mosdns/config_custom.yaml', '自定义 YAML'],
          ],
          default: '/var/etc/mosdns.json',
        }),
        ...[
          value('listen_address', 'DNS 监听地址', { datatype: 'ipaddr(1)' }),
          value('listen_port', 'DNS 监听端口', { datatype: 'port' }),
          value('listen_port_api', '本地 API 端口', { datatype: 'port' }),
          list('remote_dns', '远程上游 DNS'),
          flag('cache', '启用缓存', true),
          flag('stats_collector', '收集查询统计', true),
        ].map((f) => ({ ...f, depends: [{ configfile: '/var/etc/mosdns.json' }] })),
        flag('redirect', '将 dnsmasq 转发至 MosDNS', true),
      ],
    },
  ],
  'luci-app-openclash': [
    {
      type: 'openclash',
      name: 'config',
      title: 'OpenClash 运行设置',
      defs: [
        flag('enable', '启用 OpenClash'),
        value('config_path', '活动 YAML 路径', { placeholder: '/etc/openclash/config/config.yaml' }),
        select('proxy_mode', '代理模式', ['rule', 'global', 'direct']),
        select('en_mode', '流量接管模式', [
          'fake-ip',
          'redir-host',
          'fake-ip-tun',
          'redir-host-tun',
          'fake-ip-mix',
          'redir-host-mix',
        ]),
        flag('enable_udp_proxy', '代理 UDP'),
        flag('ipv6_enable', 'IPv6 代理'),
        value('mixed_port', '混合代理端口', { datatype: 'port' }),
        value('dns_port', 'DNS 监听端口', { datatype: 'port' }),
        value('cn_port', '控制器端口', { datatype: 'port' }),
        value('dashboard_password', '控制器密钥', { password: true }),
      ],
    },
    table(
      'config_subscribe',
      '配置订阅',
      [
        ['name', '名称'],
        ['enabled', '启用'],
      ],
      [
        value('name', '配置名称', { rmempty: false }),
        flag('enabled', '启用订阅', true),
        value('address', '订阅地址', { password: true, rmempty: false }),
        flag('sub_convert', '转换订阅'),
        value('sub_ua', '订阅 User-Agent'),
      ],
      { nameRequired: false, defaults: { enabled: '1' } },
    ),
  ],
  'luci-app-homeproxy': [
    {
      type: 'homeproxy',
      name: 'config',
      title: 'HomeProxy 客户端',
      defs: [
        value('main_node', '主节点'),
        value('main_udp_node', 'UDP 节点'),
        select('routing_mode', '路由模式', [
          'gfwlist',
          'bypass_mainland_china',
          'proxy_mainland_china',
          'custom',
          'global',
        ]),
        select('proxy_mode', '流量接管模式', ['redirect_tproxy', 'redirect', 'redirect_tun', 'tun']),
        value('dns_server', 'DNS 服务器'),
        value('china_dns_server', '国内 DNS 服务器'),
        flag('ipv6_support', 'IPv6 支持', true),
        select('log_level', '日志级别', ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'panic']),
      ],
    },
    {
      type: 'homeproxy',
      name: 'subscription',
      title: '节点订阅设置',
      defs: [
        list('subscription_url', '订阅地址列表'),
        flag('auto_update', '自动更新订阅'),
        flag('update_via_proxy', '通过代理更新'),
        flag('allow_insecure', '允许不验证订阅节点证书'),
        list('filter_keywords', '节点过滤关键词'),
      ],
    },
  ],
  zerotier: [
    {
      type: 'zerotier',
      name: 'global',
      title: 'ZeroTier 节点设置',
      defs: [
        flag('enabled', '启用节点'),
        value('port', '监听端口（0 为随机）', { datatype: 'range(0,65535)' }),
        value('secret', '节点身份密钥', { password: true }),
        value('local_conf_path', '本地 JSON 配置路径', { placeholder: '/etc/zerotier.conf' }),
        value('config_path', '持久化目录'),
        flag('copy_config_path', '启动时将持久化配置复制至内存'),
      ],
    },
    table(
      'network',
      '持久加入的网络',
      [
        ['id', '网络 ID'],
        ['allow_managed', '托管地址'],
        ['allow_default', '默认路由'],
      ],
      [
        value('id', '网络 ID', { datatype: 'and(hexstring,length(16))', rmempty: false }),
        flag('allow_managed', '接受托管地址与路由', true),
        flag('allow_global', '允许公网路由'),
        flag('allow_default', '允许默认路由'),
        flag('allow_dns', '接受网络 DNS'),
      ],
      {
        nameRequired: false,
        defaults: { allow_managed: '1', allow_global: '0', allow_default: '0', allow_dns: '0' },
      },
    ),
  ],
  'sqm-scripts': [
    table(
      'queue',
      '整形队列',
      [
        ['interface', '设备'],
        ['download', '下载（kbit/s）'],
        ['upload', '上传（kbit/s）'],
      ],
      sqm,
      {
        nameRequired: false,
        enabled: 'enabled',
        defaults: {
          enabled: '0',
          download: '85000',
          upload: '10000',
          qdisc: 'cake',
          script: 'piece_of_cake.qos',
          linklayer: 'none',
        },
      },
    ),
  ],
  mwan3: [
    { type: 'globals', name: 'globals', title: '多线全局设置', defs: mask },
    mwanTable(
      'interface',
      '跟踪接口',
      [
        ['.name', '接口'],
        ['family', '地址族'],
        ['track_ip', '探测目标'],
      ],
      interfaces,
      { enabled: 'enabled', nameLabel: '逻辑接口名称', defaults: { enabled: '0', family: 'ipv4' } },
    ),
    mwanTable(
      'member',
      '线路成员',
      [
        ['.name', '名称'],
        ['interface', '接口'],
        ['metric', '跃点'],
        ['weight', '权重'],
      ],
      rows('mwan3.member'),
      { defaults: { metric: '1', weight: '1' } },
    ),
    mwanTable(
      'policy',
      '选路策略',
      [
        ['.name', '名称'],
        ['use_member', '线路成员'],
        ['last_resort', '故障处理'],
      ],
      rows('mwan3.policy'),
    ),
    mwanTable(
      'rule',
      '分流规则',
      [
        ['.name', '名称'],
        ['proto', '协议'],
        ['dest_port', '目标端口'],
        ['use_policy', '选路策略'],
      ],
      rule,
      { ordered: true, defaults: { proto: 'all' } },
    ),
  ],
  lldpd: [
    { type: 'lldpd', name: 'config', title: '发现与通告设置', defs: lldp },
    table(
      'custom-tlv',
      '自定义 TLV',
      [
        ['ports', '端口'],
        ['tlv', 'TLV'],
      ],
      [
        list('ports', '通告端口'),
        value('tlv', 'TLV 内容', {
          rmempty: false,
          placeholder: 'replace oui 00,11,22 subtype 1 oui-info 01,02',
        }),
      ],
      { nameRequired: false, ordered: true },
    ),
  ],
};

export function mwanChoices(form) {
  const names = (type) => form.sections('mwan3', type).map((r) => r['.name']);
  return {
    interface: names('interface'),
    use_member: names('member'),
    use_policy: [...names('policy'), 'unreachable', 'blackhole', 'default'],
  };
}

export function networkConfigErrors(config, draft) {
  const errors = {},
    rows = draft[config] || [];
  if (config === 'zerotier') {
    const networks = new Set();
    for (const row of rows.filter((r) => r['.type'] === 'network')) {
      const id = row.id?.toLowerCase();
      if (!id || !/^[a-f0-9]{16}$/.test(id) || networks.has(id))
        errors[[config, row['.name'], 'id'].join('/')] = tr('请填写不重复的 16 位十六进制网络 ID。');
      networks.add(id);
    }
  }
  if (config === 'mwan3') {
    const names = (type) => new Set(rows.filter((r) => r['.type'] === type).map((r) => r['.name']));
    const targets = {
      interface: names('interface'),
      use_member: names('member'),
      use_policy: new Set([...names('policy'), 'unreachable', 'blackhole', 'default']),
    };
    for (const row of rows) {
      const key = { member: 'interface', policy: 'use_member', rule: 'use_policy' }[row['.type']];
      if (
        key &&
        ((key !== 'use_member' && !row[key]) || [].concat(row[key] || []).some((v) => !targets[key].has(v)))
      )
        errors[[config, row['.name'], key].join('/')] = tr('请选择存在的引用项，或先修改引用它的配置。');
      if (row['.type'] === 'globals' && row.mmx_mask && !/^0x[\da-f]{1,8}$/i.test(row.mmx_mask))
        errors[[config, row['.name'], 'mmx_mask'].join('/')] = tr('请输入以 0x 开头的十六进制掩码。');
    }
  }
  return errors;
}
