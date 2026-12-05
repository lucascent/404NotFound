import { tr, MessageError } from '../i18n/language.js';
import { call, callMany, unwrap } from './ubus.js';

const object = 'luci.diskman';
export const raidMinimum = { single: 1, raid0: 2, raid1: 2, raid10: 4 };

export async function readDiskMan() {
  const [info, volumes] = (
    await callMany(
      [
        [object, 'get_disk_info'],
        [object, 'get_btrfs_info'],
      ],
      { timeout: 60000 },
    )
  ).map(unwrap);
  if (!Array.isArray(info.disks) || !Array.isArray(info.supported_fs) || !Array.isArray(volumes.pools))
    throw new MessageError('磁盘管理返回的数据不完整。');
  return { disks: info.disks, formats: [...new Set(info.supported_fs)].sort(), pools: volumes.pools };
}

export async function diskCall(method, args) {
  const result = await call(object, method, args, { timeout: 60000 });
  if (method === 'check_task') {
    if (['completed', 'running', 'failed', 'not_found'].includes(result.status)) return result;
    throw new Error(result.error || tr('磁盘管理返回的数据不完整。'));
  }
  if (result.background && !result.task_id) throw new MessageError('磁盘管理返回的数据不完整。');
  if (
    result.code !== 0 ||
    (['part_add', 'part_del'].includes(method) && /(?:^|\n)(?:Warning|Error):/i.test(result.output))
  )
    throw new Error([result.error, result.output].filter(Boolean).join('\n') || tr('磁盘操作失败。'));
  return result;
}

const alignment = 2048;
export const sectorBytes = (disk) => Number.parseInt(disk.sector_size, 10) || 512;
export const noTable = (disk) => !disk.ptable || ['-', 'unknown'].includes(disk.ptable.toLowerCase());
export const writableTable = (disk) => /^(gpt|mbr|msdos)$/i.test(disk.ptable);

export function partitionLayout(disk) {
  const sector = sectorBytes(disk);
  const count = Math.floor(disk.size / sector);
  const last = count - 1 - (/^gpt$/i.test(disk.ptable) ? Math.ceil(16384 / sector) + 1 : 0);
  const result = [];
  const gap = (first, final) => {
    if (final < first) return;
    const start = Math.ceil(Math.max(alignment, first) / alignment) * alignment;
    const end = Math.floor((Math.min(last, final) + 1) / alignment) * alignment - 1;
    result.push({
      id: 'free-' + first,
      freeSpace: true,
      first,
      final,
      size: (final - first + 1) * sector,
      start,
      end,
      canCreate: writableTable(disk) && start <= end && !disk.busy && !disk.mount,
    });
  };
  let next = 0;
  for (const part of [...(disk.partitions || [])].sort((a, b) => a.start - b.start)) {
    const first = Math.floor(part.start / sector);
    const final = first + Math.floor(part.size / sector) - 1;
    gap(next, first - 1);
    result.push({ ...part, id: part.path, first, final });
    next = Math.max(next, final + 1);
  }
  gap(next, count - 1);
  return result;
}

export function partitionRange(disk, gap, startText, endText) {
  const a = String(startText).trim(),
    b = String(endText).trim();
  const relative = /^\+(\d+(?:\.\d+)?)([KMGT]?)$/i.exec(b);
  if (!/^\d+$/.test(a) || (!relative && !/^\d+$/.test(b))) return null;
  const start = Math.ceil(Number(a) / alignment) * alignment;
  const factor = relative?.[2]
    ? 1024 ** ('KMGT'.indexOf(relative[2].toUpperCase()) + 1) / sectorBytes(disk)
    : 1;
  const requested = relative ? start + Math.floor(Number(relative[1]) * factor) - 1 : Number(b);
  const end = Math.floor((requested + 1) / alignment) * alignment - 1;
  if (
    ![start, requested, end].every(Number.isSafeInteger) ||
    Number(a) < gap.start ||
    start > end ||
    requested > gap.end ||
    end > gap.end
  )
    return null;
  return { start: String(start), end: String(end) };
}

export const membersOf = (pool) => (pool.devices || []).map((d) => (typeof d === 'string' ? { path: d } : d));
export function poolSize(pool, disks) {
  const sizes = new Map(disks.flatMap((d) => [d, ...(d.partitions || [])]).map((d) => [d.path, d.size]));
  let size = 0;
  for (const d of membersOf(pool)) {
    const m = /^([\d.]+)\s*([KMGTPE]?)i?B?$/i.exec(d.size_str || '');
    const bytes = m
      ? Number(m[1]) * 1024 ** ('KMGTPE'.indexOf(m[2].toUpperCase() || 'B') + 1)
      : sizes.get(d.path);
    if (!Number.isFinite(bytes)) return null;
    size += bytes;
  }
  return size || null;
}

export function poolCandidates(disks, pools) {
  const members = new Set(pools.flatMap((p) => membersOf(p).map((d) => d.path)));
  return disks.flatMap((disk) => {
    const sources = disk.partitions?.length ? disk.partitions : noTable(disk) ? [disk] : [];
    return sources
      .filter((d) => !members.has(d.path) && !d.mount && !d.busy && !d.protected)
      .map((d) => ({ ...d, model: disk.model }));
  });
}

export function partNumber(disk, part) {
  const suffix = part.name?.startsWith(disk.name) && part.name.slice(disk.name.length);
  const number = String(part.number ?? (suffix && suffix.replace(/^p/, '')));
  return /^[1-9]\d*$/.test(number) ? number : null;
}
