import { useRef, useState } from 'react';
import { tr, MessageError } from '../../i18n/language.js';
import { readFile, execOk } from '../../lib/fs.js';
import { bytes } from '../../lib/format.js';
import {
  macVendor,
  onlineHosts,
  samplingSeconds,
  summarizeTraffic,
  trafficSnapshot,
  trafficTotals,
} from '../../lib/onliner.js';
import { call } from '../../lib/ubus.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { Rows, Tile } from '../../ui/Tile.jsx';
import { Button, FormRow, Select, Toolbar } from '../../ui/Fields.jsx';
import { DataTable, Refresh, Resource, Search, useAction, useResource } from '../PageTools.jsx';
import { Dialog } from '../../ui/Feedback.jsx';

const dataCols = [
  ['conns', '连接数'],
  ['rx_bytes', '下载流量', { render: (r) => bytes(r.rx_bytes) }],
  ['rx_pkts', '下载包数'],
  ['tx_bytes', '上传流量', { render: (r) => bytes(r.tx_bytes) }],
  ['tx_pkts', '上传包数'],
];
const speed = (value) => (value == null ? '—' : bytes(value) + '/s');
async function loadHosts() {
  const [arp, leases, neighbors] = await Promise.all([
    readFile('/proc/net/arp'),
    readFile('/tmp/dhcp.leases').catch((e) => {
      if (e.code === 4) return '';
      throw e;
    }),
    execOk('/sbin/ip', ['-6', 'neigh', 'show']),
  ]);
  return onlineHosts(arp, leases, neighbors);
}
const percent = (part, total) => (total ? (100 * part) / total : 0).toFixed(1) + '%';
let registry;
function HostDetail({ row }) {
  const addresses = [...new Set(row.records.map((r) => r.ip))];
  const ptr = useResource('onliner/ptr/' + addresses.join(','), () =>
    call('network.rrdns', 'lookup', { addrs: addresses.slice(0, 100), timeout: 1000, limit: 100 }),
  );
  const [vendor, setVendor] = useState(null),
    action = useAction();
  return (
    <>
      <Rows
        rows={[
          [tr('反向 DNS 名称'), [...new Set(Object.values(ptr.data || {}))].join(', ') || '—'],
          [
            tr('网卡厂商'),
            vendor ?? (
              <Button
                busy={action.busy}
                onClick={() =>
                  action.run(async () => {
                    if (!registry) {
                      const res = await fetch(
                        'https://raw.githubusercontent.com/jow-/oui-database/99e94f0d91367a8a8b0f60e9b5699ddcc2a5edf0/oui.json',
                        {
                          credentials: 'omit',
                          referrerPolicy: 'no-referrer',
                          signal: AbortSignal.timeout(8000),
                        },
                      );
                      if (!res.ok) throw new MessageError('无法读取网卡厂商数据库。');
                      registry = await res.json();
                    }
                    setVendor(macVendor(registry, row.host) || tr('未知'));
                  })
                }
              >
                {tr('查询网卡厂商')}
              </Button>
            ),
          ],
        ]}
      />
    </>
  );
}
function Totals({ rows, tab }) {
  const t = trafficTotals(rows),
    total = t.rx_bytes + t.tx_bytes;
  const summary =
    tab === 'ipv6'
      ? [
          [tr('仅 IPv4 / 仅 IPv6 / 双栈主机'), [t.v4, t.v6, t.dual].join(' / ')],
          [tr('支持 IPv6 的主机占比'), percent(t.v6 + t.dual, t.hosts)],
          [tr('IPv6 流量占比'), percent(t.rx6 + t.tx6, total)],
          [tr('IPv6 下载 / 上传'), [bytes(t.rx6), bytes(t.tx6)].join(' / ')],
        ]
      : [
          [tr(tab === 'protocols' ? '协议数' : '主机数'), tab === 'protocols' ? t.protocols : t.hosts],
          [tr('连接数'), t.conns],
          [tr('下载流量'), bytes(t.rx_bytes)],
          [tr('上传流量'), bytes(t.tx_bytes)],
        ];
  return <Rows rows={summary} />;
}
function Traffic({ page, tab, hosts }) {
  const periods = useResource('nlbw/periods', async () =>
    (await execOk('/usr/sbin/nlbw', ['-c', 'list']))
      .trim()
      .split(/\s+/)
      .filter((v) => /^\d{4}-\d\d-\d\d$/.test(v)),
  );
  const [period, setPeriod] = useState('current'),
    [detail, setDetail] = useState(null),
    [query, setQuery] = useState('');
  const previous = useRef(null),
    action = useAction();
  const form = useUciForm(['nlbwmon'], { page: 'onliner-sampling' });
  const settings = form.sections('nlbwmon', 'nlbwmon')[0];
  const saved = form.base?.nlbwmon.find((r) => r['.type'] === 'nlbwmon')?.refresh_interval || '30s';
  const key = 'nlbw/' + tab + '/' + period + '/' + saved;
  const state = useResource(
    key,
    async () => {
      const records = trafficSnapshot(
        JSON.parse(await execOk('/usr/libexec/openwrt-panel-utility', ['traffic', period])),
      );
      const now = performance.now(),
        last = previous.current?.key === key ? previous.current : null;
      const groups = summarizeTraffic(records, tab, last?.groups, last ? (now - last.now) / 1000 : 0);
      previous.current = { key, groups, now };
      return [...groups.values()].sort((a, b) => b.rx_bytes + b.tx_bytes - (a.rx_bytes + a.tx_bytes));
    },
    period === 'current' ? Math.min(2147483, samplingSeconds(saved)) * 1000 : 0,
  );
  const names = new Map((hosts.data || []).map((h) => [h.id, h.name]));
  const display = (r) =>
    tab === 'protocols'
      ? r.id
      : names.get(r.host) && names.get(r.host) !== '—'
        ? names.get(r.host) + ' · ' + r.id
        : r.id;
  const totalBytes = (state.data || []).reduce((sum, row) => sum + row.rx_bytes + row.tx_bytes, 0);
  const selected = state.data?.find((r) => r.id === detail);
  return (
    <Tile
      icon={page.icon}
      title={tr(tab === 'protocols' ? '应用协议' : tab === 'ipv6' ? 'IPv4 与 IPv6 流量' : '终端流量')}
      side={<Refresh resource={state} />}
    >
      <FormRow label={tr('统计周期')}>
        <Select
          value={period}
          onChange={(v) => {
            setDetail(null);
            setPeriod(v);
          }}
          options={[['current', tr('当前周期')], ...(periods.data || [])]}
        />
      </FormRow>
      {settings && (
        <FormRow label={tr('流量采样间隔')}>
          <Select
            value={settings.refresh_interval || '30s'}
            onChange={(v) => form.set('nlbwmon', settings['.name'], 'refresh_interval', v)}
            options={[...new Set(['2s', '5s', '10s', '30s', '60s', settings.refresh_interval || '30s'])]}
          />
        </FormRow>
      )}
      <Toolbar>
        <Search value={query} onChange={setQuery} />
        <Button
          busy={action.busy}
          onClick={() =>
            action.run(async () => {
              await execOk('/usr/sbin/nlbw', ['-c', 'commit']);
              periods.refresh();
              state.refresh();
            })
          }
        >
          {tr('写入流量统计')}
        </Button>
      </Toolbar>
      {(state.error || periods.error) && (
        <a className="sbtn" href="#/software/available?q=nlbwmon">
          {tr('查看 nlbwmon 软件包')}
        </a>
      )}
      <Resource resource={state}>
        {(rows) => (
          <>
            <Totals rows={rows} tab={tab} />
            <DataTable
              stack
              rows={rows.map((r) => ({ ...r, label: display(r) }))}
              query={query}
              onRowClick={(r) => setDetail(r.id)}
              cols={[
                ['label', tab === 'protocols' ? '应用协议' : '主机'],
                [
                  'share',
                  '流量占比',
                  {
                    sortValue: (r) => r.rx_bytes + r.tx_bytes,
                    render: (r) => {
                      const value = r.rx_bytes + r.tx_bytes;
                      return (
                        <span>
                          <meter value={value} max={totalBytes || 1} /> {percent(value, totalBytes)}
                        </span>
                      );
                    },
                  },
                ],
                ...dataCols,
                ...(period === 'current'
                  ? [
                      ['down', '下载速率', { render: (r) => speed(r.down) }],
                      ['up', '上传速率', { render: (r) => speed(r.up) }],
                    ]
                  : []),
              ]}
            />
          </>
        )}
      </Resource>
      {selected && (
        <Dialog wide title={display(selected)} onClose={() => setDetail(null)}>
          {tab !== 'protocols' && <HostDetail key={selected.host} row={selected} />}
          <DataTable
            stack
            rows={selected.records}
            rowKey={(r) => JSON.stringify([r.family, r.mac, r.ip, r.proto, r.port])}
            cols={[
              ['ip', 'IP 地址'],
              ['mac', 'MAC 地址'],
              ['layer7', '应用协议'],
              ['proto', '协议'],
              ['port', '端口'],
              ...dataCols,
            ]}
          />
        </Dialog>
      )}
      <SaveBar form={form} />
    </Tile>
  );
}
export default function Onliner({ page, tab }) {
  const [query, setQuery] = useState('');
  const hosts = useResource('onliner/hosts', loadHosts, 5000);
  return (
    <div className="bento">
      {tab && tab !== 'hosts' ? (
        <Traffic {...{ page, tab, hosts }} />
      ) : (
        <Tile icon={page.icon} title={tr('在线主机')} side={<Refresh resource={hosts} />}>
          <Toolbar>
            <Search value={query} onChange={setQuery} />
          </Toolbar>
          <Resource resource={hosts}>
            {(rows) => (
              <>
                <p className="tile__note">{tr('在线设备数：{0}', rows.length)}</p>
                <DataTable
                  rows={rows}
                  query={query}
                  cols={[
                    ['name', '主机名'],
                    ['addresses', 'IP 地址', { hideSmall: true, under: true }],
                    ['id', 'MAC 地址', { hideSmall: true }],
                    ['devices', '接口'],
                  ]}
                />
              </>
            )}
          </Resource>
        </Tile>
      )}
    </div>
  );
}
