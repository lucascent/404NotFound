import { call } from './ubus.js';
import { parseHash } from './route.js';
import { isHistoryPath } from './historyPaths.js';

export function historySource() {
  const { page, tab } = parseHash(globalThis.location?.hash || '');
  return { page, ...(tab && { tab }) };
}
function warn(reason) {
  globalThis.dispatchEvent?.(new CustomEvent('panel-history-warning', { detail: reason }));
}
export const checkHistory = () => call('panel.history', 'check', {}, { checkSession: false });

// A history error must not interrupt a successful password change, file save or its service reload.
export async function trackedWrite(path, operation, { password = false } = {}) {
  const paths = (Array.isArray(path) ? path : [path]).filter(isHistoryPath);
  if (!password && !paths.length) return operation();
  const meta = historySource();
  if (!password) await checkHistory().catch(() => {});
  const result = await operation();
  try {
    const reply = await call('panel.history', 'record', {
      phase: password ? 'password' : 'file', ...meta,
      ...(paths.length === 1 ? { path: paths[0], object: paths[0] } : paths.length ? { paths } : {}),
    }, { checkSession: false });
    if (reply.warning || reply.error) warn(reply.warning || reply.error);
  } catch {
    warn('unavailable');
  }
  return result;
}
