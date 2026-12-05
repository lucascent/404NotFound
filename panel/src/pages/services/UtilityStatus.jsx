import { useState } from 'react';
import { tr, getLanguage } from '../../i18n/language.js';
import { exec, execOk } from '../../lib/fs.js';
import { call } from '../../lib/ubus.js';
import { serviceAction } from '../../lib/serviceGuard.js';
import { useFeedback } from '../../ui/Feedback.jsx';
import { diskCommand, dohProviders, recognizeResolver } from '../../lib/utilityConfig.js';
import { Tile, Rows } from '../../ui/Tile.jsx';
import { Button, FormRow, Select, Toolbar } from '../../ui/Fields.jsx';
import { DataTable, Refresh, Resource, saveBlob, useResource } from '../PageTools.jsx';
import { DirectoryBrowser } from '../system/FileBrowser.jsx';
import { FileEditor, readOptional } from '../system/Files.jsx';

import { Accounts } from './Samba.jsx';
import { ksmbdCall } from '../../lib/samba.js';

const helper = '/usr/libexec/openwrt-panel-utility';
const time = (value) => (value ? new Date(value).toLocaleString(getLanguage()) : '—');
function Disks({ page }) {
  const state = useResource('hd-idle/disks', async () =>
    JSON.parse(await execOk('/usr/bin/lsblk', diskCommand)).blockdevices.filter((d) => Number(d.rota)),
  );
  return (
    <Tile icon={page.icon} title={tr('机械硬盘')} side={<Refresh resource={state} />}>
      <Resource resource={state}>
        {(rows) => (
          <DataTable
            stack
            rows={rows}
            rowKey={(r) => r.name}
            cols={[
              ['name', '设备'],
              ['tran', '总线'],
              ['vendor', '厂商'],
              ['model', '型号'],
            ]}
          />
        )}
      </Resource>
    </Tile>
  );
}
function Ksmbd({ page, running }) {
  const { confirm } = useFeedback();
  const accounts = useResource('ksmbd/accounts', () => ksmbdCall('accounts'));
  const state = useResource('ksmbd/version', async () => {
    const [tools, kernel] = await Promise.all([
      execOk('/usr/sbin/ksmbd.mountd', ['-V']),
      exec('/sbin/modinfo', ['ksmbd']),
    ]);
    return [tools.trim(), (kernel.stdout || '').match(/^vermagic:\s*(.+)/m)?.[1] || '—'];
  });
  return (
    <>
      <Tile icon={page.icon} title={tr('SMB 服务与内核模块')} side={<Refresh resource={state} />}>
        <Resource resource={state}>
          {([tool, kmod]) => (
            <Rows
              rows={[
                [tr('管理工具'), tool],
                [tr('内核模块'), kmod],
              ]}
            />
          )}
        </Resource>
        <Toolbar>
          <a className="sbtn" href="#/mounts">
            {tr('挂载点')}
          </a>
          <a className="sbtn" href="#/samba">
            {tr('Samba 文件共享')}
          </a>
        </Toolbar>
      </Tile>
      <Accounts icon={page.icon} resource={accounts} accountCall={ksmbdCall} maxBytes={128} />
      <FileEditor
        page={page}
        title={tr('SMB 配置模板')}
        path="/etc/ksmbd/ksmbd.conf.template"
        afterSave={
          running
            ? () => serviceAction('ksmbd', 'restart', confirm)
            : undefined
        }
      />
    </>
  );
}
function Tunnels({ page }) {
  const state = useResource(
    'cloudflared/tunnels',
    async () => JSON.parse(await execOk(helper, ['tunnels'])) || [],
  );
  return (
    <Tile icon={page.icon} title={tr('隧道与连接')} side={<Refresh resource={state} />}>
      <p className="tile__note">{tr('查询账户下的隧道需要对应的 Cloudflare 账户证书。')}</p>
      <Resource resource={state}>
        {(rows) => (
          <>
            <DataTable
              stack
              rows={rows}
              cols={[
                ['name', '隧道名称'],
                ['id', '隧道 ID'],
                ['created_at', '创建时间', { render: (r) => time(r.created_at) }],
                ['connections', '连接数', { render: (r) => r.connections?.length || 0 }],
              ]}
            />
            <DataTable
              stack
              rows={rows.flatMap((t) => (t.connections || []).map((c) => ({ ...c, tunnel: t.name })))}
              cols={[
                ['tunnel', '隧道名称'],
                ['id', '连接 ID'],
                ['origin_ip', '源 IP'],
                ['opened_at', '连接时间', { render: (r) => time(r.opened_at) }],
                ['colo_name', '数据中心'],
              ]}
            />
          </>
        )}
      </Resource>
    </Tile>
  );
}
function TunnelLog({ page }) {
  const [level, setLevel] = useState('all'),
    [order, setOrder] = useState('down');
  const state = useResource(
    'cloudflared/log',
    async () => {
      const { values } = await call('uci', 'get', { config: 'cloudflared', section: 'config' });
      return (await readOptional(values.logfile || '/var/log/cloudflared.log')).split('\n').filter(Boolean);
    },
    5000,
  );
  return (
    <Tile icon={page.icon} title={tr('隧道日志')} side={<Refresh resource={state} />}>
      <FormRow label={tr('日志级别')}>
        <Select
          value={level}
          onChange={setLevel}
          options={[['all', tr('全部')], 'debug', 'info', 'warn', 'error', 'fatal']}
        />
      </FormRow>
      <FormRow label={tr('排列顺序')}>
        <Select
          value={order}
          onChange={setOrder}
          options={[
            ['down', tr('最早在前')],
            ['up', tr('最新在前')],
          ]}
        />
      </FormRow>
      <Resource resource={state}>
        {(lines) => {
          const filtered = lines.filter((l) => {
            if (level === 'all') return true;
            try {
              return JSON.parse(l).level === level;
            } catch {
              return l.toLowerCase().includes(level);
            }
          });
          if (order === 'up') filtered.reverse();
          return (
            <>
              <pre className="logview">{filtered.join('\n') || tr('暂无数据')}</pre>
              <Button
                disabled={!filtered.length}
                onClick={() => saveBlob(new Blob([filtered.join('\n')]), 'cloudflared.log')}
              >
                {tr('下载日志')}
              </Button>
            </>
          );
        }}
      </Resource>
    </Tile>
  );
}
function DohStatus({ page }) {
  const state = useResource('doh/runtime', async () => {
    const [version, raw] = await Promise.all([
      execOk('/usr/sbin/https-dns-proxy', ['-V']),
      execOk(helper, ['doh-status']),
    ]);
    const instances = Object.entries(JSON.parse(raw)['https-dns-proxy']?.instances || {});
    const ports = new Set();
    const rows = instances.flatMap(([id, s]) => {
      for (const rule of Object.values(s.data?.firewall || {})) if (rule.dest_port) ports.add(rule.dest_port);
      const cmd = s.command || [],
        arg = (k) => (cmd.includes(k) ? cmd[cmd.indexOf(k) + 1] : '');
      if (!arg('-r')) return [];
      const url = arg('-r'),
        [template, variant] = recognizeResolver(url),
        p = dohProviders.find((item) => item.id === template);
      return [
        {
          id,
          provider: p ? [p.title, variant].filter(Boolean).join(' · ') : url,
          addr: arg('-a') || '127.0.0.1',
          port: arg('-p') || '5053',
          running: s.running,
        },
      ];
    });
    return { version, ports: [...ports], rows };
  });
  return (
    <Tile icon={page.icon} title={tr('解析运行状态')} side={<Refresh resource={state} />}>
      <Resource resource={state}>
        {({ version, ports, rows }) => (
          <>
            <Rows
              rows={[
                [tr('HTTP/2 支持'), tr(/nghttp2/i.test(version) ? '是' : '否')],
                [tr('HTTP/3 支持'), tr(/nghttp3/i.test(version) ? '是' : '否')],
                [tr('正在拦截的端口'), ports.join(', ') || '—'],
              ]}
            />
            <DataTable
              stack
              rows={rows}
              cols={[
                ['provider', '解析服务商'],
                ['addr', '监听地址'],
                ['port', '监听端口'],
                ['running', '运行状态', { render: (r) => tr(r.running ? '运行中' : '已停止') }],
              ]}
            />
          </>
        )}
      </Resource>
    </Tile>
  );
}
export default function UtilityStatus({ name, page, tab, running }) {
  if (name === 'hd-idle') return <Disks page={page} />;
  if (name === 'ksmbd-server') return <Ksmbd {...{ page, running }} />;
  if (name === 'https-dns-proxy') return <DohStatus page={page} />;
  if (tab === 'tunnels') return <Tunnels page={page} />;
  if (tab === 'log') return <TunnelLog page={page} />;
  return (
    <>
      <DirectoryBrowser page={page} root="/etc/cloudflared" title={tr('隧道配置与证书文件')} />
      <FileEditor page={page} path="/etc/cloudflared/config.yml" title={tr('默认隧道 YAML 配置')} />
      <Tile icon={page.icon} title="Cloudflare">
        <Toolbar>
          <a className="sbtn" href="https://one.dash.cloudflare.com/" target="_blank" rel="noreferrer">
            Cloudflare Zero Trust
          </a>
          <a className="sbtn" href="https://dash.cloudflare.com/argotunnel" target="_blank" rel="noreferrer">
            {tr('获取账户证书')}
          </a>
        </Toolbar>
      </Tile>
    </>
  );
}
