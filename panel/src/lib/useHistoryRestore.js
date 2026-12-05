import { useEffect, useRef, useState } from 'react';
import { msg } from '../i18n/language.js';
import { useFeedback } from '../ui/Feedback.jsx';
import { historyOperation, historyToken, historyWarning, isLostReply, restorationAddress } from './historyTransactions.js';
import { blockNavigation } from './route.js';
import { read, write } from './storage.js';
import { currentSession } from './ubus.js';
import { applyAddress } from './uci.js';
import { useApplyMonitor } from './useApplyMonitor.js';
import { previewGuard, showGuardFailure } from './serviceGuard.js';

export function useHistoryRestore(onComplete) {
  const { confirm, toast } = useFeedback();
  const session = currentSession(), key = 'openwrt-panel.draft.restore.' + session?.username;
  const [txn, setTxn] = useState(() => read(key) || null);
  const [outcome, setOutcome] = useState(null), [busy, setBusy] = useState(false);
  const [addressRequest, setAddressRequest] = useState(null);
  const locked = useRef(false), redirecting = useRef(false), resolveAddress = useRef(null);
  const done = useRef(onComplete);
  done.current = onComplete;
  useEffect(() => () => resolveAddress.current?.(null), []);
  useEffect(() => {
    if (!txn && !busy) return;
    const leave = () => false;
    const unload = (e) => {
      if (!redirecting.current) { e.preventDefault(); e.returnValue = ''; }
    };
    const unblock = blockNavigation(leave);
    window.addEventListener('beforeunload', unload);
    return () => { unblock(); window.removeEventListener('beforeunload', unload); };
  }, [txn, busy]);
  useApplyMonitor(txn, session?.sid, redirecting, async (status, warning) => {
    setTxn(null);
    if (status === 'confirmed') {
      write(key, null);
      const issue = warning || txn.historyWarning;
      toast(issue ? msg(historyWarning(issue)) : msg('已保存并生效'), issue ? 'error' : 'success');
      await done.current?.(status);
    } else {
      setOutcome({ status, txn });
      if (status === 'rolledBack') await done.current?.(status);
    }
  });
  async function begin({ id, path, fingerprint, current, target }) {
    if (locked.current || txn || outcome) return false;
    locked.current = true;
    setBusy(true);
    try {
      let newOrigin = restorationAddress(current, target, path, location.origin);
      if (newOrigin === '') {
        newOrigin = await new Promise((resolve) => {
          resolveAddress.current = resolve;
          setAddressRequest({ finish: (url) => {
            setAddressRequest(null);
            resolveAddress.current = null;
            resolve(url);
          } });
        });
        if (!newOrigin) return false;
      } else if (newOrigin && !(await confirm({
        title: msg('更改管理地址？'), body: msg('应用后需在 90 秒内通过 {0} 确认设置。', newOrigin),
        action: msg('更改地址'),
      }))) return false;
      newOrigin = applyAddress(newOrigin);
      const request = { service: 'history', action: 'restore', id, path: path || '', expected: fingerprint };
      const proof = await previewGuard(request, confirm);
      const token = historyToken();
      const t = { historyRestore: true, historyToken: token, newOrigin, deadline: Date.now() + 90000 };
      // A reload can happen after rpcd has applied the change but before the response.
      // Persist only the transaction token; the router owns all file data and snapshots.
      write(key, t);
      try {
        const response = await historyOperation('restore', { phase: 'begin', token, id, path: request.path, expected: fingerprint,
          ...(proof && { guardToken: proof.token, guardChoice: proof.choice }) }, { timeout: 30000 });
        if (response.status === 'confirmed') {
          write(key, null);
          await done.current?.('confirmed');
          return true;
        }
        if (Number.isFinite(response.remaining)) t.deadline = Date.now() + Math.min(90, response.remaining) * 1000;
        if (response.warning) t.historyWarning = response.warning;
      } catch (e) {
        if (!isLostReply(e)) {
          write(key, null);
          if (e.reason === 'stale') await done.current?.('stale');
          await showGuardFailure(e, confirm);
          throw e;
        }
      }
      write(key, t);
      setTxn(t);
      return true;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return { begin, form: {
    errors: {}, dirty: 0, busy, txn, outcome, addressRequest,
    acknowledge: () => { setOutcome(null); write(key, null); },
    checkOutcome: () => { if (outcome) { setOutcome(null); setTxn({ ...outcome.txn }); } },
  } };
}
