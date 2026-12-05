import { tr } from '../../i18n/language.js';
import { useEffect, useRef, useState } from 'react';
import { call } from '../../lib/ubus.js';
import { readFile } from '../../lib/fs.js';
import { bytes } from '../../lib/format.js';
import { bandName, connections, radioList, secureName } from '../../lib/statusData.js';
import { Badge, Button, Empty, Segmented, Select, Toolbar } from '../../ui/Fields.jsx';
import { Tile, Rows } from '../../ui/Tile.jsx';
import { Chart } from '../../ui/Chart.jsx';
import { LiveRatePicker } from '../../ui/LiveRatePicker.jsx';
import { useLiveRate } from '../../lib/liveRate.js';
import History from './History.jsx';
import { ChannelChart, spanOf } from './ChannelChart.jsx';
import { DataTable, Refresh, Resource, Search, useResource } from '../PageTools.jsx';

// A sample at the pace the live charts are set to (liveRate.js); the last 91 are kept.
function useSamples(key, load) {
  const points = useRef({ key: null, rows: [] });
  const rate = useLiveRate();
  return useResource(
    key,
    async () => {
      const sample = await load();
      if (points.current.key !== key) points.current = { key, rows: [] };
      const rows = [...points.current.rows, { ...sample, time: performance.now() }].slice(-91);
      points.current = { key, rows };
      return rows;
    },
    rate,
  );
}
// Live samples carry `time` (when each arrived), which the chart slides by.
function Trace({ rows, keys, names, unit, layout }) {
  const rate = useLiveRate();
  const recent = rows.slice(-92);
  const series = keys.map((k, i) => ({
    label: names[i],
    values: recent.map((r) => Number(r[k])),
  }));
  return <Chart series={series} times={recent.map((r) => r.time)} unit={unit} interval={rate / 1000} layout={layout} />;
}
function WirelessGraph({ page, info }) {
  const res = useSamples(info.device, () => call('iwinfo', 'info', { device: info.device }));
  return (
    <Tile icon={page.icon} title={info.ssid || info.device} side={<Badge>{bandName(info)}</Badge>}>
      <Resource resource={res}>
        {(rows) => (
          <>
            <Trace rows={rows} keys={['signal', 'noise']} names={[tr('信号'), tr('噪声')]} unit="dBm" />
            <Rows rows={[[tr('当前速率'), (Number(rows.at(-1).bitrate || 0) / 1000).toFixed(1) + ' Mbit/s']]} />
          </>
        )}
      </Resource>
    </Tile>
  );
}
function Bandwidth({ page, devices }) {
  const [chosen, setChosen] = useState('');
  const device = devices.includes(chosen) ? chosen : devices[0];
  const res = useSamples(device, () => call('network.device', 'status', { name: device }));
  return (
    <Tile icon={page.icon} title={tr('设备带宽')}>
      <Toolbar>
        <Select aria-label={tr('网络设备')} value={device} options={devices} onChange={setChosen} />
      </Toolbar>
      <Resource resource={res}>
        {(rows) => {
          const deltas = rows.slice(1).flatMap((p, i) => {
            const a = rows[i],
              dt = (p.time - a.time) / 1000,
              rx = p.statistics?.rx_bytes - a.statistics?.rx_bytes,
              tx = p.statistics?.tx_bytes - a.statistics?.tx_bytes;
            return dt > 0 && rx >= 0 && tx >= 0 ? [{ rx: rx / dt, tx: tx / dt, time: p.time }] : [];
          });
          const aggr = (key, fn) => (deltas.length ? bytes(fn(deltas.map((x) => x[key]))) + '/s' : '—');
          return (
            <>
              <Trace rows={deltas} keys={['rx', 'tx']} names={[tr('接收'), tr('发送')]} unit="rate" layout="mirror" />
              <DataTable
                rows={['rx', 'tx'].map((key, i) => ({
                  id: key,
                  kind: i ? tr('发送') : tr('接收'),
                  current: aggr(key, (a) => a.at(-1)),
                  avg: aggr(key, (a) => a.reduce((x, y) => x + y, 0) / a.length),
                  peak: aggr(key, (a) => Math.max(...a)),
                }))}
                cols={[
                  ['kind', tr('方向')],
                  ['current', tr('当前')],
                  ['avg', tr('平均')],
                  ['peak', tr('峰值')],
                ]}
              />
            </>
          );
        }}
      </Resource>
    </Tile>
  );
}
function LoadOrConnections({ page, tab }) {
  const [query, setQuery] = useState('');
  const res = useSamples(tab, async () => {
    if (tab === 'load') {
      const { load } = await call('system', 'info');
      return Object.fromEntries(load.map((v, i) => [i, v / 65536]));
    }
    const rows = connections(await readFile('/proc/net/nf_conntrack'));
    return {
      rows,
      tcp: rows.filter((r) => r.protocol === 'tcp').length,
      udp: rows.filter((r) => r.protocol === 'udp').length,
      other: rows.filter((r) => !['tcp', 'udp'].includes(r.protocol)).length,
    };
  });
  const title = tab === 'load' ? tr('平均负载') : tr('活动连接');
  return (
    <>
      <Tile icon={page.icon} title={title} side={<Refresh resource={res} />}>
        <Resource resource={res}>
          {(history) =>
            tab === 'load' ? (
              <>
                <Trace rows={history} keys={[0, 1, 2]} names={[tr('1 分钟'), tr('5 分钟'), tr('15 分钟')]} />
                <Rows rows={[1, 5, 15].map((n, i) => [tr('{0} 分钟', n), history.at(-1)[i].toFixed(2)])} />
              </>
            ) : (
              <Trace rows={history} keys={['udp', 'tcp', 'other']} names={['UDP', 'TCP', tr('其他')]} />
            )
          }
        </Resource>
      </Tile>
      {tab === 'connections' && res.data && (
        <Tile icon={page.icon} title={tr('连接列表')}>
          <Toolbar>
            <Search value={query} onChange={setQuery} />
          </Toolbar>
          <DataTable
            scroll
            rows={res.data.at(-1).rows.map(row => ({ ...row, protocol: tr(row.protocol) }))}
            query={query}
            cols={[
              ['protocol', tr('协议')],
              ['src', tr('来源')],
              ['dst', tr('目标')],
              ['bytes', tr('流量'), { render: (r) => bytes(r.bytes) }],
            ]}
            paginateAt={100}
          />
        </Tile>
      )}
    </>
  );
}
function Devices({ page, wireless }) {
  const res = useResource(wireless ? 'radios' : 'devices', async () => {
    if (wireless) return radioList();
    const { interface: ifs } = await call('network.interface', 'dump');
    return [...new Set(ifs.flatMap((i) => [i.l3_device, i.device]).filter((d) => d && !d.startsWith('@')))];
  });
  return (
    <Resource resource={res}>
      {(data) =>
        data.length ? (
          wireless ? (
            data.map((i) => <WirelessGraph key={i.device} page={page} info={i} />)
          ) : (
            <Bandwidth page={page} devices={data} />
          )
        ) : (
          <Tile icon={page.icon} title={tr('设备')}>
            <Empty>{tr('没有可用设备')}</Empty>
          </Tile>
        )
      }
    </Resource>
  );
}
export function Realtime({ page, tab }) {
  if (tab === 'history') return <History page={page} />;
  return (
    <>
      <div className="wide-tools">
        <LiveRatePicker float />
      </div>
      {['wifi', 'bandwidth'].includes(tab) ? (
        <Devices key={tab} page={page} wireless={tab === 'wifi'} />
      ) : (
        <LoadOrConnections key={tab} page={page} tab={tab} />
      )}
    </>
  );
}
export function Signal({ value }) {
  const level = value >= -55 ? 4 : value >= -67 ? 3 : value >= -78 ? 2 : 1;
  return (
    <span className="via">
      <span className="bars" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} data-on={i <= level ? '' : undefined} />
        ))}
      </span>
      {value} dBm
    </span>
  );
}
function Scan({ page, info }) {
  const res = useResource(info.device, async () => {
    const [scan, freq] = await Promise.all([
      call('iwinfo', 'scan', { device: info.device }, { timeout: 45000 }),
      call('iwinfo', 'freqlist', { device: info.device }),
    ]);
    return { networks: scan.results || [], frequencies: freq.results || [] };
  });
  return (
    <>
      <Tile
        icon={page.icon}
        title={tr('{0} 信道', bandName(info))}
        side={
          <Button busy={res.busy} onClick={res.refresh}>
            {tr('重新扫描')}
          </Button>
        }
      >
        <Resource resource={res}>{(data) => <ChannelChart info={info} {...data} />}</Resource>
      </Tile>
      <Tile icon={page.icon} title={tr('扫描到的网络')}>
        <Resource resource={res}>
          {({ networks }) => (
            <DataTable
              rows={networks}
              rowKey={(r) => r.bssid}
              cols={[
                ['ssid', 'SSID'],
                ['bssid', 'BSSID', { hideSmall: true, under: true }],
                ['channel', tr('信道')],
                [
                  'width',
                  tr('频宽'),
                  { hideSmall: true, render: (r) => spanOf(r).label },
                ],
                ['signal', tr('信号'), { render: (r) => <Signal value={r.signal} /> }],
                ['encryption', tr('加密'), { render: (r) => secureName(r.encryption), hideSmall: true }],
              ]}
            />
          )}
        </Resource>
      </Tile>
    </>
  );
}
export function Channels({ page }) {
  const radios = useResource('channel-radios', radioList),
    [id, setId] = useState('');
  return (
    <Resource resource={radios}>
      {(list) => {
        if (!list.length)
          return (
            <Tile icon={page.icon} title={tr('无线频段')}>
              <Empty>{tr('没有可扫描的无线设备')}</Empty>
            </Tile>
          );
        const info = list.find((r) => r.device === id) || list[0];
        return (
          <>
            <div className="wide-tools">
              <Segmented
                float
                label={tr('无线频段')}
                options={list.map((r) => [r.device, bandName(r)])}
                value={info.device}
                onChange={setId}
              />
            </div>
            <Scan key={info.device} page={page} info={info} />
          </>
        );
      }}
    </Resource>
  );
}
