import { useRef, useState } from 'react';
import { tr } from '../../../i18n/language.js';
import { bytes } from '../../../lib/format.js';
import { diskCall, partitionRange, poolCandidates, raidMinimum, sectorBytes } from '../../../lib/diskman.js';
import { describeError } from '../../../lib/ubus.js';
import { Button, FormRow, Input, Select } from '../../../ui/Fields.jsx';
import { Dialog } from '../../../ui/Feedback.jsx';
import { Resource, useResource } from '../../PageTools.jsx';

export const actions = {
  set_ptable: '创建分区表',
  part_add: '新建分区',
  part_del: '删除分区',
  format_device: '格式化分区',
  mount_device: '挂载',
  umount_device: '卸载',
  eject_disk: '弹出磁盘',
  btrfs_create: '创建存储池',
  btrfs_remove: '移除存储池',
};

export function SmartReport({ disk, onClose }) {
  const resource = useResource(disk.path, () => diskCall('get_smart_raw', { device: disk.path }));
  return (
    <Dialog title={tr('SMART 报告 · {0}', disk.path)} wide onClose={onClose}>
      <Resource resource={resource}>
        {(data) => (
          <pre className="code-output diskman-output">{data.output || tr('设备未返回 SMART 报告。')}</pre>
        )}
      </Resource>
    </Dialog>
  );
}

export function DiskDialog({ op, inventory, onClose, onComplete }) {
  const { method, disk, part, gap, pool, device } = op;
  const target = device || part?.path || disk?.path || pool?.uuid;
  const title = tr(actions[method]);
  const [label, setLabel] = useState('gpt');
  const [format, setFormat] = useState(inventory.formats[0] || '');
  const [start, setStart] = useState(String(gap?.start ?? ''));
  const [end, setEnd] = useState(String(gap?.end ?? ''));
  const [mount, setMount] = useState(
    pool ? '/mnt/btrfs_' + pool.uuid.slice(0, 8) : '/mnt/' + (target || '').split('/').pop(),
  );
  const [options, setOptions] = useState('');
  const [level, setLevel] = useState('single'),
    [selected, setSelected] = useState([]);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const range = gap && partitionRange(disk, gap, start, end);
  const candidates = method === 'btrfs_create' ? poolCandidates(inventory.disks, inventory.pools) : [];
  const danger = ['set_ptable', 'part_del', 'format_device', 'btrfs_create', 'btrfs_remove'].includes(method);
  const badMount =
    !/^\/[^ \t\n/]/.test(mount.trim()) || /(?:^|\/)\.{1,2}(?:\/|$)|[\u0000-\u001f]/.test(mount);
  const invalid =
    (method === 'part_add' && !range) ||
    (method === 'format_device' && !format) ||
    (method === 'mount_device' && badMount) ||
    (method === 'btrfs_create' && selected.length < raidMinimum[level]);

  async function submit() {
    if (locked.current || invalid) return;
    locked.current = true;
    setBusy(true);
    setError('');
    const args = {
      set_ptable: { device: target, label },
      part_add: { device: target, type: 'primary', ...range },
      part_del: { device: disk?.path, part_num: op.number },
      format_device: { device: target, fstype: format },
      mount_device: { device: target, target: mount.trim(), options: options.trim() || 'defaults' },
      umount_device: { device: target },
      eject_disk: { device: target },
      btrfs_create: { level, devices: selected.join(' ') },
      btrfs_remove: { uuid: pool?.uuid },
    }[method];
    try {
      const result = await diskCall(method, args);
      onComplete(result, { method, target: target || selected.join(', ') });
    } catch (e) {
      setError(e);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={title}
      onClose={busy ? undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {tr('取消')}
          </Button>
          <Button
            variant={danger ? 'solid-danger' : 'primary'}
            onClick={submit}
            disabled={invalid}
            busy={busy}
          >
            {title}
          </Button>
        </>
      }
    >
      {target && <p className="diskman-target mono">{target}</p>}
      {method === 'set_ptable' && (
        <>
          <FormRow label={tr('分区表类型')}>
            <Select
              options={[
                ['gpt', 'GPT'],
                ['msdos', 'MBR'],
              ]}
              value={label}
              onChange={setLabel}
            />
          </FormRow>
          <p>{tr('写入新分区表会清除这块磁盘上已有的数据。')}</p>
        </>
      )}
      {method === 'part_add' && (
        <>
          <p>{tr('可用扇区 {0} 至 {1}，逻辑扇区大小 {2} 字节。', gap.start, gap.end, sectorBytes(disk))}</p>
          <FormRow label={tr('起始扇区')}>
            <Input value={start} onChange={setStart} mono numeric />
          </FormRow>
          <FormRow
            label={tr('结束扇区或容量')}
            hint={tr('可输入绝对扇区或相对容量，例如 +500M、+10G。支持 K、M、G、T。')}
          >
            <Input value={end} onChange={setEnd} mono />
          </FormRow>
          <p className="tile__note" aria-live="polite">
            {range
              ? tr(
                  '按 2048 扇区对齐后，将写入 {0} 至 {1}（{2}）。',
                  range.start,
                  range.end,
                  bytes((Number(range.end) - Number(range.start) + 1) * sectorBytes(disk)),
                )
              : tr('请输入当前空闲区间内可对齐的起止扇区。')}
          </p>
        </>
      )}
      {method === 'part_del' && <p>{tr('删除后，此分区上的数据将无法通过原分区访问。')}</p>}
      {method === 'format_device' && (
        <>
          <FormRow label={tr('文件系统')}>
            <Select options={inventory.formats} value={format} onChange={setFormat} />
          </FormRow>
          <p>{tr('格式化将清除这个分区中的全部数据。')}</p>
        </>
      )}
      {method === 'mount_device' && (
        <>
          <FormRow label={tr('挂载点')}>
            <Input value={mount} onChange={setMount} mono />
          </FormRow>
          <FormRow label={tr('挂载选项')}>
            <Input value={options} onChange={setOptions} placeholder="defaults" mono />
          </FormRow>
          <p className="tile__note">
            {tr('本次挂载在重启后失效。开机挂载可在系统设置中配置。')}{' '}
            <a href="#/mounts" onClick={onClose}>
              {tr('挂载点')}
            </a>
          </p>
        </>
      )}
      {method === 'umount_device' && <p>{tr('卸载后，使用此挂载点的程序将无法继续访问其中的文件。')}</p>}
      {method === 'eject_disk' && (
        <p>{tr('将卸载这块磁盘上的挂载点，并把缓存写入磁盘。完成后可拔出设备。')}</p>
      )}
      {method === 'btrfs_create' && (
        <>
          <FormRow label={tr('存储配置')}>
            <Select
              value={level}
              onChange={setLevel}
              options={[
                ['single', tr('Single（无冗余）')],
                ['raid0', tr('RAID 0（条带）')],
                ['raid1', tr('RAID 1（镜像）')],
                ['raid10', 'RAID 10'],
              ]}
            />
          </FormRow>
          <fieldset className="diskman-members">
            <legend>{tr('成员设备')}</legend>
            {candidates.map((d) => (
              <label key={d.path}>
                <input
                  type="checkbox"
                  checked={selected.includes(d.path)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, d.path] : selected.filter((v) => v !== d.path),
                    )
                  }
                />
                <span className="mono">{d.path}</span>
                <span>
                  {d.model} · {bytes(d.size)}
                </span>
              </label>
            ))}
            {!candidates.length && <p className="tile__note">{tr('没有可加入的空闲设备。')}</p>}
          </fieldset>
          <p aria-live="polite">
            {tr(
              '此配置至少需要 {0} 个设备，已选 {1} 个。创建会清除所选设备上的数据。',
              raidMinimum[level],
              selected.length,
            )}
          </p>
        </>
      )}
      {method === 'btrfs_remove' && (
        <p>{tr('将卸载此存储池并清除成员设备上的 Btrfs 签名。池中数据将无法访问。')}</p>
      )}
      {error && (
        <p role="alert" className="frow__error">
          {describeError(error)}
        </p>
      )}
    </Dialog>
  );
}
