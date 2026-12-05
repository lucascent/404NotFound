import { partitionLayout, partitionRange, poolCandidates, raidMinimum, sectorBytes } from '../diskman.js';

const MiB = 1024 ** 2,
  GiB = 1024 ** 3;
const formats = ['btrfs', 'ext2', 'ext3', 'ext4', 'exfat', 'f2fs', 'fat16', 'fat32', 'ntfs', 'swap', 'xfs'];
const poolId = '2f985f80-b261-4d12-8df9-7ed421c2c690';
const ok = { code: 0 };
const fail = (error) => ({ code: 1, error });
function partition(disk, number, start, size, fs_type, mount = '') {
  const name = disk + (/\d$/.test(disk) ? 'p' : '') + number;
  return {
    name,
    path: '/dev/' + name,
    number,
    start,
    size,
    fs_type,
    mount,
    protected: mount === '/',
    busy: false,
  };
}
function disk(name, model, gib, partitions = [], ptable = 'GPT') {
  return {
    name,
    path: '/dev/' + name,
    model,
    serial: 'DM-' + name.toUpperCase() + '-001',
    size: gib * GiB,
    sector_size: '512/4096',
    temp: '32℃',
    ptable,
    health: 'PASSED',
    rpm: 'Solid State Device',
    sata_ver: name.startsWith('nvme') ? 'NVMe 1.4' : 'SATA 3.3',
    partitions,
  };
}

export function createDiskManMock(now = Date.now) {
  const disks = [
    disk('nvme0n1', 'System NVMe', 64, [partition('nvme0n1', 1, MiB, 2 * GiB, 'ext4', '/')]),
    disk('sda', 'Warehouse SSD', 128, [
      partition('sda', 1, MiB, 32 * GiB, 'ext4', '/mnt/data'),
      partition('sda', 2, 40 * GiB, 32 * GiB, 'btrfs'),
      partition('sda', 3, 80 * GiB, 8 * GiB, 'unknown'),
    ]),
    disk('sdb', 'Mirror SSD', 64, [
      partition('sdb', 1, MiB, 32 * GiB, 'btrfs'),
      partition('sdb', 2, 40 * GiB, 8 * GiB, 'unknown'),
    ]),
    disk('sdc', 'External SSD A', 32, [], '-'),
    disk('sdd', 'External SSD B', 32, [], '-'),
  ];
  let pools = [
    {
      label: 'Archive',
      uuid: poolId,
      devices: ['/dev/sda2', '/dev/sdb1'].map((path) => ({ path, size_str: '32.00GiB' })),
      mounted: false,
    },
  ];
  const jobs = new Map();
  let sequence = 0;
  const devices = () => disks.flatMap((d) => [d, ...d.partitions]);
  const find = (path) => devices().find((d) => d.path === path);
  const member = (path) => pools.find((p) => p.devices.some((d) => d.path === path));
  function advance() {
    for (const job of jobs.values())
      if (job.finish && now() >= job.until) {
        job.finish();
        job.finish = null;
      }
  }
  function background(output, finish) {
    const id = 'task-' + String(++sequence).padStart(6, '0');
    jobs.set(id, { output, finish, until: now() + 1700 });
    return { ...ok, background: true, task_id: id };
  }
  function unmount(d) {
    d.mount = '';
    const p = member(d.path);
    if (p) {
      if (p.mounted_device) find(p.mounted_device).mount = '';
      Object.assign(p, { mounted: false, mount: '', mounted_device: '' });
    }
  }
  function rpc(method, a = {}) {
    advance();
    const d = disks.find((d) => d.path === a.device),
      device = find(a.device),
      pool = member(a.device);
    switch (method) {
      case 'get_disk_info': {
        const out = structuredClone(disks);
        for (const child of out.flatMap((disk) => disk.partitions))
          Object.assign(
            child,
            child.mount
              ? { used: child.size / 4, free: child.size * 0.75, usage: '25%' }
              : { used: null, free: null, usage: '-' },
          );
        return { disks: out, supported_fs: [...formats] };
      }
      case 'get_btrfs_info':
        return { pools: structuredClone(pools) };
      case 'get_smart_raw':
        return d
          ? {
              ...ok,
              output: [
                '=== START OF INFORMATION SECTION ===',
                'Device Model: ' + d.model,
                'Serial Number: ' + d.serial,
                '=== START OF READ SMART DATA SECTION ===',
                'SMART overall-health self-assessment test result: ' + d.health,
                'Temperature: ' + d.temp,
              ].join('\n'),
            }
          : fail('Unknown disk');
      case 'check_task': {
        const job = jobs.get(a.task_id);
        if (!job) return { ...fail('Task not found'), status: 'not_found' };
        return { ...ok, status: job.finish ? 'running' : 'completed', output: job.output };
      }
    }
    if ([...jobs.values()].some((job) => job.finish)) return fail('Another disk operation is running');
    switch (method) {
      case 'set_ptable':
        if (!d || d.partitions.length || d.mount || pool || !['msdos', 'gpt'].includes(a.label))
          return fail('Disk is in use or invalid');
        d.ptable = a.label === 'msdos' ? 'MBR' : 'GPT';
        return ok;
      case 'part_add': {
        if (!d || pool || a.type !== 'primary') return fail('Invalid disk');
        const gap = partitionLayout(d).find((g) => g.canCreate && partitionRange(d, g, a.start, a.end));
        if (!gap) return fail('Invalid sector range');
        const range = partitionRange(d, gap, a.start, a.end);
        let num = 1;
        while (d.partitions.some((p) => p.number === num)) num++;
        const sector = sectorBytes(d);
        d.partitions.push(
          partition(d.name, num, +range.start * sector, (+range.end - range.start + 1) * sector, 'unknown'),
        );
        return ok;
      }
      case 'part_del': {
        const part = d?.partitions.find((p) => String(p.number) === a.part_num);
        if (!part || part.mount || member(part.path)) return fail('Partition unavailable');
        d.partitions = d.partitions.filter((p) => p !== part);
        return ok;
      }
      case 'format_device':
        if (!device?.number || device.mount || pool || !formats.includes(a.fstype))
          return fail('Partition unavailable');
        return background('mkfs ' + a.fstype + ' · ' + device.path, () => {
          device.fs_type = a.fstype;
          if (a.fstype === 'btrfs') addPool([device]);
        });
      case 'mount_device':
        if (
          !device ||
          device.mount ||
          pool?.mounted ||
          !a.target?.startsWith('/') ||
          device.fs_type === 'swap' ||
          (!pool && (!device.fs_type || device.fs_type === 'unknown')) ||
          devices().some((d) => d.mount === a.target)
        )
          return fail('Cannot mount device');
        device.mount = a.target;
        if (pool) Object.assign(pool, { mounted: true, mounted_device: device.path, mount: a.target });
        return ok;
      case 'umount_device': {
        const source = pool?.mounted_device ? find(pool.mounted_device) : device;
        if (!source?.mount || source.protected) return fail('Device is not removable');
        unmount(source);
        return ok;
      }
      case 'eject_disk':
        if (!d || [d, ...d.partitions].some((p) => p.protected || p.busy)) return fail('Disk is in use');
        for (const p of [d, ...d.partitions]) unmount(p);
        return ok;
      case 'btrfs_create': {
        const paths = a.devices?.split(' ') || [],
          choices = poolCandidates(disks, pools);
        if (
          !raidMinimum[a.level] ||
          paths.length < raidMinimum[a.level] ||
          new Set(paths).size !== paths.length ||
          !paths.every((path) => choices.some((d) => d.path === path))
        )
          return fail('Invalid pool members');
        return background('mkfs.btrfs · ' + a.level + ' · ' + paths.join(' '), () =>
          addPool(paths.map(find)),
        );
      }
      case 'btrfs_remove': {
        const p = pools.find((p) => p.uuid === a.uuid);
        if (!p || p.protected) return fail('Pool not found or protected');
        for (const d of p.devices) Object.assign(find(d.path), { mount: '', fs_type: 'unknown' });
        pools = pools.filter((v) => v !== p);
        return ok;
      }
      default:
        throw Object.assign(new Error('Unknown DiskMan method'), { code: 3 });
    }
  }
  function addPool(members) {
    const uuid = 'd321b0bb-4530-40d1-bcaf-' + String(sequence).padStart(12, '0');
    for (const d of members) d.fs_type = 'btrfs';
    pools.push({
      uuid,
      label: '',
      mounted: false,
      devices: members.map((d) => ({ path: d.path, size_str: (d.size / GiB).toFixed(2) + 'GiB' })),
    });
  }
  function mountRows() {
    advance();
    return devices().filter((d) => d.mount && !d.protected);
  }
  return { rpc, mountRows };
}
