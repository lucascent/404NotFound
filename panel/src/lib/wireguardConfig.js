import { tr, MessageError } from '../i18n/language.js';
import { checkDatatype } from './optionValidation.js';
const deviceKeys = {
  privatekey: 'private_key',
  listenport: 'listen_port',
  fwmark: 'fwmark',
  mtu: 'mtu',
  address: 'addresses',
  dns: 'dns',
};
const peerKeys = {
  publickey: 'public_key',
  presharedkey: 'preshared_key',
  allowedips: 'allowed_ips',
  persistentkeepalive: 'persistent_keepalive',
};
export function wireguardKey(privateKey = false) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  if (privateKey) {
    bytes[0] &= 248;
    bytes[31] &= 127;
    bytes[31] |= 64;
  }
  return btoa(String.fromCharCode(...bytes));
}
export function parseWireguard(text) {
  const device = { proto: 'wireguard' },
    peers = [];
  let current,
    hasInterface = false;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const fail = (msg) => {
      throw Error(tr('第 {0} 行：{1}', i + 1, msg));
    };
    if (/^\[interface\]$/i.test(line)) {
      if (hasInterface) fail(tr('接口段重复。'));
      current = device;
      hasInterface = true;
      continue;
    }
    if (/^\[peer\]$/i.test(line)) {
      current = { route_allowed_ips: '1' };
      peers.push(current);
      continue;
    }
    const pos = line.indexOf('=');
    if (!current || pos < 1) fail(tr('需要配置段和键值。'));
    const key = line.slice(0, pos).trim().toLowerCase(),
      v = line.slice(pos + 1).trim();
    if (current !== device && key === 'endpoint') {
      const m = /^(?:\[([^\]]+)\]|([^:\s]+)):(\d+)$/.exec(v);
      if (!m || +m[3] < 1 || +m[3] > 65535) fail(tr('对端地址或端口无效。'));
      current.endpoint_host = m[1] || m[2];
      current.endpoint_port = m[3];
      continue;
    }
    const option = (current === device ? deviceKeys : peerKeys)[key];
    if (!option) fail(tr('此 netifd 配置不支持 {0}。', line.slice(0, pos).trim()));
    if (['addresses', 'allowed_ips', 'dns'].includes(option)) {
      const items = v
        .split(',')
        .map((i) => i.trim())
        .filter(Boolean);
      if (option !== 'dns' && items.some((s) => !checkDatatype('ipmask', s))) fail(tr('地址或网段无效。'));
      current[option] = [...(current[option] || []), ...items];
    } else {
      if (option.endsWith('_key') && !checkDatatype('wgkey', v)) fail(tr('WireGuard 密钥格式无效。'));
      if (['listen_port', 'mtu', 'persistent_keepalive'].includes(option) && (!/^\d+$/.test(v) || +v > 65535))
        fail(tr('数值超出范围。'));
      current[option] = v;
    }
  }
  if (!hasInterface || peers.some((p) => !p.public_key))
    throw new MessageError('文件必须包含一个接口，每个对端均需公钥。');
  return { device, peers };
}
export function encodeWireguard(device, peers) {
  const lines = ['[Interface]'];
  const line = (k, v) => {
    if (v != null && v !== '') lines.push(k + ' = ' + (Array.isArray(v) ? v.join(', ') : v));
  };
  for (const [k, key] of [
    ['PrivateKey', 'private_key'],
    ['Address', 'addresses'],
    ['ListenPort', 'listen_port'],
    ['MTU', 'mtu'],
    ['FwMark', 'fwmark'],
    ['DNS', 'dns'],
  ])
    line(k, device[key]);
  for (const p of peers.filter((p) => p.disabled !== '1')) {
    lines.push('', '[Peer]');
    for (const [k, key] of [
      ['PublicKey', 'public_key'],
      ['PresharedKey', 'preshared_key'],
      ['AllowedIPs', 'allowed_ips'],
      ['PersistentKeepalive', 'persistent_keepalive'],
    ])
      line(k, p[key]);
    if (p.endpoint_host)
      line(
        'Endpoint',
        (p.endpoint_host.includes(':') ? '[' + p.endpoint_host + ']' : p.endpoint_host) +
          ':' +
          (p.endpoint_port || 51820),
      );
  }
  return lines.join('\n') + '\n';
}
