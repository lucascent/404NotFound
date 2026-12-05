import { tr, MessageError } from '../i18n/language.js';
import { ipaddr, ip4addr } from './validate.js';

export const firstIPv4 = (row) => String((Array.isArray(row?.ipaddr) ? row.ipaddr[0] : row?.ipaddr) || '');
export const replaceFirstIPv4 = (row, value) =>
  Array.isArray(row.ipaddr) ? [value, ...row.ipaddr.slice(1)] : value;
export const netmask = (bits) =>
  [0, 8, 16, 24].map((offset) => (255 << (8 - Math.max(0, Math.min(8, bits - offset)))) & 255).join('.');
export const masks = Array.from({ length: 33 }, (_, i) => [netmask(i), netmask(i) + ' (/' + i + ')']);
export function wizardAddress(row) {
  const [ip = '', bits] = firstIPv4(row).split('/');
  return {
    ip,
    mask:
      bits === undefined
        ? row?.netmask || '255.255.255.0'
        : /^\d+$/.test(bits) && +bits <= 32
          ? netmask(+bits)
          : '',
  };
}
export function addressChange(row, key, value) {
  const current = wizardAddress(row);
  const cidr = firstIPv4(row).includes('/');
  if (key === 'mask' && !cidr) return ['netmask', value];
  const ip = key === 'ip' ? value : current.ip;
  const prefix = masks.findIndex(([m]) => m === (key === 'mask' ? value : current.mask));
  // A new static interface has no separate netmask. Persist the prefix shown in the form.
  return ['ipaddr', replaceFirstIPv4(row, cidr || !row.netmask ? ip + '/' + prefix : ip)];
}
export const dnsAddresses = (row) =>
  Array.isArray(row?.dns)
    ? row.dns
    : String(row?.dns || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
export function networkErrors(row) {
  const errors = {};
  if (!row) return errors;
  if (row.proto === 'static') {
    const { ip, mask } = wizardAddress(row);
    if (!ip4addr(ip)) errors.ip = tr('填写有效的 IPv4 地址。');
    if (!masks.some(([m]) => m === mask)) errors.mask = tr('填写有效的子网掩码。');
    if (row.gateway && !ip4addr(row.gateway)) errors.gateway = tr('填写有效的 IPv4 地址。');
  }
  if (dnsAddresses(row).some((v) => !ipaddr(v))) errors.dns = tr('填写有效的 DNS 地址。');
  return errors;
}
export function wifiErrors(rows) {
  const errors = {};
  for (const row of rows.filter((r) => r['.type'] === 'wifi-iface' && r.mode === 'ap')) {
    const id = row['.name'];
    const length = new TextEncoder().encode(row.ssid || '').length;
    if (!length || length > 32) errors[id + '.ssid'] = tr('SSID 长度应为 1 至 32 个字节。');
    const key = row.key || '';
    const octets = new TextEncoder().encode(key).length;
    if (
      personalEncryption(row.encryption) &&
      !(
        (octets >= 8 && octets <= 63 && !/[\x00-\x1f\x7f]/.test(key)) ||
        (!/^sae/.test(row.encryption) && /^[a-f\d]{64}$/i.test(row.key || ''))
      )
    )
      errors[id + '.key'] = tr('无线密码长度应为 8 至 63 个字节。');
  }
  return errors;
}
export const personalEncryption = (encryption) => /^(psk|sae)/.test(encryption || '');
export const wizardServices = {
  urllogger: '网址访问日志',
  'natflow-simple-qos': '简单流量控制',
  miniupnpd: 'UPnP',
  usteer: 'usteer 无线漫游',
  dawn: 'DAWN 无线漫游',
  odhcpd: 'IPv6 地址分配',
  umdns: '组播 DNS',
  switch_ports_status: '交换机端口状态',
};
export const wizardGroups = {
  wireguard: 'WireGuard',
  openvpn_tun: 'OpenVPN / TUN',
  gre_sit: 'GRE / SIT',
  vlan: 'IPVLAN / MACVLAN',
  qos: '流量控制',
  alg: '连接跟踪辅助模块',
  crypto: '内核加密接口',
  usb: 'USB',
  ppp: 'PPP / PPPoE',
};
export function moduleStatus(text) {
  const [revision, ...lines] = text.trim().split('\n');
  if (!/^[a-f0-9]{64}$/.test(revision)) throw new MessageError('无法读取内核模块设置。');
  const groups = lines.map((line) => {
    const [id, state, ...modules] = line.split(' ');
    if (!Object.hasOwn(wizardGroups, id) || !['on', 'off', 'mixed'].includes(state))
      throw new MessageError('无法读取内核模块设置。');
    return { id, state, modules };
  });
  return { revision, groups };
}
