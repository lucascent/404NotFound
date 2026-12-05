import { getLanguage, tr, msg } from '../../i18n/language.js';
import { serviceAction } from '../../lib/serviceGuard.js';
import { useEffect, useRef, useState } from 'react';
import { call } from '../../lib/ubus.js';
import { execOk } from '../../lib/fs.js';
import { bytes } from '../../lib/format.js';
import { processList, readLogs, routes } from '../../lib/statusData.js';
import { useFeatures } from '../../lib/features.js';
import { useMedia } from '../../lib/hooks.js';
import { IconDown, IconPower, IconTrash } from '../../components/icons.jsx';
import { Badge, Button, Empty, Segmented, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { DataTable, Refresh, Resource, Search, saveBlob, useAction, useResource } from '../PageTools.jsx';
import { Realtime, Channels } from './Telemetry.jsx';

function RouteTable({ page, tab }) {
  const features = useFeatures(),
    [query, setQuery] = useState('');
  const resource = useResource(tab, () => routes(tab, features.ipFull || features.ipTiny));
  const neighbor = tab === 'arp' || tab === 'neighbors';
  const cols = neighbor
    ? [
        ['dst', tr('IP 地址')],
        ['lladdr', tr('MAC 地址')],
        ['dev', tr('设备')],
        ['state', tr('状态'), { render: (r) => tr(r.state) }],
      ]
    : [
        ['dst', tr('目标网络')],
        ['gateway', tr('网关')],
        ['dev', tr('设备')],
        ['table', tr('路由表')],
        ['protocol', tr('协议')],
        ['metric', tr('跃点数')],
        ['prefsrc', tr('首选源地址')],
      ];
  return (
    <Tile
      icon={page.icon}
      title={page.tabs.find((t) => t.id === tab).title}
      side={<Refresh resource={resource} />}
    >
      <Toolbar>
        <Search value={query} onChange={setQuery} />
      </Toolbar>
      <Resource resource={resource}>
        {(rows) => <DataTable scroll cols={cols} rows={rows} query={query} />}
      </Resource>
    </Tile>
  );
}
function highlight(text, query) {
  if (!query) return text;
  const pieces = [],
    lower = text.toLowerCase(),
    needle = query.toLowerCase();
  let i = 0,
    j;
  while ((j = lower.indexOf(needle, i)) !== -1) {
    pieces.push(text.slice(i, j), <mark key={j}>{text.slice(j, j + query.length)}</mark>);
    i = j + query.length;
  }
  return [...pieces, text.slice(i)];
}
function Logs({ page, tab }) {
  const [query, setQuery] = useState(''),
    [level, setLevel] = useState('all'),
    [only, setOnly] = useState(false),
    [follow, setFollow] = useState(true),
    [auto, setAuto] = useState(false);
  const resource = useResource(tab, () => readLogs(tab === 'kernel'), auto ? 5000 : 0);
  const small = useMedia('(max-width: 560px)');
  const [pageIndex, setPageIndex] = useState(0);
  const box = useRef(null);
  const lastRead = useRef(null);
  useEffect(() => {
    if (follow && box.current) {
      if (!small) box.current.scrollTop = box.current.scrollHeight;
      else if (auto && lastRead.current && lastRead.current !== resource.data && !document.activeElement.matches('input, textarea'))
        box.current.scrollIntoView({ block: 'end' });
    }
    lastRead.current = resource.data;
  }, [resource.data, follow, small, auto, tab]);
  useEffect(() => setPageIndex(0), [tab, query, only, level]);
  const match = (l) =>
    level === 'all' ||
    (level === 'error'
      ? l.level != null && l.level <= 3
      : level === 'warning'
        ? l.level === 4
        : level === 'debug'
          ? l.level === 7
          : [5, 6].includes(l.level));
  const entries = (resource.data || []).map(entry => entry.time == null ? entry : {
    ...entry, text: new Date(entry.time).toLocaleString(getLanguage()) + ' ' + entry.text,
  });
  const filtered = entries.filter(
    (l) => match(l) && (!only || l.text.toLowerCase().includes(query.toLowerCase())),
  );
  const pages = small && filtered.length > 200 ? Math.ceil(filtered.length / 100) : 1;
  const at = follow ? pages - 1 : Math.min(pageIndex, pages - 1);
  const shown = pages > 1 ? filtered.slice(at * 100, (at + 1) * 100) : filtered;
  function go(index) {
    setFollow(false);
    setPageIndex(index);
    box.current?.scrollIntoView({ block: 'start' });
  }
  return (
    <Tile
      icon={page.icon}
      title={tab === 'kernel' ? tr('内核日志') : tr('系统日志')}
      side={<Refresh resource={resource} />}
    >
      <Toolbar>
        <Search value={query} onChange={setQuery} />
        <Segmented
          options={ [['all',tr('全部')], ['error',tr('错误')], ['warning',tr('警告')], ['info',tr('信息')], ['debug',tr('调试')]] }
          value={level}
          onChange={setLevel}
          label={tr('日志级别')}
        />
        <Check label={tr('只看匹配行')} value={only} set={setOnly} />
        <Check label={tr('自动刷新')} value={auto} set={setAuto} />
        <Check label={tr('跟随最新')} value={follow} set={setFollow} />
        <Button
          disabled={!resource.data}
          onClick={() =>
            saveBlob(
              new Blob([filtered.map((l) => l.text).join('\n')], { type: 'text/plain' }),
              tab + '.txt',
            )
          }
        >
          {tr('下载')}
        </Button>
      </Toolbar>
      <Resource resource={resource}>
        {() =>
          filtered.length ? (
            <div className="logview" ref={box} tabIndex={0}>
              {shown.map((l, i) => (
                <div key={i} className={l.level <= 3 ? 'err' : l.level === 4 ? 'warn' : undefined}>
                  {highlight(l.text, query)}
                </div>
              ))}
            </div>
          ) : (
            <Empty>{tr('没有匹配的日志')}</Empty>
          )
        }
      </Resource>
      {pages > 1 && <nav className="pager" aria-label={tr('表格分页')}>
        <Button disabled={!at} onClick={() => go(at - 1)}>{tr('上一页')}</Button>
        <span>{tr('第 {0} / {1} 页', at + 1, pages)}</span>
        <Button disabled={at + 1 >= pages} onClick={() => go(at + 1)}>{tr('下一页')}</Button>
      </nav>}
    </Tile>
  );
}
export const Check = ({ label, value, set }) => (
  <Toggle label={label} checked={value} onChange={set} />
);
function Processes({ page }) {
  const [query, setQuery] = useState(''),
    [auto, setAuto] = useState(false);
  const resource = useResource('processes', processList, auto ? 5000 : 0),
    action = useAction(),
    { confirm } = useFeedback();
  const signal = (row, s) =>
    action.run(async () => {
      if (
        s === 'KILL' &&
        !(await confirm({
          title: msg('强制结束进程？'),
          body: msg('{0}（PID {1}）将立即停止。', row.command, row.id),
          action: msg('强制结束'),
          danger: true,
        }))
      )
        return;
      await execOk('/bin/kill', ['-' + s, String(row.id)]);
      resource.refresh();
    });
  return (
    <Tile icon={page.icon} title={tr('运行中的进程')} side={<Refresh resource={resource} />}>
      <Toolbar>
        <Search value={query} onChange={setQuery} />
        <Check label={tr('自动刷新')} value={auto} set={setAuto} />
      </Toolbar>
      <Resource resource={resource}>
        {(rows) => (
          <DataTable
            rows={rows}
            query={query}
            cols={[
              ['id', 'PID', { hideSmall: true, under: true }],
              ['user', tr('所有者'), { hideSmall: true, under: true }],
              [
                'command',
                tr('命令'),
                {
                  render: (r) => (
                    <details className="command-details"><summary className="command">{r.command}</summary></details>
                  ),
                },
              ],
              ['cpu', 'CPU (%)'],
              ['mem', tr('内存 (%)')],
            ]}
            actions={(r) =>
              [
                ['HUP', tr('挂起'), IconDown],
                ['TERM', tr('终止'), IconPower],
                ['KILL', tr('强制结束'), IconTrash],
              ].map(([s, label, icon]) => ({
                label,
                icon,
                danger: s === 'KILL',
                onClick: () => signal(r, s),
              }))
            }
          />
        )}
      </Resource>
    </Tile>
  );
}
function nftText(node) {
  if (node == null) return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(nftText).join(tr('，'));
  if (node.match) return [nftText(node.match.left), node.match.op, nftText(node.match.right)].join(' ');
  if (node.payload) return [node.payload.protocol, node.payload.field].join(' ');
  if (node.meta || node.ct) return (node.meta || node.ct).key;
  if (node.prefix) return nftText(node.prefix.addr) + '/' + node.prefix.len;
  return Object.entries(node)
    .map(
      ([k, v]) =>
        (({
          accept: tr('接受'),
          drop: tr('丢弃'),
          reject: tr('拒绝'),
          return: tr('返回'),
          masquerade: tr('动态伪装'),
          limit: tr('限制'),
        })[k] || k) +
        ' ' +
        nftText(v),
    )
    .join(' ');
}
function FirewallStatus({ page }) {
  const res = useResource(
    'nft',
    async () => JSON.parse(await execOk('/usr/sbin/nft', ['--json', 'list', 'ruleset'])).nftables,
  );
  const { confirm } = useFeedback(),
    action = useAction();
  const change = (reset) =>
    action.run(async () => {
      if (
        !(await confirm({
          title: reset ? msg('重置计数器？') : msg('重启防火墙？'),
          body: reset ? msg('现有包数和字节统计将清零。') : msg('防火墙会重新载入当前规则。'),
          action: reset ? msg('重置') : msg('重启'),
          danger: true,
        }))
      )
        return;
      if (reset) await execOk('/usr/sbin/nft', ['reset', 'rules']);
      else await serviceAction('firewall', 'restart', confirm);
      res.refresh();
    });
  return (
    <>
      <Tile icon={page.icon} title={tr('防火墙操作')} side={<Refresh resource={res} />}>
        <Toolbar>
          <Button disabled={action.busy} onClick={() => change(true)}>
            {tr('重置计数器')}
          </Button>
          <Button disabled={action.busy} onClick={() => change(false)}>
            {tr('重启防火墙')}
          </Button>
        </Toolbar>
      </Tile>
      <Resource resource={res}>
        {(data) =>
          data.some((e) => e.table) ? (
            data
              .filter((e) => e.table)
              .map(({ table: t }) => (
                <Tile
                  icon={page.icon}
                  key={t.family + t.name}
                  title={t.name}
                  side={<Badge>{t.family}</Badge>}
                >
                  {data
                    .filter((e) => e.chain?.family === t.family && e.chain.table === t.name)
                    .map(({ chain: c }) => {
                      const rules = data.filter(
                        (e) =>
                          e.rule?.family === t.family && e.rule.table === t.name && e.rule.chain === c.name,
                      );
                      const id = (n) => 'chain-' + t.family + '-' + t.name + '-' + n;
                      return (
                        <details className="more" id={id(c.name)} key={c.name}>
                          <summary>
                            {c.name} ·{' '}
                            {[c.hook, c.prio, c.policy, tr('{0} 条规则', rules.length)]
                              .filter((x) => x != null)
                              .join(' · ')}
                          </summary>
                          {rules.map(({ rule: r }, i) => (
                            <div className="rule-line" key={r.handle ?? i}>
                              <span>
                                {r.expr
                                  .filter((x) => !x.counter)
                                  .map((x, j) =>
                                    x.jump || x.goto ? (
                                      <button
                                        className="th-sort"
                                        key={j}
                                        onClick={() => {
                                          const el = document.getElementById(id((x.jump || x.goto).target));
                                          if (el) {
                                            el.open = true;
                                            el.scrollIntoView({ block: 'center' });
                                          }
                                        }}
                                      >
                                        {tr('跳转至 {0}', (x.jump || x.goto).target)}
                                      </button>
                                    ) : (
                                      <span key={j}>{nftText(x)} </span>
                                    ),
                                  )}
                                {r.comment && <small>{r.comment}</small>}
                              </span>
                              {r.expr
                                .filter((x) => x.counter)
                                .map((x, j) => (
                                  <Badge key={j}>
                                    {tr('{0} 包 · {1}', x.counter.packets, bytes(x.counter.bytes || 0))}
                                  </Badge>
                                ))}
                            </div>
                          ))}
                        </details>
                      );
                    })}
                </Tile>
              ))
          ) : (
            <Tile icon={page.icon} title={tr('规则集')}>
              <Empty>{tr('暂无防火墙规则')}</Empty>
            </Tile>
          )
        }
      </Resource>
    </>
  );
}
export default function StatusPages({ page, tab }) {
  const Component = {
    routes: RouteTable,
    logs: Logs,
    processes: Processes,
    'firewall-status': FirewallStatus,
    realtime: Realtime,
    channels: Channels,
  }[page.id];
  return (
    <div className="bento">
      <Component page={page} tab={tab} />
    </div>
  );
}
