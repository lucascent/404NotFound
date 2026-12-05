import { MessageError, resolveMessage, tr } from '../i18n/language.js';
import { read, write, clearDrafts } from './storage.js';

const SESSION = 'openwrt-panel.session';
const ANONYMOUS = '0'.repeat(32);
const messages = [
  '成功',
  '命令无效',
  '参数不正确',
  '方法不存在',
  '找不到对象',
  '没有数据',
  '没有权限',
  '请求超时',
  '不支持此操作',
  '路由器发生错误',
  '连接失败',
];
export class UbusError extends MessageError {
  constructor(code, detail = '', message) {
    super(message || (code === -32002 ? '访问被拒绝' : messages[code]) || '路由器返回了无法识别的响应');
    this.code = code;
    this.diagnostic = detail;
  }
  get detail() { return resolveMessage(this.diagnostic); }
}
export function describeError(error) {
  if (error instanceof UbusError && [7, 10].includes(error.code)) return tr('无法连接到路由器。检查网络后重试。');
  return tr(error?.message || '读取失败。稍后重试。');
}
export const currentSession = () => read(SESSION);
// Only the clicked, same-origin settings page receives the signed-in session.
// Drafts and pending confirmations belong to the original tab.
export function openPanelSettings(href, browser = window) {
  if (!/^#\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/.test(href)) return false;
  const session = currentSession();
  if (!session?.sid) return false;
  const tab = browser.open('about:blank', '_blank');
  if (!tab) return false;
  try {
    tab.opener = null;
    tab.sessionStorage.clear();
    tab.sessionStorage.setItem(SESSION, JSON.stringify(session));
    tab.location.replace(new URL(href, browser.location.href).href);
    return true;
  } catch {
    tab.close();
    return false;
  }
}
const access = ['session', 'access', { scope: 'ubus', object: 'session', function: 'access' }];
let id = 0;
function expire(sid) {
  if (!sid || sid !== currentSession()?.sid) return;
  write('openwrt-panel.expired', true);
  write(SESSION, null);
  globalThis.dispatchEvent(new Event('panel-session-expired'));
}
export function decode(reply) {
  if (reply?.error) return new UbusError(reply.error.code, reply.error.message);
  if (!Array.isArray(reply?.result) || !Number.isInteger(reply.result[0]))
    return new UbusError(-1, 'Invalid JSON-RPC result');
  return reply.result[0] === 0 ? (reply.result[1] ?? {}) : new UbusError(reply.result[0]);
}
async function exchange(requests, batch, { timeout = 15000, endpoint = '/ubus' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    let url = endpoint;
    if (import.meta.env?.DEV && __PANEL_SIMULATOR__ && endpoint === '/ubus') {
      const { mockUrl } = await import('./mock/client.js');
      url = mockUrl();
    }
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
      body: JSON.stringify(batch ? requests : requests[0]),
    });
    if (!response.ok) throw new UbusError(10, 'HTTP ' + response.status);
    const data = await response.json();
    const replies = new Map((Array.isArray(data) ? data : [data]).map(r => [r.id, r]));
    return requests.map(r => decode(replies.get(r.id)));
  } catch (error) {
    if (error instanceof UbusError) throw error;
    throw new UbusError(controller.signal.aborted ? 7 : 10, String(error));
  } finally {
    clearTimeout(timer);
  }
}
const request = (sid, [object, method, args = {}]) => ({
  jsonrpc: '2.0',
  id: ++id,
  method: 'call',
  params: [sid, object, method, args],
});
async function invoke(calls, batch, options = {}) {
  if (!calls.length) return [];
  const sid = options.sid ?? currentSession()?.sid ?? ANONYMOUS;
  const results = await exchange(
    calls.map(c => request(sid, c)),
    batch,
    options,
  );
  if (sid !== ANONYMOUS && options.checkSession !== false) {
    if (results.some(x => x?.code === -32002)) expire(sid);
    else if (results.some(x => x?.code === 6)) {
      // A denied operation is not proof that the session itself has expired.
      const [probe] = await exchange([request(sid, access)], false).catch(() => []);
      // A transport failure on the probe must not erase successful siblings in the batch.
      if (probe?.access === false || [-32002, 4, 6].includes(probe?.code)) expire(sid);
    }
  }
  return results;
}
export function callMany(calls, options) {
  return invoke(calls, true, options);
}
export function unwrap(result) {
  if (result instanceof Error) throw result;
  return result;
}
export async function call(object, method, args = {}, options = {}) {
  return unwrap((await invoke([[object, method, args]], false, options))[0]);
}
export async function login(username, password) {
  let reply;
  try {
    reply = await call('session', 'login', { username, password, timeout: 3600 }, { sid: ANONYMOUS });
  } catch (error) {
    if ([6, -32002].includes(error.code)) throw new UbusError(6, error.detail, '用户名或密码不正确');
    throw error;
  }
  if (!/^[0-9a-f]{32}$/i.test(reply.ubus_rpc_session) || reply.ubus_rpc_session === ANONYMOUS)
    throw new UbusError(-1);
  const session = { username, sid: reply.ubus_rpc_session };
  write(SESSION, session);
  write('openwrt-panel.expired', null);
  return session;
}
export async function checkSession() {
  const session = currentSession();
  if (!session) return null;
  const [result] = await invoke([access], false, { sid: session.sid, checkSession: false });
  if (result?.access === false || [-32002, 4, 6].includes(result?.code)) {
    expire(session.sid);
    return null;
  }
  unwrap(result);
  return currentSession();
}
export function forgetSession() {
  clearDrafts();
  write(SESSION, null);
  write('openwrt-panel.expired', null);
}
export async function logout() {
  try {
    await call('session', 'destroy');
  } finally {
    forgetSession();
  }
}
