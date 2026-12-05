import { useEffect, useRef } from 'react';
import { confirmApply, verifyOutcome } from './uci.js';
import { transactionAddress } from './historyTransactions.js';

// Ordinary saves and restores share the probe/confirm timing and address handoff.
export function useApplyMonitor(txn, sid, redirecting, onFinish) {
  const finish = useRef(onFinish);
  finish.current = onFinish;
  useEffect(() => {
    if (!txn) return;
    let live = true, timer;
    const poll = async () => {
      if (!live) return;
      if (Date.now() >= txn.deadline) {
        let status = 'unknown';
        try { status = await verifyOutcome(txn); } catch { /* reconnect and retry */ }
        if (live && status === 'unknown' && Date.now() < txn.deadline + 4000) {
          timer = setTimeout(poll, 650);
        } else if (live) await finish.current(status);
        return;
      }
      const started = Date.now();
      if (txn.newOrigin && txn.newOrigin !== location.origin && !__PANEL_SIMULATOR__) {
        try {
          await fetch(txn.newOrigin + '/', {
            method: 'HEAD', mode: 'no-cors', credentials: 'omit',
            cache: 'no-store', signal: AbortSignal.timeout(1500),
          });
          if (live) {
            redirecting.current = true;
            location.assign(transactionAddress(txn));
          }
        } catch {
          if (live) timer = setTimeout(poll, 1500);
        }
        return;
      }
      let result;
      try {
        result = await confirmApply(txn, {
          sid, timeout: Math.max(1, Math.min(txn.historyToken ? 15000 : 2500, txn.deadline - started)),
        });
      } catch (e) {
        if (live && txn.historyRestore && e.reason === 'partial') {
          await finish.current('finishing');
          return;
        }
        if (live) timer = setTimeout(poll, Math.min(Math.max(0, 1000 - (Date.now() - started)), Math.max(0, txn.deadline - Date.now())));
        return;
      }
      if (live) await finish.current('confirmed', result?.warning);
    };
    timer = setTimeout(poll, Math.max(0, Math.min(4000, txn.deadline - 86000 - Date.now())));
    return () => { live = false; clearTimeout(timer); };
  }, [txn, sid, redirecting]);
}
