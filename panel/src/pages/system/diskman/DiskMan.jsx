import { useCallback, useEffect, useState } from 'react';
import { IconDisk, IconList, IconLog, IconServer } from '../../../components/icons.jsx';
import { msg, tr } from '../../../i18n/language.js';
import {
  diskCall,
  membersOf,
  noTable,
  partitionLayout,
  partNumber,
  poolSize,
  readDiskMan,
} from '../../../lib/diskman.js';
import { bytes } from '../../../lib/format.js';
import { read, write } from '../../../lib/storage.js';
import { currentSession } from '../../../lib/ubus.js';
import { Button, Loading, ReadError, Toolbar } from '../../../ui/Fields.jsx';
import { useFeedback } from '../../../ui/Feedback.jsx';
import { Tile } from '../../../ui/Tile.jsx';
import { DataTable, Resource, useResource } from '../../PageTools.jsx';
import { actions, DiskDialog, SmartReport } from './DiskDialog.jsx';
import './diskman.css';

const sizeText = (n) => (n == null ? '—' : bytes(n));
const availableValue = (v) => (v && v !== '-' ? v : '—');

function DiskPicker({ disks, selected, onChange, onScan, busy }) {
  return (
    <Tile
      icon={IconDisk}
      title={tr('物理磁盘')}
      side={
        <Button busy={busy} onClick={onScan}>
          {tr('重新扫描')}
        </Button>
      }
    >
      {disks.length ? (
        <div className="diskman-picker" role="group" aria-label={tr('选择磁盘')}>
          {disks.map((d) => (
            <button
              type="button"
              key={d.path}
              className="diskman-choice"
              aria-pressed={d.path === selected}
              onClick={() => onChange(d.path)}
            >
              <span className="mono">{d.path}</span>
              <strong>{availableValue(d.model)}</strong>
              <span>{sizeText(d.size)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="tile__note">{tr('未发现磁盘。连接设备后可以重新扫描。')}</p>
      )}
    </Tile>
  );
}

function DiskDetails({ disk, rows, memberPaths, formats, open, smart }) {
  const parts = disk.partitions || [];
  const diskInUse = [disk, ...parts].some((d) => d.busy || d.protected);
  const fields = [
    ['容量', sizeText(disk.size)],
    ['序列号', disk.serial],
    ['分区表', noTable(disk) ? tr('尚未设置') : disk.ptable],
    ['逻辑 / 物理扇区（字节）', disk.sector_size],
    ['健康状态', disk.health],
    ['温度', disk.temp],
    ['NVMe / SATA 版本', disk.sata_ver],
    ['转速', disk.rpm],
  ];
  const hasMember = memberPaths.has(disk.path);
  const wholeVolume =
    !parts.length && (hasMember || disk.mount || (disk.fs_type && disk.fs_type !== 'unknown'));
  const tableRows = wholeVolume ? [] : rows.filter((r) => !r.freeSpace || r.canCreate || !parts.length);
  function buttons(row) {
    if (row.freeSpace)
      return (
        row.canCreate &&
        !hasMember && (
          <Button onClick={() => open({ method: 'part_add', disk, gap: row })}>{tr('新建分区')}</Button>
        )
      );
    const busy = row.mount || row.busy || row.protected || memberPaths.has(row.path);
    const mountable = row.fs_type && !['unknown', 'swap', '-'].includes(row.fs_type);
    const number = partNumber(disk, row);
    return (
      <div className="toolbar">
        {row.mount ? (
          <Button
            disabled={row.protected || row.busy}
            onClick={() => open({ method: 'umount_device', part: row })}
          >
            {tr('卸载')}
          </Button>
        ) : (
          <Button disabled={!mountable || !!busy} onClick={() => open({ method: 'mount_device', part: row })}>
            {tr('挂载')}
          </Button>
        )}
        <Button
          disabled={!!busy || !formats.length}
          onClick={() => open({ method: 'format_device', part: row })}
        >
          {tr('格式化')}
        </Button>
        <Button
          variant="danger"
          disabled={!!busy || !number}
          onClick={() => open({ method: 'part_del', disk, part: row, number })}
        >
          {tr('删除')}
        </Button>
      </div>
    );
  }

  return (
    <>
      <Tile
        icon={IconDisk}
        title={disk.model && disk.model !== '-' ? disk.model : disk.name}
        side={<span className="mono">{disk.path}</span>}
      >
        <dl className="diskman-facts">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{tr(label)}</dt>
              <dd>{availableValue(value)}</dd>
            </div>
          ))}
        </dl>
        <Toolbar>
          <Button onClick={() => smart(disk)}>{tr('查看 SMART 报告')}</Button>
          {noTable(disk) && (
            <Button
              disabled={diskInUse || !!disk.mount || hasMember || !!parts.length}
              onClick={() => open({ method: 'set_ptable', disk })}
            >
              {tr('创建分区表')}
            </Button>
          )}
          <Button disabled={diskInUse} onClick={() => open({ method: 'eject_disk', disk })}>
            {tr('弹出磁盘')}
          </Button>
        </Toolbar>
      </Tile>
      <Tile icon={IconList} title={tr('分区布局')}>
        {hasMember && !parts.length ? (
          <p className="tile__note">{tr('整块磁盘已加入 Btrfs 存储池。')}</p>
        ) : wholeVolume ? (
          <p className="tile__note">{disk.mount ? tr('整块磁盘已挂载至 {0}。', disk.mount) : disk.fs_type}</p>
        ) : (
          <div className="diskman-map" aria-hidden="true">
            {rows.map((r, i) => (
              <i
                key={r.id}
                data-free={r.freeSpace || undefined}
                data-color={i % 4}
                style={{ flexGrow: r.size / (disk.size || 1) }}
              />
            ))}
          </div>
        )}
        <DataTable
          stack
          rows={tableRows}
          rowKey={(r) => r.id}
          empty={tr('没有可管理的分区。')}
          cols={[
            [
              'name',
              '分区',
              {
                render: (r) => (
                  <span className={r.freeSpace ? undefined : 'mono'}>
                    {r.freeSpace ? tr('未分配') : r.name}
                  </span>
                ),
              },
            ],
            [
              'first',
              '起止扇区',
              {
                render: (r) => (
                  <span className="mono">
                    {r.freeSpace && r.canCreate ? r.start : r.first} –{' '}
                    {r.freeSpace && r.canCreate ? r.end : r.final}
                  </span>
                ),
              },
            ],
            ['size', '容量', { render: (r) => sizeText(r.size) }],
            ['fs_type', '文件系统'],
            [
              'type',
              '类型',
              {
                render: (r) =>
                  r.freeSpace
                    ? '—'
                    : r.part_type ||
                      (/^(mbr|msdos)$/i.test(disk.ptable) && Number(partNumber(disk, r)) >= 5
                        ? tr('逻辑分区')
                        : tr('主分区')),
              },
            ],
            [
              'used',
              '已用 / 可用',
              {
                render: (r) =>
                  r.used == null && r.free == null ? '—' : sizeText(r.used) + ' / ' + sizeText(r.free),
              },
            ],
            ['usage', '使用率'],
            [
              'mount',
              '挂载点',
              { render: (r) => r.mount || (memberPaths.has(r.path) ? tr('存储池成员') : '—') },
            ],
            ['actions', '操作', { sortable: false, render: buttons }],
          ]}
        />
        {!!formats.length && <p className="tile__note">{tr('可格式化为 {0}', formats.join(' · '))}</p>}
      </Tile>
    </>
  );
}

function Pools({ inventory, open, refresh, busy }) {
  return (
    <Tile
      icon={IconServer}
      title={tr('Btrfs 存储池')}
      side={
        <Button busy={busy} onClick={refresh}>
          {tr('重新扫描')}
        </Button>
      }
    >
      <Toolbar>
        <Button variant="primary" onClick={() => open({ method: 'btrfs_create' })}>
          {tr('创建存储池')}
        </Button>
      </Toolbar>
      <DataTable
        stack
        rows={inventory.pools}
        rowKey={(p) => p.uuid}
        empty={tr('未发现 Btrfs 存储池。')}
        cols={[
          [
            'label',
            '卷标 / UUID',
            {
              render: (p) => (
                <div>
                  {p.label && <strong>{p.label}</strong>}
                  <div className="mono">{p.uuid}</div>
                </div>
              ),
            },
          ],
          ['size', '成员总容量', { render: (p) => sizeText(poolSize(p, inventory.disks)) }],
          [
            'devices',
            '成员设备',
            {
              render: (p) =>
                membersOf(p).map((d) => (
                  <div key={d.path} className="mono">
                    {d.path} {d.size_str}
                  </div>
                )),
            },
          ],
          [
            'mounted',
            '挂载状态',
            {
              render: (p) => (
                <>
                  {p.mounted ? p.mount || tr('已挂载') : tr('未挂载')}
                  {p.missing && <div>{tr('成员设备缺失')}</div>}
                </>
              ),
            },
          ],
          [
            'actions',
            '操作',
            {
              sortable: false,
              render: (p) => {
                const device = p.mounted_device || membersOf(p)[0]?.path;
                return (
                  <div className="toolbar">
                    <Button
                      disabled={!device || p.protected}
                      onClick={() =>
                        open({ method: p.mounted ? 'umount_device' : 'mount_device', device, pool: p })
                      }
                    >
                      {tr(p.mounted ? '卸载' : '挂载')}
                    </Button>
                    <Button
                      variant="danger"
                      disabled={!device || p.protected || p.missing}
                      onClick={() => open({ method: 'btrfs_remove', pool: p })}
                    >
                      {tr('移除存储池')}
                    </Button>
                  </div>
                );
              },
            },
          ],
        ]}
      />
    </Tile>
  );
}

function Task({ task, refresh, dismiss }) {
  const [state, setState] = useState(null),
    [error, setError] = useState(null),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true,
      timer;
    setError(null);
    async function poll() {
      try {
        const result = await diskCall('check_task', { task_id: task.id });
        if (!live) return;
        setState(result);
        if (result.status === 'running') timer = setTimeout(poll, 1200);
        else refresh();
      } catch (e) {
        if (live) setError(e);
      }
    }
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [task.id, retry, refresh]);
  const statuses = { running: '运行中', completed: '已完成', failed: '失败', not_found: '找不到任务' };
  return (
    <Tile
      icon={IconLog}
      title={tr('磁盘任务')}
      side={state && <span role="status">{tr(statuses[state.status])}</span>}
    >
      <p>
        {tr(actions[task.method])} · <span className="mono">{task.target}</span>
      </p>
      {error ? <ReadError error={error} retry={() => setRetry((r) => r + 1)} /> : !state && <Loading />}
      {(state?.output || state?.error) && (
        <pre className="code-output diskman-output">{state.error || state.output}</pre>
      )}
      {state && state.status !== 'running' && <Button onClick={dismiss}>{tr('关闭')}</Button>}
    </Tile>
  );
}

export default function DiskMan({ tab }) {
  const inventory = useResource('diskman', readDiskMan);
  const [selected, setSelected] = useState(''),
    [op, setOp] = useState(null),
    [smart, setSmart] = useState(null);
  const key = 'openwrt-panel.diskman.task.' + currentSession()?.username;
  const [task, setTask] = useState(() => read(key));
  const { toast } = useFeedback();
  const refresh = inventory.refresh;
  const finish = useCallback(
    (result, info) => {
      setOp(null);
      if (result.background && result.task_id) {
        const next = { ...info, id: result.task_id };
        write(key, next);
        setTask(next);
      } else {
        toast(msg('{0}已完成', msg(actions[info.method])), 'success');
        refresh();
      }
    },
    [key, refresh, toast],
  );
  function dismiss() {
    write(key, null);
    setTask(null);
  }
  const data = inventory.data;
  const disk = data?.disks.find((d) => d.path === selected) || data?.disks[0];
  return (
    <div className="bento diskman">
      {task && <Task key={task.id} task={task} refresh={refresh} dismiss={dismiss} />}
      {!data || inventory.error ? (
        <Tile icon={IconDisk} title="DiskMan">
          <Resource resource={inventory}>{() => null}</Resource>
        </Tile>
      ) : (
        <>
          {tab === 'pools' ? (
            <Pools inventory={data} open={setOp} refresh={refresh} busy={inventory.busy} />
          ) : (
            <>
              <DiskPicker
                disks={data.disks}
                selected={disk?.path}
                onChange={setSelected}
                onScan={refresh}
                busy={inventory.busy}
              />
              {disk && (
                <DiskDetails
                  disk={disk}
                  rows={partitionLayout(disk)}
                  formats={data.formats}
                  memberPaths={new Set(data.pools.flatMap((p) => membersOf(p).map((d) => d.path)))}
                  open={setOp}
                  smart={setSmart}
                />
              )}
            </>
          )}
          {op && <DiskDialog op={op} inventory={data} onClose={() => setOp(null)} onComplete={finish} />}
          {smart && <SmartReport disk={smart} onClose={() => setSmart(null)} />}
        </>
      )}
    </div>
  );
}
