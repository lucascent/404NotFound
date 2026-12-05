import { getLanguage, tr, msg } from '../i18n/language.js';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  applyAddress,
  changeValue,
  countEdits,
  diff,
  findSection,
  readConfigs,
  restore,
  stageAndApply,
} from './uci.js';
import { currentSession, describeError } from './ubus.js';
import { read, write } from './storage.js';
import { blockNavigation, parseHash } from './route.js';
import { historyWarning } from './historyTransactions.js';
import { useApplyMonitor } from './useApplyMonitor.js';
import { GuardDismissed } from './serviceGuard.js';
import { useFeedback } from '../ui/Feedback.jsx';

const emptyCheck = () => ({});
export function useUciForm(configs, { page, validate = emptyCheck, onApplied } = {}) {
  const { confirm, toast } = useFeedback();
  const user = currentSession();
  const key = 'openwrt-panel.draft.' + JSON.stringify([user?.username, page || configs.join(',')]);
  const configKey = configs.join(',');
  const [base, setBase] = useState(null),
    [draft, setDraft] = useState(null),
    [error, setError] = useState(null);
  const [txn, setTxn] = useState(() => read(key)?.txn || null),
    [outcome, setOutcome] = useState(null);
  const [busy, setBusy] = useState(false),
    [reading, setReading] = useState(false);
  const serial = useRef(0),
    locked = useRef(false);
  const edits = useMemo(() => (base && draft ? diff(base, draft) : []), [base, draft]);
  const dirty = countEdits(edits);
  const redirecting = useRef(false);
  const language = getLanguage();
  const errors = useMemo(() => (draft ? validate(draft, base) : {}), [draft, base, validate, language]);
  const latest = useRef({});
  latest.current = { txn, edits, onApplied, toast, user, dirty, outcome };
  const load = useCallback(
    async (discard = false, onlyClean = false) => {
      const n = ++serial.current;
      setReading(true);
      try {
        const data = await readConfigs(configKey.split(','));
        if (n !== serial.current || (onlyClean && latest.current.dirty)) return;
        const stored = discard ? null : read(key);
        setBase(data);
        setDraft(restore(data, stored?.edits));
        setError(null);
      } catch (e) {
        if (n === serial.current) setError(e);
      } finally {
        if (n === serial.current) setReading(false);
      }
    },
    [configKey, key],
  );
  useEffect(() => {
    load();
    const refreshClean = () => {
      if (!latest.current.dirty && !latest.current.txn && !latest.current.outcome && !locked.current) load(false,true);
    };
    window.addEventListener('panel-plugin-return', refreshClean);
    return () => {
      window.removeEventListener('panel-plugin-return', refreshClean);
      serial.current++;
    };
  }, [load]);
  useLayoutEffect(() => {
    if (base && !txn && !outcome) write(key, dirty ? { edits } : null);
  }, [base, dirty, edits, key, txn, outcome]);
  const revert = useCallback(() => {
    setDraft(base);
    write(key, null);
  }, [base, key]);
  useEffect(() => {
    if (!dirty && !txn && !busy) return;
    const leave = async () => {
      if (txn || busy) return false;
      if (
        !(await confirm({
          title: msg('离开此页？'),
          body: msg('未保存的 {0} 项更改会丢失。', dirty),
          action: msg('放弃并离开'),
          danger: true,
        }))
      )
        return false;
      revert();
      return true;
    };
    const unload = (e) => {
      if (redirecting.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const unblock = blockNavigation(leave);
    window.addEventListener('beforeunload', unload);
    return () => {
      unblock();
      window.removeEventListener('beforeunload', unload);
    };
  }, [dirty, txn, busy, confirm, revert]);
  const reset = useCallback(async () => {
    write(key, null);
    setBase(null);
    setDraft(null);
    setTxn(null);
    setOutcome(null);
    await load(true);
  }, [key, load]);
  useApplyMonitor(txn, user?.sid, redirecting, async (status, warning) => {
    if (status === 'confirmed') {
      await reset();
      try {
        await latest.current.onApplied?.(txn.edits);
        const alert = warning || txn.historyWarning;
        latest.current.toast(alert ? msg(historyWarning(alert)) : msg('已保存并生效'), alert ? 'error' : 'success');
      } catch (e) {
        if (e instanceof GuardDismissed) latest.current.toast(msg('配置已保存。后续服务操作已取消。'));
        else latest.current.toast(msg('配置已保存。{0}', () => describeError(e)), 'error');
      }
    } else {
      setTxn(null);
      setOutcome({ status, txn });
      write(key, { edits: txn.edits, txn });
    }
  });
  const save = async ({ newAddress } = {}) => {
    if (locked.current || txn || !dirty || Object.keys(errors).length) return;
    locked.current = true;
    setBusy(true);
    try {
      const origin = applyAddress(newAddress);
      if (
        origin &&
        !(await confirm({
          title: msg('更改管理地址？'),
          body: msg('应用后需在 90 秒内通过 {0} 确认设置。', origin),
          action: msg('更改地址'),
        }))
      )
        return;
      const route = parseHash(location.hash);
      const affected = edits.filter((edit) => edit.section);
      const first = affected[0];
      const single = first && affected.every((e) => e.config === first.config && e.section === first.section);
      const row = single && (findSection(draft[first.config], first.section) || findSection(base[first.config], first.section));
      const object = row ? (row['.anonymous'] ? row.name : row['.name']) : '';
      const meta = { page: route.page, tab: route.tab || '', object: typeof object === 'string' ? object : '' };
      const run = () =>
        stageAndApply(base, draft, edits, origin, (t) => {
          write(key, { edits, txn: t });
          setTxn(t);
        }, meta, (t) => write(key, t ? { edits, txn: t } : { edits }), confirm);
      if (navigator.locks) await navigator.locks.request('openwrt-panel-uci', run);
      else await run();
    } catch (e) {
      if (!(e instanceof GuardDismissed)) toast(() => describeError(e), 'error');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const set = (config, id, k, v) => setDraft((d) => changeValue(d, config, id, k, v));
  function add(config, type, values = {}, name) {
    const id = name || '~' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
    setDraft((d) => ({
      ...d,
      [config]: [...d[config], { '.name': id, '.type': type, '.anonymous': !name, ...values }],
    }));
    return id;
  }
  return {
    loading: !base && !error,
    reading,
    error,
    busy,
    dirty,
    errors,
    edits,
    txn,
    outcome,
    base,
    draft,
    save,
    revert,
    reload: () => load(),
    acknowledge: reset,
    checkOutcome: async () => {
      if (outcome) {
        setOutcome(null);
        setTxn({ ...outcome.txn });
      }
    },
    sections: (c, t) => (draft?.[c] || []).filter((s) => !t || s['.type'] === t),
    get: (c, id, k) => findSection(draft?.[c], id)?.[k],
    changed: (c, id, k) => {
      const name = findSection(draft?.[c], id)?.['.name'];
      return edits.some(
        (e) =>
          e.config === c &&
          e.section === name &&
          (e.kind === 'add' || (e.kind === 'set' && (Object.hasOwn(e.values, k) || e.unset.includes(k)))),
      );
    },
    set: (...args) => (args.length === 3 ? set(configs[0], ...args) : set(...args)),
    add,
    remove: (c, id) => setDraft((d) => ({ ...d, [c]: d[c].filter((s) => s['.name'] !== id) })),
    move: (c, id, to) =>
      setDraft((d) => {
        const rows = [...d[c]],
          i = rows.findIndex((s) => s['.name'] === id);
        if (i < 0 || to < 0 || to >= rows.length) return d;
        rows.splice(to, 0, rows.splice(i, 1)[0]);
        return { ...d, [c]: rows };
      }),
  };
}
