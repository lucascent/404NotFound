import { MessageError, msg, tr } from '../i18n/language.js';
import { call, callMany } from './ubus.js';

// Older routers can still perform ordinary work. Actions which need a cross-service
// decision must not silently turn into an unchecked rc, UCI, or Docker operation.
export const guardedServices = new Set([
  'samba4', 'ksmbd', 'dnsmasq', 'odhcpd', 'mosdns', 'https-dns-proxy', 'adguardhome',
  'openclash', 'homeproxy', 'sqm', 'qosify', 'turboacc', 'firewall', 'dockerd', 'uhttpd',
  'mwan3', 'zerotier', 'tailscale', 'watchcat', 'internet-detector', 'miniupnpd',
  'ddns', 'lucky', 'frpc', 'frps', 'hd-idle', 'suricata', 'network',
  'cloudflared', 'lldpd', 'netifyd', 'banip', 'ttyd', 'sing-box', 'netserver', 'wsdd2', 'avahi-daemon',
]);
export const guardedOperations = new Set([
  'iperf-server', 'sqm-start', 'qos-reload', 'qos-check_devices', 'qos-add', 'lucky-port',
  'frpc-reload', 'ts-login', 'ts-up', 'ts-set', 'ts-switch', 'ts-serve', 'ts-funnel',
  'zt-join', 'zt-set', 'mwan-ifup', 'suri-nfq',
]);
const issueText = {
  listen_port: '监听地址、协议和端口发生重叠。',
  port_forward: '已有规则使用这个外部端口。',
  dns_owner: '多个服务将接管同一范围的 DNS 请求。',
  dns_legacy: '旧版 DNS 接管设置仍然有效。请在原插件中核对并解除接管。',
  dns_loop: '此 DNS 转发路径会回到自身。',
  proxy_scope: '两个透明代理将处理同一范围的流量。',
  smb_port: '两个文件共享服务将使用同一 SMB 端口。',
  qdisc: '同一网络设备的队列将由两个整形器控制。',
  offload: '流量卸载可能绕过已配置的整形队列。',
  offload_proxy: '流量卸载可能让部分连接绕过透明代理。',
  offload_inspect: '流量卸载会让已建立的连接绕过检测队列。',
  policy_route: '多线路策略与透明代理都会标记数据包并改写策略路由，请核对出口。',
  route_overlap: '路由范围重叠，请核对流量将走的接口。',
  recovery_action: '多个检测服务可能同时执行网络恢复动作。',
  ddns_record: '多个更新程序将写入同一条 DNS 记录。',
  disk_timer: '多个休眠计时器将控制同一块磁盘。',
  nfqueue: '该防火墙队列已有使用者。',
  unknown_config: '设备无法确定自定义配置对这项操作的影响。',
  not_configured: '此服务还缺少运行配置。',
  device_changed: '设备状态已经改变，请重新检查。',
};
const errorText = {
  denied: '没有权限执行这项服务操作。',
  stale: '预检后设备状态已改变。请重新检查再操作。',
  conflict: '设备检测到资源冲突，请重新检查。',
  invalid: '设备未接受此操作的参数。',
  failed: '服务操作失败，请查看当前运行状态。',
  starting: '服务进程已启动，仍在等待 Docker 引擎应答，可刷新状态。',
  interface_pending: '网络接口正在启动，请刷新接口状态。',
  busy: '另一项设备操作尚未结束。请稍后重试。',
  unavailable: '设备当前无法检查这项操作。请重试。',
  rollback_partial: '未能完全恢复原状态。请核对相关服务的运行和开机状态。',
  unverified: '尚未收到操作结果。请刷新相关服务或查看配置记录后再操作。',
  legacy: '当前设备缺少服务冲突检查，无法安全执行此操作。请先更新路由器上的面板软件包。',
};

export class GuardDismissed extends Error {}
export const guardIssueText = issue => tr(issueText[issue.code] || '设备报告了资源冲突，请检查相关配置。');
export const guardStatusNotes = status => [
  status?.migrationPending && '旧版备份无法确定此服务原先的启停选择，请核对运行和开机状态。',
  status?.starting && errorText.starting,
].filter(Boolean);
export function guardError(reply) {
  const error = new MessageError(errorText[reply?.error] || '设备未能完成服务检查。');
  error.reason = reply?.error;
  error.issues = reply?.issues;
  return error;
}

export async function showGuardFailure(error, confirm) {
  if (!Array.isArray(error.issues) || !error.issues.length || !confirm) return;
  await confirm({ title: msg('设备状态需要重新检查'), body: msg(errorText[error.reason] || '设备报告了资源冲突，请检查相关配置。'),
    guardIssues: error.issues, dismissOnly: true });
  throw new GuardDismissed();
}

export function guardLink(page) {
  const path = String(page || '').replace(/^#?\//, '');
  return /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(path) ? '#/' + path : null;
}

const isMissing = error => error?.code === 3 || error?.code === 4;
const disabled = value => ['0', 'off', 'false', 'disabled', 'none'].includes(String(value).toLowerCase());
const gate = /^(enabled?|ban_enabled|auto|active|force_dns|redirect_dns|flow_offloading(?:_hw)?|fullcone6?)$/;
const sensitiveOption = /(?:port|listen|forward|redirect|dns|qdisc|queue|offload|gateway|target|interface|device|server|domain|route|mode|enable|lease|ipaddr|family|proto|src_|dest_|force)/i;
export function riskyEditsOnLegacy(edits) {
  return edits.some(({ config, kind, values = {}, unset = [] }) => {
    if (!guardedServices.has(config) && !['dhcp', 'samba4', 'upnpd', 'ecm'].includes(config)) return false;
    if (kind === 'remove') return false;
    if (kind === 'order') return ['network','firewall','dhcp','mwan3'].includes(config);
    if (unset.some(key => sensitiveOption.test(key) || gate.test(key))) return true;
    return Object.entries(values).some(([key, value]) =>
      sensitiveOption.test(key) && !(gate.test(key) && disabled(value)));
  });
}
function riskyOnLegacy(request) {
  if (request.service === 'wireguard') return request.action === 'up';
  if (request.service === 'frp') return true;
  if (request.service === 'operation') return guardedOperations.has(request.id);
  if (request.service === 'docker') return request.action !== 'create' || request.args.at(-1) !== '-';
  if (request.service === 'history') {
    const name = (request.path || '').replace(/^\/etc\/config\//, '');
    return !request.path || guardedServices.has(name) || ['dhcp','upnpd','ecm'].includes(name) || !request.path.startsWith('/etc/config/');
  }
  return guardedServices.has(request.service) && !['stop','disable'].includes(request.action);
}

export async function readGuardStatus(service) {
  if (!service) return null;
  try {
    const status = await call('panel.services', 'status', { service });
    if (status.error) throw guardError(status);
    return status.managed ? status : null;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

// procd alone does not expose a queue, a kernel setting, or a diagnostic job.
export const observedInit = new Set(['sqm','turboacc','p0f','suricata','dockerd']);
export function initWithStatus(unit,status) {
  if (!unit || !status?.managed || status.error) return unit;
  return {...unit,kind:status.kind,running:status.running,enabled:status.enabled,starting:status.starting};
}
export async function readStartupScripts() {
  const units = await call('rc','list');
  const names = Object.keys(units).filter(name => observedInit.has(name));
  if (!names.length) return units;
  const permission = await call('session','access',{scope:'ubus',object:'panel.services',function:'status'}).catch(() => ({}));
  if (permission.access) {
    const results = await callMany(names.map(service => ['panel.services','status',{service}]));
    names.forEach((name,i) => { units[name] = initWithStatus(units[name],results[i]); });
  }
  return units;
}

async function review(request, issues, confirm) {
  const switching = issues.some(issue => issue.level === 'switch');
  const switchable = guardedServices.has(request.service)
    && ['start','restart','enable'].includes(request.action);
  const blocked = issues.some(issue => !['warn', 'switch'].includes(issue.level)) || (switching && !switchable);
  if (!issues.length) return 'proceed';
  if (!confirm) throw guardError({ error: 'conflict' });
  const accepted = await confirm({
    title: blocked ? msg('暂时无法执行') : switching ? msg('切换服务？') : msg('检查这次操作'),
    action: switching ? msg('确认切换') : msg('继续'), dismissOnly: blocked,
    danger: switching, guardIssues: issues, guardRequest: blocked ? undefined : request,
  });
  if (!accepted || blocked) throw new GuardDismissed();
  return switching ? 'switch' : 'proceed';
}

export async function previewGuard(request, confirm, { options, legacyRisk = riskyOnLegacy(request) } = {}) {
  let result;
  try {
    result = await call('panel.services', 'preview', { request }, options);
  } catch (error) {
    if (!isMissing(error)) throw error;
    if (legacyRisk) throw guardError({ error: 'legacy' });
    return null;
  }
  if (result.error) {
    const error = guardError(result);
    await showGuardFailure(error, confirm);
    throw error;
  }
  if (result.managed === false) return null;
  if (result.managed !== true || !Array.isArray(result.issues)) throw guardError({ error: 'invalid' });
  const choice = await review(request, result.issues, confirm);
  if (!result.token || typeof result.token !== 'string') throw guardError({ error: 'invalid' });
  return { token: result.token, choice };
}

export async function applyGuard(request, proof, confirm, options) {
  // Stopping, starting and verifying a replacement (or restoring its peer) can
  // take longer than a normal RPC read. A single request owns the transaction.
  let result;
  try {
    result = await call('panel.services', 'apply', { request, ...proof }, { timeout: 60000, ...options });
  } catch (error) {
    if (!proof.token || ![7,10,502,503,504].includes(error.code)) throw error;
    // The device can finish after the HTTP connection closes or rpcd's own
    // timeout. Read the original result without issuing a second action.
    for (let i=0;i<12;i++) {
      const reply = await call('panel.services','outcome',{token:proof.token},{...options,timeout:2000}).catch(() => null);
      if (reply && !reply.pending) { result=reply; break; }
      await new Promise(resolve => setTimeout(resolve,500));
    }
    result ??= {error:'unverified'};
  }
  if (request.service === 'dockerd' && ['start','restart'].includes(request.action) && result.starting)
    throw guardError({error:'starting'});
  if (result.ok === true && !result.error) return result;
  const error = guardError(result);
  await showGuardFailure(error, confirm);
  throw error;
}

export async function guardedAction(request, confirm, original) {
  const proof = await previewGuard(request, confirm);
  return proof ? applyGuard(request, proof, confirm) : original();
}

export async function serviceAction(service, action, confirm) {
  const result = await guardedAction({ service, action }, confirm, () => call('rc', 'init', { name: service, action }));
  if (result.result === false) throw new MessageError('{0} 服务操作失败。', service);
  return result;
}

export async function wireguardAction(id, up, confirm) {
  const action = up ? 'up' : 'down', request = { service: 'wireguard', action, id };
  const proof = await previewGuard(request, confirm);
  if (proof) return applyGuard(request, proof, confirm);
  if (up) throw guardError({ error: 'legacy' });
  return call('network.interface.' + id, action);
}
