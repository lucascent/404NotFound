import { tr, MessageError } from '../i18n/language.js';
import { call, callMany, currentSession, unwrap, UbusError } from './ubus.js';
import { ipaddr } from './validate.js';
import { historyOperation, isLostReply, prepareSave } from './historyTransactions.js';
import { applyGuard, previewGuard, riskyEditsOnLegacy, showGuardFailure } from './serviceGuard.js';

const nameOf = (s) => s['.name'];
const optionKeys = (s) => Object.keys(s).filter((k) => !k.startsWith('.'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const optionValues = (s) => Object.fromEntries(optionKeys(s).map((k) => [k, s[k]]));
export async function readConfigs(configs, options) {
  const replies = await callMany(
    configs.map((config) => ['uci', 'get', { config }]),
    options,
  );
  return Object.fromEntries(
    configs.map((config, i) => [
      config,
      Object.values(unwrap(replies[i]).values).sort((a, b) => a['.index'] - b['.index']),
    ]),
  );
}
export function findSection(rows = [], name) {
  const match = /^@([\w-]+)\[(-?\d+)\]$/.exec(name);
  return match
    ? rows.filter((s) => s['.type'] === match[1]).at(Number(match[2]))
    : rows.find((s) => nameOf(s) === name);
}
export function diff(base, draft) {
  const edits = [];
  for (const [config, rows] of Object.entries(draft)) {
    const old = base[config] || [];
    const prior = new Map(old.map((s) => [nameOf(s), s]));
    const names = rows.map(nameOf);
    for (const row of old)
      if (!names.includes(nameOf(row))) edits.push({ kind: 'remove', config, section: nameOf(row) });
    for (const row of rows) {
      const section = nameOf(row),
        before = prior.get(section);
      if (!before) {
        edits.push({
          kind: 'add',
          config,
          section,
          type: row['.type'],
          anonymous: row['.anonymous'],
          values: optionValues(row),
        });
        continue;
      }
      const values = Object.fromEntries(
        optionKeys(row)
          .filter((k) => !same(row[k], before[k]))
          .map((k) => [k, row[k]]),
      );
      const unset = optionKeys(before).filter((k) => !(k in row));
      if (Object.keys(values).length || unset.length)
        edits.push({ kind: 'set', config, section, values, unset });
    }
    const natural = [
      ...old.map(nameOf).filter((k) => names.includes(k)),
      ...names.filter((k) => !prior.has(k)),
    ];
    if (!same(natural, names)) edits.push({ kind: 'order', config, sections: names });
  }
  return edits;
}
export const countEdits = (edits) =>
  edits.reduce((sum, e) => sum + (e.kind === 'set' ? Object.keys(e.values).length + e.unset.length : 1), 0);
export function restore(base, edits = []) {
  const data = structuredClone(base);
  for (const e of edits) {
    const rows = data[e.config];
    if (!rows) continue;
    const i = rows.findIndex((s) => nameOf(s) === e.section);
    if (e.kind === 'add' && i < 0)
      rows.push({ '.name': e.section, '.type': e.type, '.anonymous': e.anonymous, ...e.values });
    if (e.kind === 'remove' && i >= 0) rows.splice(i, 1);
    if (e.kind === 'set' && i >= 0) {
      Object.assign(rows[i], e.values);
      e.unset.forEach((k) => delete rows[i][k]);
    }
    if (e.kind === 'order') {
      const byName = new Map(rows.map((s) => [nameOf(s), s]));
      data[e.config] = [
        ...e.sections.map((k) => byName.get(k)).filter(Boolean),
        ...rows.filter((s) => !e.sections.includes(nameOf(s))),
      ];
    }
  }
  return data;
}
export function changeValue(data, config, id, key, value) {
  const row = findSection(data[config], id);
  if (!row || key.startsWith('.')) return data;
  const changed = { ...row };
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) delete changed[key];
  else changed[key] = value;
  return { ...data, [config]: data[config].map((s) => (s === row ? changed : s)) };
}
export function applyAddress(input, current = location.href) {
  if (!input) return null;
  const url = new URL(input),
    from = new URL(current);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    (from.protocol === 'https:' && url.protocol === 'http:') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    (url.hostname !== from.hostname && !ipaddr(url.hostname.replace(/^\[|\]$/g, '')))
  ) {
    throw new MessageError('管理地址无效。检查地址和协议。');
  }
  return url.origin;
}
export function stageRequests(edits) {
  const calls = [],
    additions = [],
    orders = [];
  for (const e of edits) {
    const { config, section, kind } = e;
    if (kind === 'add') {
      additions.push([calls.length, e]);
      calls.push([
        'uci',
        'add',
        { config, type: e.type, ...(e.anonymous ? {} : { name: section }), values: e.values },
      ]);
    } else if (kind === 'remove') calls.push(['uci', 'delete', { config, section }]);
    else if (kind === 'order') orders.push(e);
    else {
      if (Object.keys(e.values).length) calls.push(['uci', 'set', { config, section, values: e.values }]);
      if (e.unset.length) calls.push(['uci', 'delete', { config, section, options: e.unset }]);
    }
  }
  return { calls, additions, orders };
}
export async function revertStaged(configs, options) {
  (
    await callMany(
      configs.map((config) => ['uci', 'revert', { config }]),
      options,
    )
  ).forEach(unwrap);
}
function valuesMatch(a, b) {
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && valuesMatch(a[k], b[k]))
  );
}
// Record only the touched values, so unrelated configuration never enters session storage.
export function fingerprint(data, edits, ids = {}) {
  return edits.map((e) => {
    const rows = data[e.config] || [],
      id = ids[e.config]?.[e.section] || e.section;
    if (e.kind === 'order') return rows.map(nameOf);
    const row = findSection(rows, id);
    if (!row) return null;
    if (e.kind !== 'set') return optionValues(row);
    return [...Object.keys(e.values), ...e.unset].map((k) => row[k] ?? null);
  });
}
export const matchesSnapshot = (data, txn, key) =>
  valuesMatch(fingerprint(data, txn.edits, txn.ids), txn[key]);
export async function stageAndApply(base, draft, edits, newOrigin, onPending, historyMeta, onSubmitting, confirm) {
  const configs = [...new Set(edits.map((e) => e.config))];
  const options = { sid: currentSession()?.sid };
  if (!options.sid) throw new UbusError(6);
  const staged = await call('uci', 'changes', {}, options);
  const pending = Object.keys(staged.changes || {}).filter(config => staged.changes[config].length);
  if (pending.length) throw new MessageError('原生界面有待应用的配置（{0}）。请在“未保存的配置”中处理后再保存，本页草稿已保留。', pending.join(', '));
  const live = await readConfigs(configs, options);
  if (!valuesMatch(fingerprint(live, edits), fingerprint(base, edits)))
    throw new MessageError('路由器上的设置已更改。刷新本页并核对草稿后再保存。');
  const { calls, additions, orders } = stageRequests(edits);
  const ids = {};
  let submitted = false, record, ownedChanges;
  try {
    const results = await callMany(calls, options);
    results.forEach(unwrap);
    for (const [i, e] of additions) (ids[e.config] ||= {})[e.section] = results[i].section;
    // rpcd chooses anonymous IDs. A reorder that uses them must follow the add replies.
    if (orders.length)
      (
        await callMany(
          orders.map((e) => [
            'uci',
            'order',
            { config: e.config, sections: e.sections.map((k) => ids[e.config]?.[k] || k) },
          ]),
          options,
        )
      ).forEach(unwrap);
    const after = fingerprint(draft, edits).map((v, i) =>
      edits[i].kind === 'order' ? v.map((k) => ids[edits[i].config]?.[k] || k) : v,
    );
    const request = { service: 'uci', action: 'apply', configs };
    // rpcd has staged the full candidate in this session. The device evaluates that
    // candidate directly, including anonymous sections, without sending secrets again.
    ownedChanges = (await call('uci', 'changes', {}, options)).changes || {};
    const proof = await previewGuard(request, confirm, { options, legacyRisk: riskyEditsOnLegacy(edits) });
    if (historyMeta) record = await prepareSave(historyMeta, configs, options);
    const txn = {
      historyToken: record?.token,
      historyWarning: record?.warning,
      edits,
      configs,
      ids,
      before: fingerprint(base, edits),
      after,
      newOrigin,
      deadline: Date.now() + 90000,
    };
    onSubmitting?.(txn);
    submitted = true;
    try {
      if (record?.token) {
        const response = await historyOperation('record', { phase: 'apply', token: record.token,
          ...(proof && { guardToken: proof.token, guardChoice: proof.choice }) }, options);
        txn.historyWarning ||= response.warning;
        if (response.nativeOnly) txn.historyToken = undefined;
      } else if (proof) await applyGuard(request, proof, confirm, options);
      else await call('uci', 'apply', { rollback: true, timeout: 90 }, options);
    } catch (error) {
      // A lost reply can mean the router already switched address. Let its rollback timer decide.
      if (!isLostReply(error)) {
        submitted = false;
        throw error;
      }
    }
    onPending(txn);
    return txn;
  } catch (error) {
    if (!submitted) {
      onSubmitting?.(null);
      if (record?.token) {
        try { await historyOperation('record', { phase: 'cancel', token: record.token }, options); } catch { /* reservation expires */ }
      }
      try {
        // Another native page might stage more edits while the confirmation is open.
        // Keep a package's whole delta when its owner can no longer be distinguished.
        const currentChanges = ownedChanges && (await call('uci', 'changes', {}, options)).changes;
        const ours = currentChanges
          ? configs.filter(config => !currentChanges[config]?.length || valuesMatch(ownedChanges[config], currentChanges[config]))
          : configs;
        if (ours.length) await revertStaged(ours, options);
        if (ours.length !== configs.length)
          throw new MessageError('暂存配置已在其他页面更改。请核对未应用的配置，草稿已保留。');
      } catch (cleanupError) {
        if (cleanupError instanceof MessageError) throw cleanupError;
        throw new MessageError('写入中断，未能清理暂存配置。重新登录后可从草稿重试。');
      }
    }
    await showGuardFailure(error, confirm);
    throw error;
  }
}
export async function confirmApply(txn, { sid, timeout = 2500 } = {}) {
  // A new origin establishes its own rpcd session. Never forward this tab's session ID.
  if (txn.newOrigin && txn.newOrigin !== location.origin && !__PANEL_SIMULATOR__)
    throw new MessageError('请在新地址登录并确认。');
  const options = { sid, timeout, checkSession: false, endpoint: '/ubus' };
  if (txn.historyToken) {
    const result = await historyOperation(txn.historyRestore ? 'restore' : 'record', {
      phase: 'confirm', token: txn.historyToken,
    }, options);
    if (result.status === 'rolledBack') throw new MessageError('配置已回滚');
    if (txn.historyRestore && result.status !== 'confirmed')
      throw new MessageError('配置恢复尚未完成。请恢复连接后点重试。');
    return result;
  }
  return call('uci', 'confirm', {}, options);
}
function ownsDelta(txn, config, [kind, name, key]) {
  const ids = txn.ids[config] || {};
  return txn.edits.some((edit) => {
    if (edit.config !== config) return false;
    if (kind === 'order') return edit.kind === 'order' && edit.sections.some((k) => (ids[k] || k) === name);
    if ((ids[edit.section] || edit.section) !== name) return false;
    if (kind === 'add') return edit.kind === 'add';
    if (edit.kind === 'remove') return kind === 'remove' && key == null;
    return (
      ['set', 'remove', 'list-add', 'list-del'].includes(kind) &&
      (Object.hasOwn(edit.values || {}, key) || edit.unset?.includes(key))
    );
  });
}
export async function verifyOutcome(txn) {
  if (txn.historyRestore) {
    const result = await historyOperation('restore', { phase: 'status', token: txn.historyToken });
    if (result.status === 'finishing') {
      try {
        const retried = await historyOperation('restore', { phase: 'confirm', token: txn.historyToken });
        return retried.status === 'confirmed' ? 'confirmed' : 'finishing';
      } catch { return 'finishing'; }
    }
    return ['rolledBack', 'confirmed'].includes(result.status) ? result.status : 'unknown';
  }
  // The browser deadline can arrive a network round trip before rpcd's timer.
  // Close any still-active transaction before comparing the committed state.
  try {
    if (txn.historyToken) {
      const result = await historyOperation('record', { phase: 'rollback', token: txn.historyToken });
      if (result.status === 'confirmed') return 'confirmed';
      if (result.status === 'pending') return 'unknown';
    } else await call('uci', 'rollback', {}, { checkSession: false });
  } catch (error) {
    if (error.code !== 5) throw error;
  }
  const changes = (await call('uci', 'changes')).changes || {};
  const restored = txn.configs.filter((k) => changes[k]?.length);
  if (restored.length) {
    // Another tab may use the same rpcd session. Never discard a delta it added.
    if (restored.some((k) => !changes[k].every((delta) => ownsDelta(txn, k, delta)))) return 'unknown';
    if (!matchesSnapshot(await readConfigs(txn.configs), txn, 'after')) return 'unknown';
    await revertStaged(restored);
  }
  const data = await readConfigs(txn.configs);
  if (matchesSnapshot(data, txn, 'before')) return 'rolledBack';
  if (matchesSnapshot(data, txn, 'after')) return 'confirmed';
  return 'unknown';
}
