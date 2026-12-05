import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { diffSnapshots, parseSnapshot, sectionEntries, sizeOf, uciPackageName } from '../configDiff.js';
import { isHistoryPath } from '../historyPaths.js';
import { BASELINE_META, loadSample, serializeSnapshot } from './historySample.js';
import { tarGzip } from './archive.js';

const configDir = '/etc/config/';
const hex = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(16).toString('hex');
const own = (a, k) => Object.hasOwn(a, k);
const keysOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
const optionKeys = s => Object.keys(s).filter(k => !k.startsWith('.'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameContent = (a, b) => a === b || (a != null && b != null && Buffer.from(a).equals(Buffer.from(b)));
const modeOf = path => path === '/etc/rc.local' ? 0o755 : 0o600;

function parsed(raw) {
  const contents = Object.create(null);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const [path, value] of Object.entries(raw)) {
    if (typeof value === 'string' && !value.includes('\0')) { contents[path] = value; continue; }
    const bytes = Buffer.from(value);
    if (!bytes.includes(0)) {
      try { contents[path] = decoder.decode(bytes); continue; } catch { /* opaque bytes stay in the archive */ }
    }
    contents[path] = { opaque: true, size: bytes.length, hash: hex(bytes) };
  }
  return parseSnapshot(contents);
}

function asSnapshot(configs, textFiles) {
  const result = { uci: Object.create(null), files: Object.fromEntries(Object.entries(textFiles).filter(([p]) => !uciPackageName(p))) };
  for (const [name, rows] of Object.entries(configs)) {
    if (!Array.isArray(rows)) continue;
    const counts = Object.create(null), sections = Object.create(null);
    for (const row of rows) {
      const type = row['.type'], n = counts[type] || 0;
      counts[type] = n + 1;
      const id = row['.anonymous'] ? '@' + type + '[' + n + ']' : row['.name'];
      sections[id] = { '.type': type, ...Object.fromEntries(optionKeys(row).map(k => [k, row[k]])) };
    }
    result.uci[name] = sections;
  }
  return result;
}

// Replay only the differences between a fixture and its present on top of this simulated router.
// Other pages retain their own initial settings, and the latest historical version matches them.
function historicalFixture(actual, present, archived) {
  const state = structuredClone(actual);
  for (const name of keysOf(present.uci, archived.uci)) {
    const from = present.uci[name] || {}, to = archived.uci[name] || {};
    const rows = state.uci[name] ||= {};
    for (const id of keysOf(from, to)) {
      if (!to[id]) delete rows[id];
      else if (!from[id]) rows[id] = structuredClone(to[id]);
      else {
        for (const k of keysOf(from[id], to[id])) {
          if (same(from[id][k], to[id][k])) continue;
          const row = rows[id] ||= { '.type': to[id]['.type'] };
          if (own(to[id], k)) row[k] = structuredClone(to[id][k]);
          else delete row[k];
        }
      }
    }
  }
  for (const path of keysOf(present.files, archived.files)) {
    if (present.files[path] === archived.files[path]) continue;
    if (own(archived.files, path)) state.files[path] = archived.files[path];
    else delete state.files[path];
  }
  return state;
}

function asRows(sections, currentRows) {
  const taken = new Set();
  return sectionEntries(sections).map(([id, row]) => {
    const type = row['.type'], anonymous = id.startsWith('@');
    const index = anonymous ? Number(id.match(/\[(\d+)\]$/)?.[1]) : -1;
    const old = currentRows.filter(r => r['.type'] === type)[index];
    let key = anonymous && old?.['.anonymous'] ? old['.name'] : anonymous ? null : id;
    if (!key || taken.has(key)) key = 'cfg' + token().slice(0, 8);
    taken.add(key);
    return { '.name': key, '.type': type, '.anonymous': anonymous,
      ...Object.fromEntries(optionKeys(row).map(k => [k, row[k]])) };
  });
}

export function configFileText(name, rows) {
  return serializeSnapshot(asSnapshot({ [name]: rows }, {}))[configDir + name];
}

export function configFileRows(path, data, currentRows) {
  const name = uciPackageName(path);
  const snapshot = parsed({ [path]: data });
  return asRows(snapshot.uci[name] || {}, currentRows);
}

// The interactive demo starts at the latest example save. All simulated pages and rpcd
// methods then read this same device. Low-level router fixtures keep their original defaults.
export function seedDemoRouter(configs, device) {
  const sample = loadSample(), base = asSnapshot(configs, device.historyTexts());
  const demo = historicalFixture(base, sample.baseline.snapshot, sample.current);
  for (const [name, sections] of Object.entries(demo.uci)) {
    if (!same(base.uci[name], sections)) configs[name] = asRows(sections, configs[name] || []);
  }
  for (const [path, value] of Object.entries(demo.files))
    if (!sameContent(base.files[path], value)) device.writeText(path, value);
}

export function mockHistory({ configs, device, now, native, legacy = false, demo = false }) {
  const archive = new Map(), downloads = new Map(), finished = new Map();
  let rows = [], active = null, reference, baseline, baselineMeta, warning;
  function current(staged = {}) {
    const raw = device.historyTexts();
    for (const [name, rows] of Object.entries(staged)) raw[configDir + name] = configFileText(name, rows);
    return raw;
  }
  function manifest(raw) {
    const paths = Object.keys(raw).sort().map(path => {
      const data = raw[path], hash = hex(data);
      if (!archive.has(hash)) archive.set(hash, { data, bytes: gzipSync(data).length });
      return { path, hash, mode: modeOf(path), size: Buffer.byteLength(data) };
    });
    return { paths, fingerprint: hex(paths.map(p => p.path + '\0' + p.hash + '\0').join('')) };
  }
  const rawOf = m => Object.fromEntries(m.paths.map(p => [p.path, archive.get(p.hash).data]));
  function summary(before, after) {
    const diff = diffSnapshots(parsed(rawOf(before)), parsed(rawOf(after)));
    return {
      count: diff.count,
      paths: [...diff.configs.map(c => configDir + c.name), ...diff.files.map(f => f.path)],
      terms: [...new Set(diff.configs.flatMap(c => c.sections.flatMap(s => [s.type, s.id, ...s.options.map(o => o.name)])))],
    };
  }
  const blank = () => ({ count: 0, paths: [], terms: [] });
  const liveId = m => rows.find(r => !['password', 'rollback'].includes(r.kind) && r.after?.fingerprint === m.fingerprint)?.id
    ?? (baseline?.fingerprint === m.fingerprint ? 'baseline' : null);
  const byId = id => id === 'baseline' ? (baseline && { after: baseline, before: baseline }) : rows.find(x => x.id === id);
  const metadata = ({ before, after, ...meta }) => meta;
  const stamp = () => new Date(now()).toISOString();
  function collect() {
    const used = new Set();
    for (const m of [baseline, reference, active?.before, active?.attempt, active?.target,
      ...rows.flatMap(r => [r.before, r.after])])
      for (const p of m?.paths || []) used.add(p.hash);
    for (const h of archive.keys()) if (!used.has(h)) archive.delete(h);
  }
  function footprint(candidate, head) {
    const unique = new Map(), blobs = new Set();
    const all = [baseline, head, ...candidate.flatMap(r => [r.before, r.after])].filter(Boolean);
    for (const m of all) {
      if (unique.has(m.fingerprint)) continue;
      unique.set(m.fingerprint, gzipSync(JSON.stringify(m)).length);
      for (const p of m.paths) blobs.add(p.hash);
    }
    return [...unique.values()].reduce((n, v) => n + v, gzipSync(JSON.stringify(candidate.map(metadata))).length)
      + [...blobs].reduce((n, h) => n + archive.get(h).bytes, 0);
  }
  function add(meta, before, after) {
    const metadataOnly = ['password', 'service'].includes(meta.kind);
    const entry = { id: token(), time: stamp(), ...meta, summary: metadataOnly ? blank() : summary(before, after) };
    if (!metadataOnly) Object.assign(entry, { before, after });
    const nextHead = metadataOnly || meta.kind === 'rollback' ? reference : after;
    const candidate = [entry, ...rows].slice(0, 200);
    while (candidate.length > 1 && footprint(candidate, nextHead) > 2_000_000) candidate.pop();
    if (footprint(candidate, nextHead) > 2_000_000) { warning = 'quota'; return { warning }; }
    rows = candidate;
    reference = nextHead;
    warning = null;
    return { id: entry.id };
  }
  function seed() {
    const data = asSnapshot(configs, device.historyTexts());
    reference = manifest(current());
    if (legacy) return;
    if (!demo) {
      baseline = reference;
      baselineMeta = { ...BASELINE_META, createdAt: stamp(), fingerprint: reference.fingerprint, size: sizeOf(data) };
      return;
    }
    const sample = loadSample(), versions = new WeakMap();
    function project(s) {
      if (!versions.has(s)) versions.set(s, manifest(serializeSnapshot(historicalFixture(data, sample.current, s))));
      return versions.get(s);
    }
    baseline = project(sample.baseline.snapshot);
    const { snapshot, ...meta } = sample.baseline;
    baselineMeta = { ...meta, size: sizeOf(parsed(rawOf(baseline))), fingerprint: baseline.fingerprint };
    for (const { before, snapshot: after, current: _, changes, ...meta } of sample.entries.toReversed()) {
      if (meta.kind !== 'baseline') add(meta, project(before), project(after));
    }
    reference = manifest(current());
    collect();
  }
  function observe(live) {
    if (!active && live.fingerprint !== reference.fingerprint) add({ kind: 'external' }, reference, live);
  }
  function end(status, meta, after) {
    const tx = active;
    const result = meta ? add(meta, tx.before, after) : {};
    const answer = { status, ...result };
    finished.set(tx.token, { sid: tx.sid, answer });
    if (finished.size > 32) finished.delete(finished.keys().next().value);
    active = null;
    collect();
    return answer;
  }
  const resultMeta = tx => ({ ...tx.meta, kind: tx.kind, confirmed: Math.max(0, Math.round((now() - tx.start) / 1000)) });
  function expire() {
    if (!active || active.deadline > now()) return;
    if (!active.applied) { end('rolledBack'); return; }
    const live = manifest(current());
    const accepted = active.hasUci && live.fingerprint === active.attempt.fingerprint
      && active.kind === 'save' && live.fingerprint !== active.before.fingerprint;
    end(accepted ? 'confirmed' : 'rolledBack', accepted ? resultMeta(active) : { ...active.meta, kind: 'rollback' }, active.attempt);
  }
  function nativeCall(method, args, ctx) {
    try { native(method, args, ctx); return null; }
    catch (err) { return { error: 'uci', code: err.code || 9 }; }
  }
  function start(a, ctx, kind, before, attempt) {
    if (!/^[0-9a-f]{32}$/.test(a.token || '')) return { error: 'invalid' };
    active = { token: a.token, sid: ctx.sid, start: now(), deadline: now() + 90_000, before, attempt, kind,
      meta: { page: a.page || 'changes', tab: a.tab || undefined, object: a.object || undefined, user: ctx.s.username },
      applied: false, hasUci: true };
    return { token: a.token, status: 'pending', remaining: 90 };
  }
  function applyActive(ctx) {
    if (active.hasUci) {
      const err = nativeCall('apply', { rollback: true, timeout: 90 }, ctx);
      if (err) { end('rolledBack'); return err; }
    }
    active.start = now();
    active.deadline = now() + 90_000;
    active.applied = true;
    return { status: 'pending', token: active.token, remaining: 90 };
  }
  function record(a, ctx) {
    if (a.phase === 'password') {
      if (active) return { error: 'busy' };
      return add({ kind: 'password', page: a.page, tab: a.tab, user: ctx.s.username }, null, null);
    }
    if (a.phase === 'file') {
      if (active) return { error: 'busy' };
      const paths = a.path ? [a.path] : a.paths || [];
      if (paths.some(path => !isHistoryPath(path))) return { error: 'invalid' };
      const raw = current(), live = manifest(raw);
      if (paths.length) {
        const other = { ...raw }, prior = rawOf(reference);
        for (const path of paths) {
          if (own(prior, path)) other[path] = prior[path];
          else delete other[path];
        }
        observe(manifest(other));
      }
      if (live.fingerprint === reference.fingerprint) return {};
      return add({ kind: 'file', page: a.page, tab: a.tab, object: a.object, user: ctx.s.username }, reference, live);
    }
    if (!active && a.phase === 'prepare') {
      const live = manifest(current());
      observe(live);
      return start(a, ctx, 'save', live, manifest(current(ctx.s.staged)));
    }
    return advance(a, ctx);
  }
  function advance(a, ctx) {
    const known = finished.get(a.token);
    if (known) return known.sid === ctx.sid ? known.answer : { error: 'denied' };
    if (!active) return { error: 'missing', code: 5 };
    if (active.token !== a.token) return { error: 'busy', code: 6 };
    if (active.sid !== ctx.sid) return { error: 'denied', code: 6 };
    if (a.phase === 'status' || a.phase === 'begin' || a.phase === 'prepare')
      return { status: 'pending', token: a.token, remaining: Math.ceil((active.deadline - now()) / 1000) };
    if (a.phase === 'apply') return active.applied ? { status: 'pending', token: a.token } : applyActive(ctx);
    if (a.phase === 'cancel' || a.phase === 'rollback') {
      if (active.applied && active.hasUci) nativeCall('rollback', {}, ctx);
      return end('rolledBack', active.applied ? { ...active.meta, kind: 'rollback' } : null, active.attempt);
    }
    if (a.phase !== 'confirm' || !active.applied) return { error: 'invalid' };
    if (ctx.mode === 'rollback') return { error: 'uci', code: 6 };
    if (active.kind === 'restore') {
      const present = device.historyTexts();
      if (active.texts.some(path => !sameContent(present[path], active.textBefore[path]) && !sameContent(present[path], active.textAfter[path])))
        return { error: 'conflict' };
    }
    if (active.hasUci && !active.uciConfirmed) {
      const err = nativeCall('confirm', {}, ctx);
      if (err) return err;
      active.uciConfirmed = true;
    }
    if (active.kind === 'restore') {
      for (const path of active.texts) {
        const desired = active.textAfter[path];
        if (desired === undefined) device.removeBlob(path);
        else device.writeText(path, desired);
      }
      for (const k of active.removeConfigs) delete configs[k];
    }
    return end('confirmed', resultMeta(active), manifest(current()));
  }
  function restore(a, ctx) {
    if (a.phase !== 'begin' || active || finished.has(a.token)) return advance(a, ctx);
    const source = byId(a.id)?.after;
    if (!source) return { error: 'missing' };
    const before = manifest(current());
    observe(before);
    if (a.expected !== before.fingerprint) return { error: 'stale' };
    if (Object.keys(ctx.s.changes).length) return { error: 'busy' };
    const from = rawOf(before), to = rawOf(source);
    const union = keysOf(from, to);
    if (a.path && !union.includes(a.path)) return { error: 'path' };
    const changed = (a.path ? [a.path] : union).filter(k => from[k] !== to[k]);
    if (!changed.length) return { status: 'confirmed' };
    const resultRaw = { ...from }, staged = {}, removed = [], texts = [];
    for (const path of changed) {
      if (own(to, path)) resultRaw[path] = to[path];
      else delete resultRaw[path];
      const name = uciPackageName(path);
      if (!name) { texts.push(path); continue; }
      const targetConfig = parsed(own(to, path) ? { [path]: to[path] } : {});
      if (targetConfig.invalid?.[path]) return { error: 'invalid' };
      if (!own(to, path)) removed.push(name);
      staged[name] = asRows(targetConfig.uci[name] || {}, configs[name] || []);
    }
    const begun = start(a, ctx, 'restore', before, manifest(resultRaw));
    if (begun.error) return begun;
    Object.assign(active, { target: source, hasUci: Object.keys(staged).length > 0, texts, textBefore: from, textAfter: to,
      removeConfigs: removed, meta: { page: 'changes', object: a.path || undefined, target: a.id, user: ctx.s.username } });
    for (const [key, stagedRows] of Object.entries(staged)) {
      ctx.s.staged[key] = stagedRows;
      ctx.s.changes[key] = [['restore', key]];
    }
    return applyActive(ctx);
  }
  seed();
  function rpc(method, a, ctx) {
    expire();
    if (method === 'record') return record(a, ctx);
    if (method === 'restore') return restore(a, ctx);
    if (method === 'export' && a.release) {
      const path = '/tmp/openwrt-panel-history-export/' + a.release;
      if (downloads.get(path)?.sid === ctx.sid) downloads.delete(path);
      return {};
    }
    const live = manifest(current());
    if (method === 'list' || method === 'check') observe(live);
    const currentId = liveId(live), info = { currentId, baselineAvailable: !!baseline,
      reason: baseline ? 'firstboot' : 'legacy', ...(warning && { warning }) };
    if (method === 'check') return { ...info, fingerprint: live.fingerprint };
    if (method === 'baseline') return { available: !!baseline, ...baselineMeta, ...info };
    if (method === 'list') {
      const items = rows.map(metadata);
      if (baseline) items.push({ id: 'baseline', kind: 'baseline', time: baselineMeta.createdAt, summary: blank() });
      const offset = Math.max(0, a.offset || 0), limit = Math.min(200, Math.max(1, a.limit || 30));
      return { entries: items.slice(offset, offset + limit).map(r => ({ ...r, current: r.id === currentId })), total: items.length, keep: 200, ...info };
    }
    const version = a.id === 'current' ? live : byId(a.id)?.[a.side === 'before' ? 'before' : 'after'];
    if (!version) return { error: 'not_found' };
    if (a.fingerprint && a.fingerprint !== version.fingerprint) return { error: 'conflict' };
    if (method === 'get') {
      if (!a.path) return version;
      const p = version.paths.find(p => p.path === a.path);
      if (!p) return { error: 'missing' };
      const bytes = Buffer.from(archive.get(p.hash).data), offset = a.offset || 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length) return { error: 'offset' };
      const next = Math.min(bytes.length, offset + 24 * 1024);
      return { data: bytes.subarray(offset, next).toString('base64'), offset, next: next < bytes.length ? next : null, hash: p.hash };
    }
    if (method !== 'export') return { error: 'invalid' };
    const path = '/tmp/openwrt-panel-history-export/' + token() + '.tar.gz';
    for (const [p, e] of downloads) if (e.expiry < now()) downloads.delete(p);
    const time = (a.id === 'baseline' ? baselineMeta.createdAt : byId(a.id)?.time) || stamp();
    const filename = 'openwrt-config-' + time.slice(0, 10).replaceAll('-', '') + '-' + time.slice(11, 16).replace(':', '') + '.tar.gz';
    const data = tarGzip(version.paths.map(p => ({ ...p, data: archive.get(p.hash).data })));
    downloads.set(path, { data, sid: ctx.sid, expiry: now() + 300_000 });
    return { filename, path };
  }
  function candidate(id, path) {
    const source = byId(id)?.after;
    if (!source) return {};
    const target = rawOf(source), live = current(), staged = {};
    for (const p of path ? [path] : keysOf(live, target)) {
      const name = uciPackageName(p);
      if (name && !sameContent(live[p], target[p]))
        staged[name] = target[p] == null ? [] : configFileRows(p, target[p], configs[name] || []);
    }
    return staged;
  }
  return { rpc, candidate, canPreview: id => Boolean(byId(id)?.after),
    service: meta => add({ ...meta, kind: 'service' }, null, null), download(path, sid) {
    const file = downloads.get(path);
    if (!file || file.sid !== sid || file.expiry <= now()) throw Object.assign(Error('Denied'), { code: 6 });
    return { body: file.data, type: 'application/gzip' };
  } };
}
