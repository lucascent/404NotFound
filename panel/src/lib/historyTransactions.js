import { MessageError } from '../i18n/language.js';
import { call, UbusError } from './ubus.js';
import { ipaddr, managementEndpoint } from './validate.js';

export const historyToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export const historyWarning = (code) =>
  code === 'quota' ? '配置已保存，历史空间不足，本次未留档。' : '配置已保存，本次历史记录未能写入。';

export async function historyOperation(method, args, options) {
  const reply = await call('panel.history', method, args, options);
  if (!reply.error) return reply;
  if (reply.code) {
    const error = new UbusError(reply.code, reply.error);
    error.reason = reply.error;
    error.issues = reply.issues;
    throw error;
  }
  const text = {
    stale: '路由器上的设置已更改。刷新本页并核对草稿后再保存。',
    busy: '设备已有待确认的配置。请在当前操作完成后重试。',
    quota: '历史空间不足，无法准备本次恢复。',
    missing: '找不到这个配置版本。请刷新后重试。',
    denied: '没有权限',
    conflict: '文件已经更改。请刷新后再编辑。',
    invalid: '此版本包含无法恢复的配置。请检查所选文件。',
    nochange: '所选配置已经与当前相同。',
    partial: '配置恢复尚未完成。请恢复连接后点重试。',
    expired: '确认时限已结束。重新打开原管理地址，检查路由器的设置。',
  };
  const error = new MessageError(text[reply.error] || '路由器未能完成操作。检查设置后重试。');
  error.reason = reply.error;
  error.issues = reply.issues;
  throw error;
}

export function isLostReply(error) {
  return error instanceof UbusError && [7, 10, -1].includes(error.code);
}

export async function prepareSave(meta, configs, options) {
  const token = historyToken();
  try {
    const result = await historyOperation('record', { phase: 'prepare', token, ...meta, configs }, options);
    return { token: result.token || result.txn, warning: result.warning };
  } catch (error) {
    if (error.reason === 'busy' || error.reason === 'stale') throw error;
    // History may be unavailable on an older image or to a restricted account.
    // Only a known, unsubmitted reservation may be abandoned. A lost reply may
    // have created it on the device, so try to release it before ordinary apply.
    if (isLostReply(error)) {
      try { await historyOperation('record', { phase: 'cancel', token }, options); } catch { /* expires server-side */ }
    }
    return { warning: error.reason === 'quota' ? 'quota' : 'unavailable' };
  }
}

export const transactionAddress = (txn) => {
  const suffix = txn.historyToken ? '.' + (txn.historyRestore ? 'restore' : 'save') + '.' + txn.historyToken : '';
  return txn.newOrigin + '/#/confirm-address/' + txn.deadline + suffix;
};

export function addressTransaction(value) {
  const match = /^(\d+)(?:\.(save|restore)\.([0-9a-f]{32}))?$/.exec(String(value));
  return match ? { deadline: Number(match[1]), historyRestore: match[2] === 'restore', historyToken: match[3] } : null;
}

export function restorationAddress(current, target, path, origin) {
  const net = !path || path === '/etc/config/network';
  const http = !path || path === '/etc/config/uhttpd';
  const lan = current.uci?.network?.lan, nextLan = target.uci?.network?.lan;
  const listener = (s) => Object.values(s.uci?.uhttpd || {}).find((r) => r['.type'] === 'uhttpd');
  const oldHttp = listener(current), nextHttp = listener(target);
  const changed = (a, b, keys) => keys.some((k) => JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k]));
  const lanChanged = net && changed(lan, nextLan, ['ipaddr', 'netmask', 'proto', 'device']);
  const httpChanged = http && changed(oldHttp, nextHttp, ['listen_http', 'listen_https', 'redirect_https']);
  if (!lanChanged && !httpChanged) return null;
  const dest = new URL(origin);
  let known = true;
  if (lanChanged) {
    const ip = [].concat(nextLan?.ipaddr || [])[0]?.split('/')[0];
    if (nextLan?.proto === 'static' && ip && ipaddr(ip)) dest.hostname = ip.includes(':') ? '[' + ip + ']' : ip;
    else known = false;
  }
  if (httpChanged) {
    const address = nextHttp && managementEndpoint(nextHttp, dest.origin);
    if (!address) return '';
    const bound = new URL(address);
    // A concrete listener can identify the new origin even with DHCP on LAN.
    if (known || bound.hostname !== dest.hostname) return bound.origin;
  }
  return known ? dest.origin : '';
}
