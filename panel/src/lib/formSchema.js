import { getLanguage, tr } from '../i18n/language.js';
import schemas from '../data/form-options.json' with { type: 'json' };
import { checkDatatype } from './optionValidation.js';

export const labelTabs = {
  general: '常规设置',
  advanced: '高级设置',
  encryption: '无线安全',
  macfilter: 'MAC 过滤',
  roaming: '无线漫游',
  timed: '时间限制',
  conntrack: '连接跟踪',
  devgeneral: '常规设置',
  devadvanced: '高级设置',
  devpse: '以太网供电',
  brport: '网桥端口',
  bridgevlan: 'VLAN 过滤',
  dhcp: 'DHCP 服务器',
  firewall: '防火墙设置',
  ipv4: 'IPv4 设置',
  ipv6: 'IPv6 设置',
  dhcpv6: 'DHCPv6',
  'ipv6-ra': 'IPv6 RA',
};
export const field = (key, title, kind = 'Value', more = {}) => ({
  key,
  title,
  kind,
  tab: 'general',
  ...more,
});
const optionList = (key, title, items, more = {}) =>
  field(key, title, 'ListValue', { choices: items.map((s) => (Array.isArray(s) ? s : [s, s])), ...more });
const familyExtras = {
  'radio.wifi-device': [
    optionList('band', '频段', [
      ['2g', '2.4 GHz'],
      ['5g', '5 GHz'],
      ['6g', '6 GHz'],
    ]),
    field('channel', '信道'),
    field('htmode', '频宽模式'),
  ],
  'device.device': [
    field('name', '设备名称', 'Value', { rmempty: false }),
    field('ports', '成员端口', 'DynamicList', { depends: [{ type: 'bridge' }, { type: 'bonding' }] }),
  ],
  'interface.interface': [field('device', '设备', 'DeviceSelect')],
  'interface.dhcp': [
    field('dhcpv6_pd_preferred', 'RA 前缀通告优先使用 DHCPv6-PD', 'Flag', {
      tab: 'ipv6-ra',
      depends: [{ ra: 'server' }, { ra: 'hybrid', master: '0' }],
    }),
  ],
  'sw.switch': [field('enable_vlan', '启用 VLAN', 'Flag')],
  'mounts.global': [field('delay_root', '挂载根分区前等待的秒数', 'Value', { datatype: 'uinteger' })],
  'firewall.defaults': [
    field('flow_offloading', '软件流量卸载', 'Flag'),
    field('flow_offloading_hw', '硬件流量卸载', 'Flag', { depends: [{ flow_offloading: '1' }] }),
  ],
  'firewall.redirect': [],
  'firewall.rule': [],
  'firewall.nat': [],
  'uhttpd.uhttpd': [
    field('listen_http', 'HTTP 监听地址', 'DynamicList'),
    field('listen_https', 'HTTPS 监听地址', 'DynamicList'),
  ],
  'radio.wifi-iface': [
    field('key', '无线密码', 'Value', {
      password: true,
      datatype: 'wpakey',
      tab: 'encryption',
      depends: ['psk', 'psk2', 'psk-mixed', 'sae', 'sae-mixed', 'sae-compat'].map((encryption) => ({
        encryption,
      })),
    }),
  ],
  'protocol.pppoe': [
    field('keepalive', '连接保活', 'Value', { tab: 'advanced' }),
    field('keepalive_adaptive', '自适应保活', 'Flag', { tab: 'advanced' }),
  ],
  'dns.dnsrr': [
    field('$text', '记录内容', 'TextValue', { depends: [{ rrnumber: '65', '!reverse': true }] }),
    field('$priority', '服务优先级', 'Value', {
      depends: [{ rrnumber: '65' }],
      default: '1',
      datatype: 'range(0,65535)',
    }),
    field('$target', '服务目标', 'Value', { depends: [{ rrnumber: '65' }], default: '.' }),
    field('$params', '服务参数', 'TextValue', {
      depends: [{ rrnumber: '65' }],
      hint: '每行一个参数，例如 alpn=h2,h3 或 port=443。',
    }),
  ],
  'dns.hostrecord': [
    field('name', '主机名', 'DynamicList'),
    field('ip', '地址', 'DynamicList', { datatype: 'ipaddr' }),
  ],
};
const wepModes = [{ encryption: 'wep-open' }, { encryption: 'wep-shared' }];
familyExtras['radio.wifi-iface'].push(
  optionList('$slot', '使用的密钥槽', ['1', '2', '3', '4'], {
    default: '1',
    tab: 'encryption',
    depends: wepModes,
  }),
  ...[1, 2, 3, 4].map((i) =>
    field('key' + i, '密钥 ' + i, 'Value', {
      titleEn: 'Key ' + i,
      password: true,
      datatype: 'wepkey',
      tab: 'encryption',
      depends: wepModes,
    }),
  ),
);
for (const group of ['firewall.redirect', 'firewall.rule', 'firewall.nat']) {
  familyExtras[group].push(
    ...[
      ['mark', '匹配防火墙标记'],
      ['limit', '速率限制'],
      ['limit_burst', '突发上限'],
    ].map(([k, l]) => field(k, l, 'Value', { tab: 'advanced' })),
  );
}
familyExtras['firewall.rule'].push(
  ...[
    ['set_mark', '设置标记', 'MARK_SET'],
    ['set_xmark', '异或标记', 'MARK_XOR'],
    ['set_dscp', '设置 DSCP', 'DSCP'],
    ['dscp', '匹配 DSCP'],
  ].map(([key, title, target]) =>
    field(key, title, 'Value', { tab: 'advanced', ...(target ? { depends: [{ target }] } : {}) }),
  ),
);
const skip = new Set([
  '_ra_pio_flags',
  '_net_device',
  '_zone',
  '_freq',
  '_wpa_key',
  'name_simple',
  'name_complex',
  'ifname_multi-bond',
  'ifname_multi-bridge',
  'offloading_type',
  'extra_src',
  'extra_dest',
  'extra',
]);
export function fields(group) {
  const extra = familyExtras[group] || [];
  return [
    ...(schemas[group] || []).filter(
      (f) =>
        !skip.has(f.key) &&
        !extra.some((e) => e.key === f.key) &&
        !(group === 'firewall.zone' && ['in', 'out'].includes(f.key)) &&
        !(group === 'interface.interface' && f.key === 'name'),
    ),
    ...extra,
  ];
}
// Localize presentation only. UCI keys, option values and dependencies are shared by both languages.
export function displayField(f) {
  if (getLanguage() !== 'en') return f;
  return {
    ...f,
    title: f.titleEn ?? tr(f.title),
    hint: f.hintEn ?? tr(f.hint),
    placeholder: f.placeholderEn ?? tr(f.placeholder),
    choices: f.choices?.map(choice => Array.isArray(choice) ? [choice[0], choice[2] ?? tr(choice[1])] : choice),
  };
}
export function valueFor(row, definition) {
  const value = row[definition.ucioption || definition.key] ?? definition.default;
  if (definition.kind === 'Flag' && typeof value === 'boolean')
    return value ? (definition.enabled ?? '1') : (definition.disabled ?? '0');
  return value == null ? '' : value;
}
export function visible(field, row, all) {
  return (
    !field.depends?.length ||
    field.depends.some((dep) => {
      const conditions = Object.entries(dep).filter(([k]) => !k.startsWith('!'));
      if (dep['!default']) return true;
      const match = conditions.every(([key, expected]) => {
        const definition = all.find((f) => f.key === key);
        const actual = definition
          ? valueFor(row, definition) || (definition.kind === 'Flag' ? (definition.disabled ?? '0') : '')
          : (row[key] ?? '');
        return Array.isArray(actual)
          ? actual.includes(String(expected))
          : String(actual) === String(expected);
      });
      return dep['!reverse'] ? !match : match;
    })
  );
}
export function fieldIssue(f, row) {
  const v = valueFor(row, f);
  if (v === '' || (Array.isArray(v) && v.length === 0))
    return f.rmempty === false && f.kind !== 'Flag' ? tr('请填写此项。') : '';
  if (!f.datatype) return '';
  const items = Array.isArray(v) ? v : [v];
  return items.some((item) => !checkDatatype(f.datatype, String(item))) ? tr('格式不正确，请检查输入。') : '';
}
