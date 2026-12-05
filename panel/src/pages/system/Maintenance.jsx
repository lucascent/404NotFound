import { tr, msg, MessageError } from '../../i18n/language.js';
import { readStartupScripts, serviceAction } from '../../lib/serviceGuard.js';
import { useState } from 'react';
import { call } from '../../lib/ubus.js';
import { execOk, list, readFile } from '../../lib/fs.js';
import { fields } from '../../lib/formSchema.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { bytes } from '../../lib/format.js';
import { IconPlay, IconPower, IconRefresh, IconTrash } from '../../components/icons.jsx';
import { Button, Loading, More, ReadError, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { Tile, Meter, Status } from '../../ui/Tile.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { DataTable, Resource, Refresh, useAction, useResource } from '../PageTools.jsx';
import { SectionTable } from '../ConfigEditor.jsx';
import { Single, optionsFrom, validateGroups } from '../network/Settings.jsx';
import { FileEditor } from './Files.jsx';

function Startup({ page }) {
  const res = useResource('startup', async () =>
    Object.entries(await readStartupScripts())
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => (a.start ?? 100) - (b.start ?? 100)),
  );
  const action = useAction(),
    { confirm } = useFeedback();
  const op = (name, cmd) =>
    action.run(async () => {
      if (
        ['restart', 'stop', 'disable'].includes(cmd) &&
        ['network', 'uhttpd', 'rpcd', 'dropbear'].includes(name) &&
        !(await confirm({
          title: msg('更改 {0} 服务？', name),
          body: msg('此操作可能中断网络或管理连接。'),
          action: msg('继续'),
          danger: true,
        }))
      )
        return;
      try { await serviceAction(name, cmd, confirm); } finally { res.refresh(); }
    });
  return (
    <Tile icon={page.icon} title={tr('初始化脚本')} side={<Refresh resource={res} />}>
      <Resource resource={res}>
        {(rows) => (
          <DataTable
            stack cardLead="id"
            rows={rows}
            cols={[
              ['start', tr('启动顺序')],
              ['id', tr('名称')],
              [
                'enabled',
                tr('启用'),
                {
                  render: (r) => r.enabled == null ? '—' : (
                    <Toggle
                      label={tr('启用 {0}', r.id)}
                      checked={!!Number(r.enabled)}
                      disabled={action.busy}
                      onChange={(on) => op(r.id, on ? 'enable' : 'disable')}
                    />
                  ),
                },
              ],
              [
                'running',
                tr('运行状态'),
                { render: (r) => r.starting ? tr('正在启动') : <Status up={!!Number(r.running)} on={tr('运行中')} off={tr('已停止')} /> },
              ],
            ]}
            actions={(r) => ['task','interface','kernel'].includes(r.kind) ? [] :
              [
                ['start', tr('启动'), IconPlay],
                ['restart', tr('重启'), IconRefresh],
                ['stop', tr('停止'), IconPower],
              ].filter(([cmd])=>!r.starting || cmd!=='start').map(([cmd, label, icon]) => ({ label, icon, primary: cmd === (Number(r.running) || r.starting ? 'stop' : 'start'), onClick: () => op(r.id, cmd) }))
            }
          />
        )}
      </Resource>
    </Tile>
  );
}
function Led({ page }) {
  const form = useUciForm(['system', 'network'], { page: 'leds' });
  const res = useResource('leds', async () =>
    Object.fromEntries(
      await Promise.all(
        (await list('/sys/class/leds')).map(async (e) => [
          e.name,
          (await readFile('/sys/class/leds/' + e.name + '/trigger'))
            .trim()
            .replace(/[[\]]/g, '')
            .split(/\s+/),
        ]),
      ),
    ),
  );
  if (!form.draft || form.error)
    return (
      <Tile icon={page.icon} title={tr('LED 配置')}>
        {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
      </Tile>
    );
  return (
    <>
      <Resource resource={res}>
        {(leds) => (
          <SectionTable
            form={form}
            config="system"
            type="led"
            title={tr('LED 配置')}
            icon={page.icon}
            defs={fields('leds.led').map((f) =>
              ['sysfs', 'trigger'].includes(f.key) ? { ...f, select: true } : f,
            )}
            options={{
              ...optionsFrom(form),
              sysfs: Object.keys(leds),
              trigger: (r) => leds[r.sysfs] || [],
            }}
            defaults={{ sysfs: Object.keys(leds)[0], trigger: 'none' }}
            cols={[
              ['name', tr('名称')],
              ['sysfs', 'LED', { hideSmall: true }],
              ['trigger', tr('触发方式')],
              ['default', tr('默认状态'), { hideSmall: true, render: (r) => (r.default === '1' ? tr('亮') : tr('灭')) }],
            ]}
          />
        )}
      </Resource>
      <SaveBar form={form} />
    </>
  );
}
const unescapeMount = (s) => s.replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)));
function parseDetected(text) {
  const sections = [];
  let row;
  for (const l of text.split('\n')) {
    const head = /^\s*config\s+['"]?(global|mount|swap)['"]?/.exec(l);
    if (head) {
      row = { type: head[1], values: {} };
      sections.push(row);
      continue;
    }
    const opt = /^\s*option\s+(\w+)\s+['"]?([^'"]*)['"]?\s*$/.exec(l);
    if (row && opt) row.values[opt[1]] = opt[2];
  }
  return sections;
}
function Mounts({ page }) {
  const form = useUciForm(['fstab'], {
      page: 'mounts',
      validate: validateGroups([['fstab', 'global', fields('mounts.global')]]),
    }),
    action = useAction(),
    { confirm } = useFeedback();
  const res = useResource('mount-info', async () => {
    const [mounts, df, blk] = await Promise.all([
      readFile('/proc/mounts'),
      execOk('/bin/df', ['-kP']),
      execOk('/sbin/block', ['info']),
    ]);
    const sizes = new Map(
      df
        .trim()
        .split('\n')
        .slice(1)
        .map((l) => {
          const [, size, used, , , path] = l.trim().split(/\s+/);
          return [path, { size: Number(size) * 1024, used: Number(used) * 1024 }];
        }),
    );
    const partitions = blk
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => ({
        name: l.split(':')[0],
        uuid: l.match(/UUID="([^"]+)"/)?.[1],
        label: l.match(/LABEL="([^"]+)"/)?.[1],
        type: l.match(/TYPE="([^"]+)"/)?.[1],
      }));
    const rows = mounts
      .split('\n')
      .filter(Boolean)
      .map((l, id) => {
        const [dev, path, type] = l.split(/\s+/);
        return { id, dev, path: unescapeMount(path), type, ...sizes.get(path) };
      });
    return { rows, partitions };
  });
  if (!form.draft || form.error)
    return (
      <Tile title={tr('挂载点')} icon={page.icon}>
        {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
      </Tile>
    );
  const detect = () =>
    action.run(async () => {
      if (
        !(await confirm({
          title: msg('重新生成挂载配置？'),
          body: msg('当前草稿将替换为检测到的配置，可在保存前撤销。'),
          action: msg('生成'),
        }))
      )
        return;
      const rows = parseDetected(await execOk('/sbin/block', ['detect']));
      if (!rows.length) throw new MessageError('没有检测到挂载配置。');
      for (const r of form.sections('fstab')) form.remove('fstab', r['.name']);
      for (const r of rows) form.add('fstab', r.type, r.values);
    });
  return (
    <>
      <Single
        form={form}
        config="fstab"
        type="global"
        icon={page.icon}
        title={tr('全局设置')}
        defs={fields('mounts.global')}
      >
        <Toolbar>
          <Button disabled={action.busy} onClick={detect}>
            {tr('生成挂载配置')}
          </Button>
          <Button
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                await execOk('/sbin/block', ['mount']);
                res.refresh();
              }, msg('已挂载配置的设备'))
            }
          >
            {tr('挂载已连接的设备')}
          </Button>
        </Toolbar>
      </Single>
      <Tile icon={page.icon} title={tr('已挂载的文件系统')} side={<Refresh resource={res} />}>
        <Resource resource={res}>
          {({ rows }) => (
            <DataTable
              rows={rows}
              cols={[
                ['dev', tr('设备'), { hideSmall: true, under: true }],
                ['path', tr('挂载点')],
                ['type', tr('文件系统'), { hideSmall: true }],
                [
                  'size',
                  tr('用量'),
                  {
                    render: (r) =>
                      r.size ? (
                        <Meter
                          label={tr('已用')}
                          value={r.used / r.size}
                          detail={bytes(r.used) + ' / ' + bytes(r.size)}
                        />
                      ) : (
                        '—'
                      ),
                  },
                ],
              ]}
              actions={(r) =>
                r.dev.startsWith('/dev/') && !['/', '/rom', '/overlay', '/tmp', '/boot'].includes(r.path)
                  ? [
                      {
                        label: tr('卸载'),
                        icon: IconTrash,
                        onClick: () =>
                          action.run(async () => {
                            if (
                              !(await confirm({
                                title: msg('卸载文件系统？'),
                                body: msg('{0} 将暂时无法访问。', r.path),
                                action: msg('卸载'),
                                danger: true,
                              }))
                            )
                              return;
                            await execOk('/usr/libexec/openwrt-panel-mount', [r.path]);
                            res.refresh();
                          }),
                      },
                    ]
                  : []
              }
            />
          )}
        </Resource>
      </Tile>
      {['mount', 'swap'].map((type, i) => (
        <SectionTable
          key={type}
          form={form}
          config="fstab"
          type={type}
          title={i ? tr('交换分区') : tr('挂载点')}
          icon={page.icon}
          defs={fields('mounts.' + type)}
          options={Object.fromEntries(
            ['uuid', 'label', 'device', 'fstype'].map((k, j) => [
              k,
              (res.data?.partitions || [])
                .map((p) => p[['uuid', 'label', 'name', 'type'][j]])
                .filter(Boolean),
            ]),
          )}
          defaults={{ enabled: '1' }}
          cols={[
            ['device', tr('设备'), { hideSmall: !i, render: (r) => r.device || r.uuid || r.label || '—' }],
            ['uuid', 'UUID', { hideSmall: true }],
            ['label', tr('卷标'), { hideSmall: true }],
            ...(i ? [] : [['target', tr('挂载点')]]),
          ]}
          enabled="enabled"
        />
      ))}
      <SaveBar form={form} />
    </>
  );
}
export default function Maintenance({ page, tab }) {
  return (
    <div className="bento">
      {page.id === 'startup' ? (
        tab === 'local' ? (
          <FileEditor page={page} title={tr('本地启动脚本')} path="/etc/rc.local" mode={493} />
        ) : (
          <Startup page={page} />
        )
      ) : page.id === 'crontab' ? (
        <FileEditor
          page={page}
          title={tr('计划任务')}
          path="/etc/crontabs/root"
          mode={384}
          afterSave={() => call('rc', 'init', { name: 'cron', action: 'restart' })}
        >
          <More title={tr('格式说明')}>
            <p className="tile__note">{tr('每行依次填写分、时、日、月、周和命令。')}</p>
            <pre className="logview">
              {tr('0 3 * * * logger 每日任务\n*/15 * * * * logger 每十五分钟\n0 9 * * 1 logger 每周一')}
            </pre>
          </More>
        </FileEditor>
      ) : page.id === 'mounts' ? (
        <Mounts page={page} />
      ) : (
        <Led page={page} />
      )}
    </div>
  );
}
