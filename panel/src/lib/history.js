import { MessageError } from '../i18n/language.js';
import { download } from './fs.js';
import { call } from './ubus.js';
import { diffSnapshots, parseSnapshot, sizeOf, uciPackageName } from './configDiff.js';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

export const HISTORY_PAGE = 30;
const errors = {
  quota: '配置记录空间不足，未能保存完整版本。',
  conflict: '配置已变化，请刷新差异后重试。',
  denied: '当前账户没有执行此操作的权限。',
  not_found: '该版本已不存在，请刷新配置记录。',
  invalid: '无法读取这个配置版本。',
  busy: '路由器正在处理另一项配置操作，请稍后重试。',
  io: '读取配置记录失败，请重试。',
};

export async function historyCall(method, args = {}) {
  const result = await call('panel.history', method, args);
  if (result.error) {
    const error = new MessageError(errors[result.error] || errors.io);
    error.code = result.error;
    throw error;
  }
  return result;
}

function invalid() {
  return new MessageError('无法读取这个配置版本。');
}
const reference = (id, side = 'after') => ({ id, side });

// A reader lives only while this authenticated history page is mounted. Index
// records contain no values. Only requested immutable blobs enter its cache.
export function createHistoryReader(rpc = historyCall) {
  const pages = new Map(),
    blobs = new Map(),
    loading = new Map();
  let bytes = 0;
  const cacheSize = (value) => (typeof value === 'string' ? value.length * 2 : 128);
  function remember(hash, value) {
    const cost = cacheSize(value);
    if (cost > 4 * 1024 * 1024) return;
    while (bytes + cost > 4 * 1024 * 1024) {
      const oldest = blobs.keys().next().value;
      bytes -= cacheSize(blobs.get(oldest));
      blobs.delete(oldest);
    }
    blobs.set(hash, value);
    bytes += cost;
  }
  async function summary(entry) {
    if (!entry.summary?.partial) return entry;
    const paths = [],
      terms = [];
    let offset = 0;
    for (;;) {
      const part = await rpc('list', { metaId: entry.id, offset });
      if (!Array.isArray(part.paths) || !Array.isArray(part.terms)) throw invalid();
      paths.push(...part.paths);
      terms.push(...part.terms);
      if (part.next == null) break;
      if (!Number.isSafeInteger(part.next) || part.next <= offset) throw invalid();
      offset = part.next;
    }
    return { ...entry, summary: { ...entry.summary, paths, terms, partial: false } };
  }
  async function list(limit) {
    let offset = 0,
      page;
    const entries = [];
    do {
      if (!pages.has(offset)) {
        const result = await rpc('list', { offset, limit: HISTORY_PAGE });
        if (!Array.isArray(result.entries) || !Number.isInteger(result.total)) throw invalid();
        const entries = [];
        for (const entry of result.entries) entries.push(await summary(entry));
        pages.set(offset, { ...result, entries });
      }
      page = pages.get(offset);
      entries.push(...page.entries);
      offset += page.entries.length;
      if (!page.entries.length) break;
    } while (offset < page.total && offset < limit);
    return { ...pages.get(0), entries: [...new Map(entries.map((entry) => [entry.id, entry])).values()] };
  }
  async function manifest(ref) {
    const data = await rpc('get', ref);
    if (typeof data.fingerprint !== 'string' || !Array.isArray(data.paths)) throw invalid();
    const paths = [...data.paths];
    let next = data.next,
      offset = 0;
    while (next != null) {
      if (!Number.isSafeInteger(next) || next <= offset || next !== paths.length) throw invalid();
      offset = next;
      const part = await rpc('get', { ...ref, offset, fingerprint: data.fingerprint });
      if (part.fingerprint !== data.fingerprint || !Array.isArray(part.paths)) throw invalid();
      paths.push(...part.paths);
      next = part.next;
    }
    return { ...ref, fingerprint: data.fingerprint, paths };
  }
  async function readBlob(version, file) {
    const { hash, size, path } = file;
    if (!Number.isSafeInteger(size) || size < 0 || !/^[0-9a-f]{64}$/.test(hash)) throw invalid();
    if (blobs.has(hash)) return blobs.get(hash);
    if (loading.has(hash)) return loading.get(hash);
    const request = (async () => {
      // Stream the decoder across chunk boundaries and always verify the original bytes,
      // even when there is no safe text preview for this particular file.
      let offset = 0,
        opaque = false;
      const digest = sha256.create();
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }),
        chunks = [];
      function decode(buffer, stream) {
        if (opaque) return;
        try {
          const text = decoder.decode(buffer, { stream });
          if (!text.includes('\0')) {
            chunks.push(text);
            return;
          }
        } catch {
          /* Non-UTF-8 content has no line preview. */
        }
        opaque = true;
        chunks.length = 0;
      }
      while (offset < size) {
        const part = await rpc('get', {
          id: version.id,
          side: version.side,
          path,
          offset,
          fingerprint: version.fingerprint,
        });
        if (part.hash !== hash || part.offset !== offset || typeof part.data !== 'string') throw invalid();
        const buffer = Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0));
        offset += buffer.length;
        if (!buffer.length || offset > size || part.next !== (offset === size ? null : offset))
          throw invalid();
        digest.update(buffer);
        decode(buffer, true);
      }
      decode(undefined, false);
      if (bytesToHex(digest.digest()) !== hash) throw invalid();
      const value = opaque ? { opaque: true, size, hash } : chunks.join('');
      remember(hash, value);
      return value;
    })();
    loading.set(hash, request);
    try {
      return await request;
    } finally {
      loading.delete(hash);
    }
  }
  async function contents(version, only) {
    const raw = Object.create(null);
    const files = only ? version.paths.filter((file) => only.has(file.path)) : version.paths;
    // Small batches also bound the number of helper processes on the router.
    for (let i = 0; i < files.length; i += 3) {
      await Promise.all(
        files.slice(i, i + 3).map(async (file) => {
          raw[file.path] = await readBlob(version, file);
        }),
      );
    }
    return parseSnapshot(raw);
  }
  async function pair(a, b) {
    const [left, right] = await Promise.all([manifest(a), manifest(b)]);
    const hashes = new Map(left.paths.map((file) => [file.path, file.hash]));
    const paths = new Set(hashes.keys());
    for (const file of right.paths) {
      if (hashes.get(file.path) === file.hash) paths.delete(file.path);
      else paths.add(file.path);
    }
    const [before, after] = await Promise.all([contents(left, paths), contents(right, paths)]);
    return { before, after, left, right, diff: diffSnapshots(before, after) };
  }
  return {
    list,
    async check() {
      const status = await rpc('check', {});
      const index = await list(HISTORY_PAGE);
      return { ...status, latest: index.entries[0]?.id ?? null, total: index.total };
    },
    baselineMeta: () => rpc('baseline', {}),
    change: (id) => pair(reference(id, 'before'), reference(id)),
    compare: (id) => pair(reference('current'), reference(id)),
    async baseline() {
      const meta = await rpc('baseline', {});
      if (!meta.available) return { baseline: meta };
      const result = await pair(reference('baseline'), reference('current'));
      let size = meta.size;
      // Older baseline manifests lack counts. Only UCI files are necessary to count options.
      if (!size) {
        const configs = new Set(result.left.paths.map((file) => file.path).filter(uciPackageName));
        const snapshot = await contents(result.left, configs);
        size = { ...sizeOf(snapshot), files: result.left.paths.length - configs.size };
      }
      return { ...result, baseline: { ...meta, size } };
    },
  };
}

export async function downloadVersion(id) {
  const { path, filename } = await historyCall('export', { id });
  if (
    !/^\/tmp\/openwrt-panel-history-export\/[0-9a-f]{32}\.tar\.gz$/.test(path) ||
    !/^openwrt-config-\d{8}-\d{4}\.tar\.gz$/.test(filename)
  )
    throw invalid();
  try {
    const blob = await download(path, filename);
    const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (magic[0] !== 0x1f || magic[1] !== 0x8b) throw invalid();
    return { blob, filename };
  } finally {
    // Device expiry also collects archives when a download tab is closed.
    await historyCall('export', { release: path.split('/').at(-1) }).catch(() => {});
  }
}
