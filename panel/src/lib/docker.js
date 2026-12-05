import { tr, MessageError } from '../i18n/language.js';
import { exec } from './fs.js';
import { call, UbusError } from './ubus.js';
import { guardedAction, readGuardStatus } from './serviceGuard.js';
import { ip4addr, ip6addr, port } from './validate.js';

export const dockerHelper = '/usr/libexec/openwrt-panel-docker';
export const validName = (s) => /^[a-z0-9][a-z0-9_.-]{0,254}$/i.test(s);
// Repository components are lowercase. A registry may have a port or a bracketed IPv6 address.
const repository = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/;
export function validReference(s) {
  if (s.length > 512) return false;
  const [tagged, digest, ...extra] = s.split('@');
  if (extra.length || (digest !== undefined && !/^(sha256:[\da-f]{64}|sha384:[\da-f]{96}|sha512:[\da-f]{128})$/.test(digest))) return false;
  const colon = tagged.lastIndexOf(':'), hasTag = colon > tagged.lastIndexOf('/');
  if (hasTag && !/^[\w][\w.-]{0,127}$/.test(tagged.slice(colon + 1))) return false;
  const name = hasTag ? tagged.slice(0, colon) : tagged;
  if (!name || name.length > 255) return false;
  const parts = name.split('/');
  if (parts.length > 1 && (/[.:[\]A-Z]/.test(parts[0]) || parts[0] === 'localhost')) {
    const registry = parts.shift();
    const match = /^(?:\[([\da-f:]+)\]|([a-z0-9-]+(?:\.[a-z0-9-]+)*))(?::(\d+))?$/i.exec(registry);
    if (!match || (match[1] && !ip6addr(match[1])) || (match[2] && match[2].split('.').some((p) => p.startsWith('-') || p.endsWith('-')))) return false;
  }
  return parts.every((p) => repository.test(p));
}
export const validMount = (s) => /^\/[a-z0-9._/-]+$/i.test(s);
export function validPublish(value) {
  const parts = value.split(':');
  return parts.length === 3 && ip4addr(parts[0]) && !parts[0].split('.').some((s) => /^0\d/.test(s))
    && parts.slice(1).every((s) => /^[1-9]\d{0,4}$/.test(s) && port(s));
}

export async function dockerCommand(action, ...args) {
  const { code, stdout = '', stderr = '' } = await exec(dockerHelper, [action, ...args]);
  if (code === 0) return stdout;
  const detail = (stderr || stdout).trim();
  const reasons = [
    [/pull-busy/, '已有镜像正在拉取。请等待当前任务完成。'],
    [/cannot connect|failed to connect|connection refused/i, '无法连接到 Docker 引擎。检查引擎状态后重试。'],
    [/already exists|already in use|already allocated/i, '名称或端口已被占用。请换一个再试。'],
    [/in use|being used|active endpoints|active containers|conflict.*container/i, '此资源正在使用。请先检查关联的容器或网络。'],
    [/not found|no such/i, '找不到该资源。请刷新列表后重试。'],
    [/invalid|not valid/i, 'Docker 未接受这些参数。请检查名称和设置。'],
  ];
  const message = reasons.find(([pattern]) => pattern.test(detail))?.[1] || 'Docker 操作失败。请检查引擎状态和资源后重试。';
  throw new UbusError(9, detail, message);
}

export async function dockerMutation(action, args, confirm) {
  if (!['create', 'start', 'restart'].includes(action)) return dockerCommand(action, ...args);
  return guardedAction({ service: 'docker', action, args }, confirm, () => dockerCommand(action, ...args));
}

function parseJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new MessageError('Docker 返回的数据不完整。请刷新后重试。');
  }
}
export async function dockerList(kind) {
  const lines = (await dockerCommand(kind)).trim();
  return lines ? lines.split('\n').map(parseJSON) : [];
}
export async function pullStatus() {
  return parseJSON(await dockerCommand('pull-status'));
}
export function imageReference(row) {
  if (row.repository && row.repository !== '<none>') {
    if (row.tag && row.tag !== '<none>') return row.repository + ':' + row.tag;
    if (row.digest && row.digest !== '<none>') return row.repository + '@' + row.digest;
  }
  return row.id;
}

// The engine overview also counts networks and volumes for its links to those pages. A count that
// can't be read is left out (null); it never fails the overview.
async function engineInfo() {
  const count = (kind) => dockerList(kind).then((rows) => rows.length, () => null);
  const [info, networks, volumes] = await Promise.all([dockerCommand('info'), count('networks'), count('volumes')]);
  return { ...parseJSON(info), networks, volumes };
}

export async function readDockerPage(kind) {
  const [probe, scripts, guard] = await Promise.all([dockerCommand('probe'), call('rc', 'list', { name: 'dockerd' }),
    readGuardStatus('dockerd').catch(() => null)]);
  const installed = parseJSON(probe), service = scripts.dockerd;
  const processRunning = service?.running == null ? null : Boolean(Number(service.running));
  const running = guard?.running ?? processRunning;
  const state = { ...installed, service, running, processRunning, starting: Boolean(guard?.starting) };
  if (!state.client || !state.daemon || state.starting || running === false) return state;
  try {
    const data = kind === 'info' ? await engineInfo() : await dockerList(kind);
    return { ...state, data, running: true };
  } catch (error) {
    return { ...state, error, running: null };
  }
}
