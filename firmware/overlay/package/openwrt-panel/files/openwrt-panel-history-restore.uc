'use strict';

import * as fs from 'fs';
import * as nativeUci from 'uci';
import * as ubus from 'ubus';
import { sha256 } from 'digest';

const uptime = () => int(split(fs.readfile('/proc/uptime') || '0', '.')[0]);
const bootId = () => trim(fs.readfile('/proc/sys/kernel/random/boot_id') || '');
const terminal = j => j?.phase == 'confirmed' || j?.phase == 'rolledBack';

function nativeCall(bus, object, method, args) {
  if (!bus) die('rpc:10');
  let result = bus.call(object, method, args);
  let code = ubus.error(true);
  if (code) die('rpc:' + code);
  return result || {};
}

function errorResult(e) {
  let key = e.message || 'io';
  if (key == 'not_found') key = 'missing';
  if (index(key, 'rpc:') == 0) return { error: 'rpc', code: int(substr(key, 4)) };
  return { error: index(['stale','busy','quota','missing','denied','invalid','conflict','partial','expired','nochange','io'], key) >= 0 ? key : 'io' };
}

function same(a, b) {
  if (type(a) != type(b)) return false;
  if (type(a) != 'array' && type(a) != 'object') return a === b;
  if (length(a) != length(b)) return false;
  if (type(a) == 'array') {
    for (let i = 0; i < length(a); i++) if (!same(a[i], b[i])) return false;
  } else {
    for (let k in keys(a)) if (!exists(b,k) || !same(a[k],b[k])) return false;
  }
  return true;
}

function opts(row) {
  let values = {};
  for (let k in keys(row || {})) if (substr(k,0,1) != '.') values[k] = row[k];
  return values;
}

function rows(values) {
  return sort(values || [], (a,b) => a['.index'] - b['.index']);
}

export function parseRaw(raw) {
  if (raw == null) return [];
  const dir = fs.mkdtemp('/tmp/.panel-uci-XXXXXX');
  if (!dir) die('io');
  let result, error;
  try {
    if (fs.writefile(dir + '/snapshot', raw) !== length(raw) || !fs.mkdir(dir + '/delta', 0700)) die('io');
    const cursor = nativeUci.cursor(dir, dir + '/delta');
    let conf = cursor.get_all('snapshot');
    if (conf == null) die('invalid');
    result = rows(values(conf));
  } catch (e) { error = e.message; }
  fs.unlink(dir + '/snapshot');
  fs.rmdir(dir + '/delta');
  fs.rmdir(dir);
  if (error) die(error);
  return result;
};

// Match named sections first. Match anonymous sections of each type by their
// contents before matching changed ones by name/position, so reordering rules
// preserves existing rpcd section IDs and produces a real UCI order operation.
function matchRows(live, goal) {
  let ids = [], used = {};
  for (let g in goal) {
    let match = null;
    for (let s in live) {
      if (used[s['.name']] || s['.type'] != g['.type'] || !!s['.anonymous'] != !!g['.anonymous']) continue;
      if (g['.anonymous'] ? same(opts(s), opts(g)) : s['.name'] == g['.name']) { match = s; break; }
    }
    push(ids, match);
    if (match) used[match['.name']] = true;
  }
  for (let i = 0; i < length(goal); i++) {
    let g = goal[i];
    if (ids[i] || !g['.anonymous']) continue;
    let match = null;
    for (let s in live) {
      if (used[s['.name']] || !s['.anonymous'] || s['.type'] != g['.type']) continue;
      if (!match) match = s;
      if (g.name && g.name === s.name) { match = s; break; }
    }
    if (match) { ids[i] = match; used[match['.name']] = true; }
  }
  return { ids, used };
}

function stageConfig(bus, sid, name, goal) {
  const send = (method, args) => nativeCall(bus, 'uci', method, { ...args, config: name, ubus_rpc_session: sid });
  const live = rows(values(send('get', {}).values));
  const matches = matchRows(live, goal);
  let order = [], natural = [], dirty = false;
  for (let s in live) {
    if (matches.used[s['.name']]) push(natural, s['.name']);
    else { send('delete', { section: s['.name'] }); dirty = true; }
  }
  for (let i = 0; i < length(goal); i++) {
    const g = goal[i], old = matches.ids[i], wanted = opts(g);
    if (!old) {
      let args = { type: g['.type'], values: wanted };
      if (!g['.anonymous']) args.name = g['.name'];
      let id = send('add', args).section;
      if (!id) die('io');
      push(order, id);
      push(natural, id);
      dirty = true;
      continue;
    }
    const id = old['.name'], existing = opts(old);
    let set = {}, unset = [];
    for (let k in keys(wanted)) if (!same(existing[k], wanted[k])) set[k] = wanted[k];
    for (let k in keys(existing)) if (!exists(wanted,k)) push(unset,k);
    if (length(unset)) { send('delete',{ section: id, options: unset }); dirty = true; }
    if (length(set)) { send('set',{ section: id, values: set }); dirty = true; }
    push(order, id);
  }
  if (!same(natural, order)) { send('order', { sections: order }); dirty = true; }
  return dirty;
}

function persist(api, journal) {
  if (api.putRestore(journal) === false || api.flush() === false) die('quota');
}

// Refuse links and special files at the final component and every directory.
// Missing, fixed text-config directories can be recreated after confirmation.
function pathState(path, createParents) {
  let directory = '', parts = split(path, '/');
  for (let i = 1; i < length(parts)-1; i++) {
    directory += '/' + parts[i];
    let s = fs.lstat(directory);
    if (!s) {
      if (!createParents) continue;
      if (!fs.mkdir(directory, 0755)) die('io');
    } else if (s.type != 'directory') die('denied');
  }
  let state = fs.lstat(path);
  if (state && state.type != 'file') die('denied');
  return state;
}

function replaceText(path, content, mode, token) {
  let existing = pathState(path, content != null);
  if (content == null) { if (existing && !fs.unlink(path)) die('io'); return; }
  const dir = fs.dirname(path), tmp = dir + '/.panel-history-' + token;
  const leftover = fs.lstat(tmp);
  // A process may have stopped between writing and renaming its own scratch file.
  if (leftover && (leftover.type != 'file' || leftover.nlink != 1 || !fs.unlink(tmp))) die('io');
  const f = fs.open(tmp, 'wx', 0600);
  if (!f) die('io');
  let ok = f.write(content) === length(content);
  f.close();
  if (ok && existing) ok = fs.chown(tmp, existing.uid, existing.gid);
  if (ok) ok = fs.chmod(tmp, mode & 0777);
  if (ok) ok = fs.readfile(tmp) === content;
  if (ok) ok = fs.rename(tmp, path);
  if (!ok) { fs.unlink(tmp); die('io'); }
}

// Sign the session delta before apply. rpcd puts these staged changes back
// on timeout. Clear them only when the same session still has exactly ours.
const deltaSignature = delta => sha256(sprintf('%J',delta));

function clearOwnDelta(j, sid) {
  if (!sid || !j.deltas) return;
  try {
    const b = ubus.connect();
    let deltas = nativeCall(b,'uci','changes',{ ubus_rpc_session: sid }).changes || {};
    for (let k in keys(j.deltas)) {
      if (length(deltas[k] || []) && deltaSignature(deltas[k]) == j.deltas[k])
        nativeCall(b,'uci','revert',{config:k,ubus_rpc_session:sid});
    }
  } catch (e) { /* another session or unavailable after an address change */ }
}

function cleanPlaceholders(j, api) {
  for (let path in j.created || []) {
    if (api.uciPackage(path) && fs.realpath(path) == path && fs.lstat(path)?.type == 'file' &&
        fs.readfile(path) === '') fs.unlink(path);
  }
}

function meta(j, api) {
  return { token:j.token, txn:j.token, page:'changes', tab:j.target == 'baseline' ? 'baseline' : 'history',
    object:j.path || '', path:j.path || '', target:j.target, targetTime:j.targetTime,
    confirmed:max(0,min(90,j.confirmedAt ? j.confirmedAt - j.start : uptime() - j.start)), user:j.user };
}

function end(j, api, kind) {
  let after = kind == 'restore' ? api.captureCurrent().manifest : j.attempt;
  let res = api.recordRestore(j.before, after, meta(j,api), kind);
  let result = { token:j.token, user:j.user, phase:kind == 'restore' ? 'confirmed' : 'rolledBack',
    deltas:kind == 'rollback' ? j.deltas : null, warning:res?.warning };
  api.unpin(j.token);
  persist(api,result);
  return result;
}

function finishFiles(j,api) {
  const current = api.captureCurrent().manifest;
  for (let path in keys(j.files)) {
    const targetHash = j.files[path], expected = j.originalFiles[path];
    if (!api.allowed(path)) die('denied');
    if (current[path] == targetHash) continue;
    if (current[path] != expected) die('conflict');
    const content = targetHash ? api.contents(targetHash) : null;
    if (targetHash && content == null) die('partial');
    // For a missing/removed UCI package the only direct filesystem operation
    // needed is creating an empty container or removing its confirmed empty file.
    let bytes = content;
    if (api.uciPackage(path) && content != null) {
      if (length(parseRaw(content))) die('invalid');
      bytes = '';
    }
    replaceText(path, bytes, j.modes[path] ?? api.mode(path), j.token);
    const live = fs.lstat(path);
    if (bytes == null ? !!live : !live || fs.readfile(path) !== bytes) die('partial');
  }
  if (exists(j.files,'/etc/crontabs/root') && fs.access('/etc/init.d/cron','x'))
    system(['/etc/init.d/cron','reload']);
  return end(j,api,'restore');
}

function state(j) {
  return { status:terminal(j) ? j.phase : j.phase == 'finishing' || j.phase == 'confirming' ? 'finishing' : 'pending',
    remaining:max(0, min(90, j.deadline - uptime())), ...(j.warning ? {warning:j.warning} : {}) };
}

function unchanged(now, expected, paths) {
  for (let p in paths) if (now[p] != expected[p]) return false;
  return true;
}

function equivalentConfig(rawA, rawB) {
  const a = parseRaw(rawA), b = parseRaw(rawB);
  if (length(a) != length(b)) return false;
  for (let i = 0; i < length(a); i++) {
    if (a[i]['.type'] != b[i]['.type'] || !!a[i]['.anonymous'] != !!b[i]['.anonymous'] ||
        (!a[i]['.anonymous'] && a[i]['.name'] != b[i]['.name']) || !same(opts(a[i]), opts(b[i]))) return false;
  }
  return true;
}

// Recover the gap between the native apply and the durable acknowledgement. Raw
// UCI formatting may change on commit, so compare sections, names, order and values.
function appliedState(j,api) {
  const live = api.captureCurrent().manifest;
  j.applied = {};
  for (let p in j.configPaths) {
    const raw = pathState(p,false) ? fs.readfile(p) : null;
    const wanted = j.attempt[p] ? api.contents(j.attempt[p]) : null;
    if (!equivalentConfig(raw,wanted)) return false;
    j.applied[p] = live[p] || null;
    if (exists(j.files,p)) j.originalFiles[p] = live[p] || null;
  }
  j.phase = 'pending';
  persist(api,j);
  return true;
}

// Native apply snapshots live in /var/run. A restart can leave committed UCI
// changes without the timer which reverted them. Only roll back packages that
// still exactly match this operation's attempt, in a fresh, narrowly scoped
// rpcd session. A later change made by a different writer stays intact.
function recoverVolatileRollback(j, api, actual) {
  let lost = [];
  for (let p in j.configPaths) {
    if (actual[p] == j.before[p]) continue;
    if (j.applied && exists(j.applied,p)) {
      if (actual[p] != j.applied[p]) continue;
    } else {
      const bytes = actual[p] ? api.contents(actual[p]) : null;
      const wanted = j.attempt[p] ? api.contents(j.attempt[p]) : null;
      if (!equivalentConfig(bytes, wanted)) continue;
    }
    push(lost,p);
  }
  if (!length(lost)) return true;
  const b = ubus.connect();
  let sid, applied = false, ok = false;
  try {
    sid = nativeCall(b,'session','create',{timeout:120}).ubus_rpc_session;
    if (!sid) die('io');
    let rights = [];
    for (let p in lost) {
      let name = api.uciPackage(p);
      if (!name || !api.allowed(p) || !pathState(p,false)) die('stale');
      push(rights,[name,'read'],[name,'write']);
    }
    nativeCall(b,'session','grant',{ubus_rpc_session:sid,scope:'uci',objects:rights});
    let dirty = false;
    for (let p in lost) {
      const old = j.before[p] ? api.contents(j.before[p]) : null;
      if (stageConfig(b,sid,api.uciPackage(p),parseRaw(old))) dirty = true;
    }
    const fresh = api.captureCurrent().manifest;
    if (!unchanged(fresh,actual,lost)) die('stale');
    if (dirty) {
      nativeCall(b,'uci','apply',{ubus_rpc_session:sid,rollback:true,timeout:90});
      applied = true;
    }
    for (let p in lost) {
      const old = j.before[p] ? api.contents(j.before[p]) : null;
      if (!equivalentConfig(fs.readfile(p),old)) die('io');
    }
    if (applied) nativeCall(b,'uci','confirm',{ubus_rpc_session:sid});
    applied = false;
    for (let p in lost) if (!j.before[p] && pathState(p,false) && !length(parseRaw(fs.readfile(p)))) fs.unlink(p);
    ok = true;
  } catch (e) {
    if (applied) { try { nativeCall(b,'uci','rollback',{ubus_rpc_session:sid}); } catch (_) {} }
  }
  if (sid) { try { nativeCall(b,'session','destroy',{ubus_rpc_session:sid}); } catch (_) {} }
  return ok;
}

export function reconcile(api) {
  const j = api.getRestore();
  if (!j || terminal(j)) return false;
  if (j.phase == 'applying' && j.boot == bootId() && uptime() < j.deadline) appliedState(j,api);
  if (j.phase == 'finishing') {
    try { finishFiles(j,api); return false; } catch (e) { return true; }
  }
  const rebooted = j.boot != bootId();
  if (!rebooted && uptime() < j.deadline + 1) return true;
  const live = api.captureCurrent().manifest;
  if (!rebooted && j.phase == 'confirming' && j.uci && j.applied && unchanged(live,j.applied,keys(j.applied))) {
    // The user had already authorized this confirmation. A lost confirm reply
    // can be resumed only if rpcd kept all the applied UCI files past its timer.
    j.phase = 'finishing';
    persist(api,j);
    try { finishFiles(j,api); return false; } catch (e) { return true; }
  }
  cleanPlaceholders(j,api);
  const actual = api.captureCurrent().manifest;
  if (j.uci && j.phase != 'staging' && !unchanged(actual, j.before, j.configPaths)) {
    if (!rebooted && uptime() < j.deadline + 2) return true;
    if (!recoverVolatileRollback(j,api,actual)) return true;
  }
  if (j.phase == 'staging') {
    // Staging never called uci.apply. It does not represent a rollback attempt.
    api.unpin(j.token);
    persist(api,{token:j.token,user:j.user,phase:'rolledBack',deltas:j.deltas});
  } else end(j,api,'rollback');
  return false;
};

function armExpiry() {
  // The deadline is checked against monotonic uptime on every request as well.
  // Reconcile even if the browser never returns, without a resident daemon.
  system(['/usr/libexec/openwrt-panel-history-expire','transaction']);
}

function begin(req,api) {
  const current = api.captureCurrent();
  if (!match(req.expected || '', /^[0-9a-f]{64}$/) || current.fingerprint != req.expected) die('stale');
  const target = api.snapshot(req.id);
  if (!target?.manifest) die('missing');
  const before = current.manifest, desired = target.manifest, path = req.path || '';
  const paths = path ? [path] : keys({...before,...desired});
  if (path && (!api.allowed(path) || (!exists(before,path) && !exists(desired,path)))) die('denied');
  const scope = filter(paths, p => before[p] != desired[p]);
  if (!length(scope)) die('nochange');
  const b = ubus.connect(), sid = api.session.sid;
  if (!sid) die('denied');
  const existing = nativeCall(b, 'uci', 'changes', { ubus_rpc_session:sid }).changes || {};
  for (let k in keys(existing)) if (length(existing[k])) die('busy');
  const j = { phase:'staging', token:req.token, user:api.session.user, sidHash:sha256(sid), boot:bootId(), start:uptime(),
    deadline:uptime()+90, before, attempt:{...before}, target:req.id, targetTime:target.time || target.meta?.time,
    path, files:{}, originalFiles:{}, modes:{}, created:[], configPaths:[], deltas:{}, uci:false };
  let packages = {}, staged = [], createdHere = [];
  // Validate every target and parse all UCI texts before changing even one file.
  for (let p in scope) {
    if (!api.allowed(p)) die('denied');
    pathState(p,false);
    const name = api.uciPackage(p);
    if (desired[p]) j.attempt[p] = desired[p]; else delete j.attempt[p];
    if (!name) {
      j.files[p] = desired[p] || null;
      j.originalFiles[p] = before[p] || null;
      j.modes[p] = target.modes?.[p] ?? api.mode(p);
      continue;
    }
    for (let right in ['read','write']) {
      const grant = nativeCall(b,'session','access',{ubus_rpc_session:sid,scope:'uci',object:name,function:right});
      if (!grant.access) die('denied');
    }
    const bytes = desired[p] ? api.contents(desired[p]) : null;
    if (desired[p] && bytes == null) die('missing');
    const goal = parseRaw(bytes);
    if (!before[p] && !length(goal)) {
      j.files[p] = desired[p]; j.originalFiles[p] = null;
      j.modes[p] = target.modes?.[p] ?? 0600;
      continue;
    }
    packages[name] = goal;
    if (!before[p]) {
      push(j.created,p);
      j.modes[p] = target.modes?.[p] ?? 0600;
    }
    if (!desired[p]) j.files[p] = null;
    push(j.configPaths,p);
  }
  try {
    if (api.pin(j.token,[before,j.attempt]) === false) die('quota');
    persist(api,j);
  } catch(e) {
    api.unpin(j.token);
    api.putRestore(null);
    die(e.message);
  }
  armExpiry();
  try {
    for (let p in j.created) {
      const f = fs.open(p,'wx',j.modes[p] & 0777);
      if (!f) die('stale');
      f.close();
      push(createdHere,p);
    }
    for (let name in keys(packages)) {
      push(staged,name);
      if (stageConfig(b,sid,name,packages[name])) j.uci = true;
    }
    const delta = nativeCall(b,'uci','changes',{ubus_rpc_session:sid}).changes || {};
    for (let name in staged) if (length(delta[name] || [])) j.deltas[name] = deltaSignature(delta[name]);
    if (!j.uci && !length(j.files)) die('nochange');
    const reread = api.captureCurrent().manifest;
    for (let p in scope) {
      if (index(createdHere,p) >= 0 ? fs.readfile(p) !== '' : before[p] != reread[p]) die('stale');
    }
    j.phase = 'applying';
    const stagedFor = uptime() - j.start;
    j.start = uptime(); j.deadline = j.start + 90;
    persist(api,j);
    if (stagedFor >= 2) armExpiry();
    if (j.uci) nativeCall(b,'uci','apply',{ubus_rpc_session:sid,rollback:true,timeout:90});
  } catch(e) {
    if (j.phase == 'applying' && (e.message == 'rpc:7' || e.message == 'rpc:10')) return state(j);
    for (let name in staged) {
      try { nativeCall(b,'uci','revert',{config:name,ubus_rpc_session:sid}); } catch (_) {}
    }
    cleanPlaceholders({created:createdHere},api);
    api.unpin(j.token);
    persist(api,null);
    die(e.message);
  }
  // If native serialization could not represent a target value, leave the apply
  // unconfirmed. Reconciliation and rpcd's deadline protect the original files.
  try { appliedState(j,api); }
  catch (e) {
    // The durable 'applying' marker precedes uci.apply. A later read can retry
    // the snapshot; the client must keep ownership even if this refresh failed.
    return {status:'pending',remaining:max(0,j.deadline-uptime())};
  }
  return state(j);
}

export function restoreRequest(req,api) {
  try {
    if (req.phase == 'reconcile') return { active:reconcile(api) };
    if (!match(req.token || '',/^[0-9a-f]{32}$/) || !api.session?.user) die('denied');
    let active = reconcile(api), j = api.getRestore();
    if (req.phase == 'begin') {
      if (j?.token == req.token && j.user == api.session.user) return state(j);
      if (active) die('busy');
      return begin(req,api);
    }
    if (!j || j.token != req.token || j.user != api.session.user) die('missing');
    if (j.phase == 'rolledBack') clearOwnDelta(j,api.session.sid);
    if (req.phase == 'status' || terminal(j)) return state(j);
    if (req.phase != 'confirm') die('invalid');
    if (j.phase == 'finishing') return state(finishFiles(j,api));
    // Native UCI checks its applying session. Protect text-only transactions
    // identically; an owner logging in at a new address reclaims the native SID.
    if (j.sidHash && (!api.session.sid || sha256(api.session.sid) != j.sidHash)) die('denied');
    if ((j.phase != 'pending' && j.phase != 'confirming') || uptime() >= j.deadline || j.boot != bootId()) die('expired');
    const current = api.captureCurrent().manifest;
    if (!unchanged(current,j.applied || {},keys(j.applied || {}))) die('conflict');
    if (!unchanged(current,j.originalFiles,keys(j.files))) die('conflict');
    if (j.uci) {
      j.phase = 'confirming'; j.confirmedAt = uptime();
      persist(api,j);
      try {
        nativeCall(ubus.connect(),'uci','confirm',{ubus_rpc_session:api.session.sid});
      } catch (e) {
        // A definitive refusal leaves native rollback armed. Only a transport
        // timeout/lost reply makes the native outcome genuinely ambiguous.
        if (e.message != 'rpc:7' && e.message != 'rpc:10') {
          j.phase = 'pending'; delete j.confirmedAt; persist(api,j);
        }
        die(e.message);
      }
    } else j.confirmedAt = uptime();
    j.phase = 'finishing';
    persist(api,j);
    return state(finishFiles(j,api));
  } catch (e) {
    const journal = api.getRestore?.();
    if (req.phase == 'confirm' && journal?.phase == 'finishing' && journal?.token == req.token &&
        journal.user == api.session?.user) return {error:'partial',status:'finishing'};
    return errorResult(e);
  }
};
