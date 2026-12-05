// Keep identifiers as data: valid UCI names include names such as "constructor".
const dictionary = () => Object.create(null);
const keys = (section) => Object.keys(section).filter((name) => !name.startsWith('.'));
const union = (a, b) => [...new Set([...a, ...b])];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const anonymous = (id) => id.startsWith('@');
export const uciPackageName = (path) => /^\/etc\/config\/([A-Za-z0-9_][A-Za-z0-9_-]*)$/.exec(path)?.[1] ?? null;

export function isSecret(name, config, type) {
  const key = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  return (
    (/(?:^|_)(?:key[1-4]?|privkey|privatekey|psk|password\d*|passwd|pwd|passphrase|secret|token|remotetoken|apikey|accesskey|authkey|credentials?)(?:$|_)/.test(
      key,
    ) &&
      !/(?:^|_)(?:public_key|key_file|key_path)(?:$|_)/.test(key)) ||
    (config === 'openclash' && key === 'address' && /subscribe/.test(type || '')) ||
    (config === 'homeproxy' && (key === 'uuid' || key === 'subscription_url')) ||
    (/^frp[cs]?$/.test(config || '') && key === 'sk')
  );
}

function sensitiveText(path, text) {
  return (
    /^\/etc\/openwrt-panel\/wifi\/.+\.pem$|^\/etc\/cloudflared\/.*\.(?:json|pem|key)$|(?:^|\/)(?:credentials?|private[-_]?key)(?:[./_-]|$)/i.test(
      path,
    ) ||
    /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:bearer|basic)\s+[A-Za-z0-9+/=_-]{6,}|:\/\/[^\s/]+:[^\s/@]+@|[?&](?:key|token|password)=/i.test(
      text,
    ) ||
    (/^\/etc\/config\/openclash\./.test(path) && /\b(?:option|o)\s+["']?address\b/i.test(text)) ||
    /(?:^|[\s"'.,{_-])(?:key[1-4]?|psk|sk|pwd|subscription_url|sae_password|[A-Za-z0-9_.-]*(?:pass(?:word|wd|phrase)|secret|token|private[-_]?key|api[-_]?key|auth[-_]?key|credentials?)[A-Za-z0-9_.-]*)["']?\s*(?:[:=]|\s+["'])/im.test(
      text,
    )
  );
}

// Tokenize the quoting, backslash continuation, comments and command separators
// accepted by libuci. Quoted pieces may be concatenated in a single word.
function* commands(source) {
  let words = [],
    word = '',
    started = false,
    quote = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\0') throw new SyntaxError('Invalid UCI text');
    if (c === '\\' && quote !== "'") {
      const next = source[++i];
      if (next === '\r' && source[i + 1] === '\n') i++;
      else if (next !== '\n' && next !== undefined) {
        word += next;
        started = true;
      }
      continue;
    }
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      started = true;
      continue;
    }
    if (c === '#') {
      const end = source.indexOf('\n', i);
      i = end < 0 ? source.length : end;
    } else if (!/\s/.test(c) && c !== ';') {
      word += c;
      started = true;
      continue;
    }
    if (started) {
      words.push(word);
      word = '';
      started = false;
    }
    if ((c === '\n' || c === ';' || c === '#') && words.length) {
      yield words;
      words = [];
    }
  }
  if (quote) throw new SyntaxError('Unterminated UCI quote');
  if (started) words.push(word);
  if (words.length) yield words;
}

export function parseUci(source) {
  const sections = dictionary(),
    counts = dictionary();
  let row,
    index = 0;
  for (const [verb, name, value, ...extra] of commands(source)) {
    if (extra.length || !name) throw new SyntaxError('Invalid UCI command');
    if (verb === 'package' || verb === 'p') {
      if (value !== undefined || !/^[A-Za-z0-9_-]+$/.test(name)) throw new SyntaxError('Invalid UCI package');
      continue;
    }
    if (verb === 'config' || verb === 'c') {
      if (!/^[!-~]+$/.test(name)) throw new SyntaxError('Invalid UCI section type');
      const n = counts[name] || 0;
      const id = value || '@' + name + '[' + n + ']';
      if (sections[id]) {
        if (sections[id]['.type'] !== name) throw new SyntaxError('Conflicting UCI section type');
        row = sections[id];
      } else {
        if (value && !/^[A-Za-z0-9_]+$/.test(value)) throw new SyntaxError('Invalid UCI section name');
        counts[name] = n + 1;
        row = sections[id] = Object.assign(dictionary(), { '.type': name, '.index': index++ });
      }
      continue;
    }
    if (!row || !/^[A-Za-z0-9_]+$/.test(name)) throw new SyntaxError('Invalid UCI option');
    if (verb === 'option' || verb === 'o') {
      // libuci ignores an empty scalar while reading a configuration file.
      if (value) row[name] = value;
    } else if (verb === 'list' || verb === 'l') {
      if (!Array.isArray(row[name])) row[name] = Object.hasOwn(row, name) ? [row[name]] : [];
      row[name].push(value ?? '');
    } else throw new SyntaxError('Unsupported UCI command');
  }
  return sections;
}

export function parseSnapshot(raw) {
  const uci = dictionary(),
    files = dictionary(),
    invalid = dictionary();
  for (const [path, text] of Object.entries(raw)) {
    const config = uciPackageName(path);
    if (!config) {
      files[path] = text;
      continue;
    }
    if (typeof text !== 'string') {
      invalid[path] = true;
      continue;
    }
    try {
      uci[config] = parseUci(text);
    } catch {
      invalid[path] = true;
    }
  }
  return { uci, files, raw, invalid };
}

export function sectionEntries(sections) {
  // Numeric section names otherwise come first in JS object enumeration.
  return Object.entries(sections).sort((a, b) => (a[1]['.index'] ?? 0) - (b[1]['.index'] ?? 0));
}

const signature = (row) =>
  JSON.stringify([
    row['.type'],
    ...keys(row)
      .sort()
      .map((k) => [k, row[k]]),
  ]);

// Anonymous @type[N] is a position, not a stable ID. Match unchanged rows,
// then rows with the same label, before pairing edited rows in file order.
function matchSections(before, after) {
  const left = sectionEntries(before),
    right = sectionEntries(after);
  const pairs = new Map(),
    used = new Set();
  function matchBy(identity) {
    const queue = new Map();
    for (const [id, row] of left) {
      if (used.has(id)) continue;
      const key = identity(id, row);
      if (key == null) continue;
      if (!queue.has(key)) queue.set(key, { ids: [], cursor: 0 });
      queue.get(key).ids.push(id);
    }
    for (const [id, row] of right) {
      if (pairs.has(id)) continue;
      const entry = queue.get(identity(id, row));
      if (!entry || entry.cursor >= entry.ids.length) continue;
      const previous = entry.ids[entry.cursor++];
      pairs.set(id, previous);
      used.add(previous);
    }
  }
  matchBy((id) => (anonymous(id) ? null : id));
  matchBy((id, row) => (anonymous(id) ? signature(row) : null));
  matchBy((id, row) => (anonymous(id) && row.name ? JSON.stringify([row['.type'], row.name]) : null));
  matchBy((id, row) => (anonymous(id) ? row['.type'] : null));
  return { left, right, pairs, used };
}

function sectionDetails(id, row) {
  const position = /^@.+\[(\d+)\]$/.exec(id);
  return {
    id,
    type: row['.type'],
    anonymous: !!position,
    label: position ? row.name : id,
    index: position ? Number(position[1]) + 1 : null,
  };
}

function diffConfig(name, before, after) {
  const { left, right, pairs, used } = matchSections(before || {}, after || {});
  const sections = [];
  let count = 0;
  for (const [id, row] of left) {
    if (used.has(id)) continue;
    sections.push({
      ...sectionDetails(id, row),
      state: 'removed',
      options: keys(row).map((k) => ({ name: k, old: row[k] })),
    });
    count++;
  }
  for (const [id, row] of right) {
    const previous = pairs.get(id);
    if (previous === undefined) {
      sections.push({
        ...sectionDetails(id, row),
        state: 'added',
        options: keys(row).map((k) => ({ name: k, new: row[k] })),
      });
      count++;
      continue;
    }
    const old = before[previous];
    const options = union(['.type', ...keys(old)], keys(row))
      .filter((k) => !same(old[k], row[k]))
      .map((k) => ({
        name: k,
        ...(Object.hasOwn(old, k) && { old: old[k] }),
        ...(Object.hasOwn(row, k) && { new: row[k] }),
        ...(old['.type'] !== row['.type'] && isSecret(k, name, old['.type']) && { sensitive: true }),
      }));
    if (options.length) {
      sections.push({ ...sectionDetails(id, row), state: 'changed', options });
      count += options.length;
    }
  }
  const previousOrder = left.map(([id]) => id).filter((id) => used.has(id));
  const newOrder = right.filter(([id]) => pairs.has(id)).map(([id]) => pairs.get(id));
  let order;
  if (!same(previousOrder, newOrder)) {
    const label = (id) => (anonymous(id) && before[id].name ? before[id].name : id);
    order = { old: previousOrder.map(label), new: newOrder.map(label) };
    count++;
  }
  const state = before ? (after ? 'changed' : 'removed') : 'added';
  if (state !== 'changed' && !count) count = 1;
  return { name, sections, order, state, count };
}

// Strip shared edges before allocating an LCS table. For a large divergent
// middle keep a valid replacement diff in bounded memory on mobile devices.
export function diffLines(a, b) {
  const x = a.match(/[^\n]*\n|[^\n]+$/g) || [],
    y = b.match(/[^\n]*\n|[^\n]+$/g) || [];
  const out = [];
  const emit = (op, line) => out.push([op, line.replace(/\r?\n$/, '')]);
  let i = 0,
    j = 0,
    m = x.length,
    n = y.length;
  while (i < m && j < n && x[i] === y[j]) {
    emit(' ', x[i++]);
    j++;
  }
  while (m > i && n > j && x[m - 1] === y[n - 1]) {
    m--;
    n--;
  }
  const width = n - j + 1,
    height = m - i + 1;
  if (width > 1 && height > 1 && width * height <= 512000) {
    const cells = new Uint32Array(width * height);
    const baseX = i,
      baseY = j;
    for (let p = m - 1; p >= i; p--)
      for (let q = n - 1; q >= j; q--) {
        const off = (p - baseX) * width + q - baseY;
        cells[off] =
          x[p] === y[q] ? cells[off + width + 1] + 1 : Math.max(cells[off + width], cells[off + 1]);
      }
    while (i < m && j < n) {
      const off = (i - baseX) * width + j - baseY;
      if (x[i] === y[j]) {
        emit(' ', x[i++]);
        j++;
      } else if (cells[off + width] >= cells[off + 1]) emit('-', x[i++]);
      else emit('+', y[j++]);
    }
  }
  while (i < m) emit('-', x[i++]);
  while (j < n) emit('+', y[j++]);
  while (i < x.length) emit(' ', x[i++]);
  return out;
}

function diffFile(path, a, b, extra = {}) {
  const state = a === undefined ? 'added' : b === undefined ? 'removed' : 'changed';
  if (a?.opaque || b?.opaque) {
    const length = (value) =>
      typeof value === 'string' ? new TextEncoder().encode(value).length : value?.size;
    return { path, state, opaque: true, oldSize: length(a), newSize: length(b), ...extra };
  }
  const lines = diffLines(a ?? '', b ?? '');
  return {
    path,
    lines,
    state,
    sensitive: sensitiveText(path, a || '') || sensitiveText(path, b || ''),
    added: lines.filter(([op]) => op === '+').length,
    removed: lines.filter(([op]) => op === '-').length,
    ...extra,
  };
}

export function diffSnapshots(a, b) {
  const configs = [],
    files = [];
  for (const name of union(Object.keys(a.uci), Object.keys(b.uci))) {
    const path = '/etc/config/' + name;
    if (a.invalid?.[path] || b.invalid?.[path]) continue;
    const config = diffConfig(name, a.uci[name], b.uci[name]);
    if (config.count) configs.push(config);
    else if (a.raw && b.raw && a.raw[path] !== b.raw[path])
      files.push(diffFile(path, a.raw[path], b.raw[path], { formatOnly: true }));
  }
  for (const path of union(Object.keys(a.invalid || {}), Object.keys(b.invalid || {}))) {
    if (!sameFile(a.raw[path], b.raw[path]))
      files.push(diffFile(path, a.raw[path], b.raw[path], { invalid: true }));
  }
  for (const path of union(Object.keys(a.files), Object.keys(b.files))) {
    if (!sameFile(a.files[path], b.files[path])) files.push(diffFile(path, a.files[path], b.files[path]));
  }
  return { configs, files, count: configs.reduce((sum, config) => sum + config.count, files.length) };
}

function sameFile(a, b) {
  return a === b || Boolean(a?.opaque && b?.opaque && a.hash === b.hash);
}

export function sizeOf(snapshot) {
  let options = 0;
  for (const config of Object.values(snapshot.uci))
    for (const row of Object.values(config)) options += keys(row).length;
  return {
    configs: Object.keys(snapshot.uci).length + Object.keys(snapshot.invalid || {}).length,
    options,
    files: Object.keys(snapshot.files).length,
  };
}
