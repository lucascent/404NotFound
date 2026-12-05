// The overview's network tiles. Each takes `p` (the tile's props: title, width, and its handle and
// tools while the overview is being arranged), `tile` (its key, type and settings) and `caps`
// (what the router has, lib/overview/hardware.js), and reads what it shows from the shared store.
import { tr } from '../../../i18n/language.js';
import { IconDown, IconUp } from '../../../components/icons.jsx';
import { Tile, Rows, Status, Meter } from '../../../ui/Tile.jsx';
import { Chart } from '../../../ui/Chart.jsx';
import { RateTicker } from '../../../ui/LiveChart.jsx';
import { useLiveRate } from '../../../lib/liveRate.js';
import { Badge } from '../../../ui/Fields.jsx';
import { duration, percent } from '../../../lib/format.js';
import { useSource, useSources } from '../../../lib/overview/sources.js';
import { generation, lanRange, maxSpeed, medium, signalLevel, speedLabel, speedOf } from '../../../lib/overview/parse.js';
import { Reading, Socket, Spark, ago, isCellular, rateText, trafficDevice, v4, wanOf } from '../parts.jsx';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function Bars({ level, title }) {
  if (level == null) return null;
  return (
    <span className="bars" title={title} aria-label={title}>
      {[1, 2, 3, 4].map((i) => (
        <i key={i} data-on={i <= level ? '' : undefined} />
      ))}
    </span>
  );
}
const wifiLevel = (dbm) => (dbm == null ? null : dbm >= -55 ? 4 : dbm >= -65 ? 3 : dbm >= -72 ? 2 : 1);

export function WanTile({ p, caps }) {
  const dump = useSource('netdump');
  const wan = wanOf(dump.value, caps);
  const status = wan && !dump.error && (
    <Status up={wan.up === true && !wan.pending} off={wan.pending ? tr('正在连接') : wan.up === false ? tr('已断开') : tr('状态未知')} />
  );
  return (
    <Tile {...p} href="#/interfaces" side={status}>
      <Reading entry={dump}>
        {(list) => {
          if (!wan) return <p className="tile__note">{tr('没有找到外网接口')}</p>;
          const v6 = list.find((i) => i.interface === wan.interface + '6' || i.interface === 'wan6');
          const ip6 = wan['ipv6-address']?.[0] || v6?.['ipv6-address']?.[0] || v6?.['ipv6-prefix-assignment']?.[0];
          return (
            <>
              <p className="hero-num">{v4(wan)?.address || '—'}</p>
              <Rows
                rows={[
                  [
                    tr('协议'),
                    <span className="ov-inline" key="proto">
                      {String(wan.proto || '—').toUpperCase()}
                      {isCellular(wan) && <Badge>{tr('蜂窝')}</Badge>}
                    </span>,
                  ],
                  !wan.up && [tr('接口'), wan.interface],
                  [tr('网关'), wan.route?.find((r) => r.mask === 0)?.nexthop || '—'],
                  ['DNS', (wan['dns-server'] || []).join(tr('、')) || '—'],
                  ip6 && ['IPv6', ip6.address],
                  wan.up && [tr('已连接'), duration(wan.uptime || 0)],
                ]}
              />
            </>
          );
        }}
      </Reading>
    </Tile>
  );
}

// The rates through one interface (the WAN unless set otherwise), live, at the live charts' pace.
export function TrafficTile({ p, tile, caps }) {
  const dump = useSource('netdump');
  const name = tile.opts?.iface;
  const dev = trafficDevice(dump.value, caps, name);
  const iface = name || wanOf(dump.value, caps)?.interface;
  const label = !name || iface === caps.wanIface ? tr('外网') : iface === 'lan' ? tr('局域网') : iface;
  return (
    <Tile {...p} nohold side={<span className="tile__note">{label}</span>}>
      <Reading entry={dump}>
        {() => dev ? (
          <TrafficChart device={dev} />
        ) : (
          <p className="tile__note">{iface ? tr('接口 {0} 现在没有设备', iface) : tr('没有找到外网接口')}</p>
        )}
      </Reading>
    </Tile>
  );
}

function TrafficChart({ device }) {
  const live = useSource('traffic', device);
  const { history } = live;
  const rate = useLiveRate();
  return (
    <Reading entry={live}>
      {({ rx, tx }) => (
        <div className="traffic">
          <div className="rates">
            <p className="rate rate--rx" title={tr('下载')}>
              <IconDown size={16} />
              <RateTicker value={rx ?? undefined} />
            </p>
            <p className="rate rate--tx" title={tr('上传')}>
              <IconUp size={16} />
              <RateTicker value={tx ?? undefined} />
            </p>
          </div>
          <Chart
            series={[
              { values: history.map((s) => s.rx), label: tr('下载') },
              { values: history.map((s) => s.tx), label: tr('上传') },
            ]}
            times={history.map((s) => s.t)}
            window={90}
            unit="rate"
            interval={rate / 1000}
            layout="mirror"
            height={150}
          />
        </div>
      )}
    </Reading>
  );
}

// Which interface a port carries: the one whose device it is, or whose bridge it is in.
function roleOf(port, interfaces, devices) {
  for (const i of interfaces || []) {
    const dev = i.device;
    if (!dev) continue;
    if (dev === port || devices?.[dev]?.['bridge-members']?.includes(port)) return i.interface;
  }
  return null;
}
const ROLE = (name, caps) =>
  !name ? tr('未使用') : name === caps.wanIface || /^wan/.test(name) ? 'WAN' : name === 'lan' ? 'LAN' : name.toUpperCase();

export function PortsTile({ p, caps }) {
  const s = useSources([['netdev'], ['netdump']]);
  const netdev = s.netdev;
  const dump = s.netdump.value;
  return (
    <Tile {...p} href="#/interfaces/devices">
      <Reading entry={netdev}>
        {({ devices, rates }) => {
          const ports = caps.portNames.map((name) => {
            const d = devices[name] || {};
            const role = roleOf(name, dump, devices);
            const link = speedOf(d.speed, d.duplex);
            const up = Boolean(d.carrier ?? d.up) && (link || d.carrier);
            return { name, d, role, link, up, top: maxSpeed(d['link-supported']), medium: medium(d['link-supported']) || 'rj45', rate: rates[name] };
          });
          ports.sort((a, b) => (ROLE(b.role, caps) === 'WAN') - (ROLE(a.role, caps) === 'WAN'));
          if (!ports.length) return <p className="tile__note">{tr('设备未报告物理网口')}</p>;
          return (
            <ul className="ov-ports">
              {ports.map((port) => (
                <li key={port.name} className="ov-port card" data-up={port.up ? '' : undefined}>
                  <div className="ov-port__top">
                    <Socket medium={port.medium} up={port.up} active={(port.rate?.rx || 0) + (port.rate?.tx || 0) > 0} />
                    <span className="ov-port__role" data-role={ROLE(port.role, caps)}>{ROLE(port.role, caps)}</span>
                  </div>
                  <b className="ov-port__name">{port.name}</b>
                  <p className="ov-port__speed">
                    {port.up && port.link
                      ? speedLabel(port.link.mbps) + (port.link.duplex === 'half' ? ' ' + tr('半双工') : '')
                      : port.medium === 'sfp' && !port.d.carrier
                        ? tr('未插入')
                        : tr('未连接')}
                    {port.up && port.link && port.top > port.link.mbps && (
                      <small>{tr('最高 {0}', speedLabel(port.top))}</small>
                    )}
                  </p>
                  {port.up && (
                    <p className="ov-port__rates">
                      <span title={tr('接收')}>↓ {rateText(port.rate?.rx)}</span>
                      <span title={tr('发送')}>↑ {rateText(port.rate?.tx)}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          );
        }}
      </Reading>
    </Tile>
  );
}

export function LanTile({ p }) {
  const s = useSources([['netdump'], ['dhcp'], ['clients']]);
  return (
    <Tile {...p} href="#/interfaces">
      <Reading entry={s.netdump}>
        {(list) => {
          const lan = list.find((i) => i.interface === 'lan');
          if (!lan) return <p className="tile__note">{tr('没有 lan 接口')}</p>;
          const a = v4(lan);
          const pool = Object.values(s.dhcp.value || {}).find((x) => x['.type'] === 'dhcp' && x.interface === 'lan');
          return (
            <>
              <p className="hero-num">
                {a?.address || '—'}
                {a && <span className="hero-num__unit">{`/${a.mask}`}</span>}
              </p>
              <Rows
                rows={[
                  ['DHCP', s.dhcp.value ? (pool && pool.ignore !== '1' ? tr('已开启') : tr('已关闭')) : '—'],
                  [tr('地址池'), (pool && lanRange(a?.address, a?.mask, pool.start, pool.limit)) || '—'],
                  [tr('在线设备'), s.clients.value ? tr('{0} 台', s.clients.value.devices.length) : '—'],
                ]}
              />
            </>
          );
        }}
      </Reading>
    </Tile>
  );
}

export function WirelessTile({ p }) {
  const clients = useSource('clients');
  return (
    <Tile {...p} href="#/wireless">
      <Reading entry={clients}>
        {({ radios }) =>
          radios.length ? (
            <ul className="radios">
              {radios.map((r) => (
                <li key={r.id} className="radio">
                  <div className="radio__band">
                    <b>{r.band} GHz</b>
                    <Status up={r.up} on={tr('已开启')} off={tr('已关闭')} />
                  </div>
                  <p className="radio__ssid">{r.ssid || '—'}</p>
                  <p className="radio__meta">{tr('信道 {0} · {1} · {2} 台设备', r.channel, r.width ? r.width + ' MHz' : '—', r.clients)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tile__note">{tr('无线网络都已关闭')}</p>
          )
        }
      </Reading>
    </Tile>
  );
}

export function DevicesTile({ p }) {
  const clients = useSource('clients');
  const count = clients.value?.devices.length;
  return (
    <Tile {...p} href="#/dhcp" side={count != null && <span className="tile__note">{tr('{0} 台在线', count)}</span>}>
      <Reading entry={clients}>
        {({ devices }) => (
          <>
            <table className="devices">
              <thead>
                <tr>
                  <th>{tr('名称')}</th>
                  <th className="devices__ip">{tr('IP 地址')}</th>
                  <th className="hide-sm">MAC</th>
                  <th>{tr('连接')}</th>
                </tr>
              </thead>
              <tbody>
                {devices.slice(0, 8).map((d) => (
                  <tr key={d.mac}>
                    <td className="devices__name">
                      {d.name || '—'}
                      <small className="devices__sub mono">{d.ip || '—'}</small>
                    </td>
                    <td className="mono devices__ip">{d.ip || '—'}</td>
                    <td className="mono hide-sm">{d.mac}</td>
                    <td>
                      <span className="via">
                        {d.via === 'lan' ? tr('局域网') : d.via + ' GHz'}
                        <Bars level={wifiLevel(d.signal)} title={d.signal != null ? tr('信号 {0} dBm', d.signal) : undefined} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <a className="tile__more" href="#/dhcp/leases">
              {tr('查看全部')}
            </a>
          </>
        )}
      </Reading>
    </Tile>
  );
}

export function ConnectionsTile({ p }) {
  const conntrack = useSource('conntrack');
  return (
    <Tile {...p} href="#/realtime/connections" nohold>
      <Reading entry={conntrack}>
        {({ count, max }) => (
          <>
            <p className="hero-num">
              {finite(count) ? count.toLocaleString() : '—'}
            </p>
            <Spark values={conntrack.history} className="ov-spark-wide" />
            {finite(max) && max > 0 && (
              <Meter
                label={tr('连接跟踪表')}
                value={count / max}
                detail={`${percent(count / max)} · ${max.toLocaleString()}`}
                tone={count / max > 0.85 ? 'danger' : undefined}
              />
            )}
          </>
        )}
      </Reading>
    </Tile>
  );
}

// Round-trip time and loss to the targets 历史统计 probes, over the last two hours.
export function LatencyTile({ p, tile, caps }) {
  const targets = (tile.opts?.targets?.length ? tile.opts.targets : caps.targets || []).filter((t) => caps.targets?.includes(t)).slice(0, 4);
  const param = targets.join('|');
  const latency = useSource('latency', param || undefined);
  return (
    <Tile {...p} href="#/realtime/history" nohold side={<span className="tile__note">{tr('最近 2 小时')}</span>}>
      {!targets.length ? (
        <p className="tile__note">{tr('历史统计里还没有设延迟探测目标')}</p>
      ) : (
        <Reading entry={latency}>
          {(lines) => (
            <ul className="ov-lines">
              {lines.map((l) => {
                const now = l.latency.findLast((x) => finite(x));
                const lost = l.loss.findLast((x) => finite(x));
                return (
                  <li key={l.target} className="ov-line">
                    <div className="ov-line__head">
                      <b className="ov-line__name">{l.target}</b>
                      <span className="ov-line__value">
                        {finite(now) ? `${now.toFixed(now < 10 ? 1 : 0)} ms` : '—'}
                        {finite(lost) && lost > 0 && <small data-tone="danger">{tr('丢包 {0}%', Math.round(lost))}</small>}
                      </span>
                    </div>
                    <Spark values={l.latency} />
                  </li>
                );
              })}
            </ul>
          )}
        </Reading>
      )}
    </Tile>
  );
}

const MWAN_STATE = {
  online: () => tr('在线'),
  offline: () => tr('离线'),
  connecting: () => tr('正在连接'),
  disconnecting: () => tr('正在断开'),
  disabled: () => tr('已停用'),
  unknown: () => tr('未知'),
};

export function MultiwanTile({ p }) {
  const mwan3 = useSource('mwan3');
  return (
    <Tile {...p} href="#/mwan3" nohold>
      <Reading entry={mwan3}>
        {(lines) =>
          lines.length ? (
            <ul className="ov-lines ov-mwan">
              {lines.map((l) => (
                <li key={l.name} className="ov-mwan__line">
                  <div className="ov-line--row">
                    <span className="status" data-up={l.state === 'online' ? '' : undefined} data-state={l.state}>
                      <i />
                      <b>{l.name}</b>
                    </span>
                    <span className="ov-line__meta">
                      {MWAN_STATE[l.state]()}
                      {finite(l.since) && l.state !== 'disabled' && ' · ' + duration(l.since)}
                    </span>
                    <span className="ov-line__value">
                      {finite(l.latency) ? `${l.latency} ms` : '—'}
                      {finite(l.loss) && l.loss > 0 && <small data-tone="danger">{tr('丢包 {0}%', l.loss)}</small>}
                    </span>
                  </div>
                  <Spark values={(mwan3.history || []).map((h) => h?.[l.name])} className="ov-mwan__spark" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="tile__note">{tr('mwan3 里还没有接口')}</p>
          )
        }
      </Reading>
    </Tile>
  );
}

// WireGuard interfaces with their peers, Tailscale and ZeroTier.
export function VpnTile({ p }) {
  const s = useSources([['vpn'], ['netdump']]);
  const dump = s.netdump.value || [];
  return (
    <Tile {...p} href="#/services" nohold>
      <Reading entry={s.vpn}>
        {(vpn) => {
          const now = Date.now() / 1000;
          const blocks = [];
          for (const wg of vpn.wireguard || []) {
            const peers = wg.peers || [];
            const fresh = peers.filter((x) => x.handshake > 0 && now - x.handshake < 180);
            const iface = dump.find((i) => i.interface === wg.iface);
            blocks.push(
              <section key={'wg-' + wg.iface} className="ov-vpn">
                <div className="ov-vpn__head">
                  <Status up={iface ? iface.up : true} on={'WireGuard · ' + wg.iface} off={'WireGuard · ' + wg.iface} />
                  <span className="tile__note">{tr('{0}/{1} 个对端在线', fresh.length, peers.length)}</span>
                </div>
                <ul className="ov-vpn__peers">
                  {peers.slice(0, 4).map((x, i) => (
                    <li key={x.name + i}>
                      <span>{x.name}</span>
                      <span className="tile__note">{x.handshake > 0 ? ago(now - x.handshake) : tr('从未握手')}</span>
                    </li>
                  ))}
                </ul>
              </section>,
            );
          }
          if (vpn.tailscale)
            blocks.push(
              <section key="ts" className="ov-vpn">
                <div className="ov-vpn__head">
                  <Status up={vpn.tailscale.state === 'Running'} on="Tailscale" off="Tailscale" />
                  <span className="tile__note">
                    {vpn.tailscale.state === 'Running'
                      ? tr('{0}/{1} 台在线', vpn.tailscale.online ?? '—', vpn.tailscale.peers ?? '—')
                      : tr('未运行')}
                  </span>
                </div>
                {vpn.tailscale.ip && <p className="ov-vpn__ip mono">{vpn.tailscale.ip}</p>}
              </section>,
            );
          if (vpn.zerotier)
            blocks.push(
              <section key="zt" className="ov-vpn">
                <div className="ov-vpn__head">
                  <Status up={vpn.zerotier.online} on="ZeroTier" off="ZeroTier" />
                  <span className="tile__note">{vpn.zerotier.online ? tr('{0} 个网络', vpn.zerotier.networks?.length || 0) : tr('未运行')}</span>
                </div>
                {vpn.zerotier.networks?.slice(0, 2).map((n) => (
                  <p key={n.id} className="ov-vpn__ip">
                    <span>{n.name || n.id}</span> <span className="mono tile__note">{n.ips?.[0] || n.status}</span>
                  </p>
                ))}
              </section>,
            );
          return blocks.length ? <div className="ov-vpns">{blocks}</div> : <p className="tile__note">{tr('没有配置组网')}</p>;
        }}
      </Reading>
    </Tile>
  );
}

const MODEM_STATE = {
  connected: () => tr('已连接'),
  connecting: () => tr('正在连接'),
  registered: () => tr('已注册，未连接'),
  searching: () => tr('正在搜索网络'),
  enabled: () => tr('已开启'),
  disabled: () => tr('已关闭'),
  locked: () => tr('SIM 卡已锁定'),
  failed: () => tr('出错'),
};

export function ModemTile({ p, caps }) {
  const s = useSources([['modem'], ['netdump']]);
  const dump = s.netdump.value || [];
  const iface = dump.find((i) => caps.modemIfaces?.includes(i.interface));
  return (
    <Tile {...p} href="#/interfaces" nohold side={iface && <Status up={iface.up} />}>
      <Reading entry={s.modem}>
        {(modems) => {
          const m = modems[0];
          if (!m) return <p className="tile__note">{tr('没有识别到 4G/5G 模块')}</p>;
          const level = signalLevel(m);
          const gen = generation(m.tech);
          return (
            <>
              <div className="ov-modem">
                <p className="hero-num hero-num--sm">
                  {m.operator || '—'}
                  {gen && <span className="ov-gen">{gen}</span>}
                </p>
                <Bars level={level} title={finite(m.rsrp) ? `RSRP ${m.rsrp} dBm` : undefined} />
              </div>
              <Rows
                rows={[
                  [tr('状态'), MODEM_STATE[m.state]?.() || m.state || '—'],
                  iface?.up && v4(iface) && ['IP', v4(iface).address],
                  finite(m.rsrp) && ['RSRP', `${m.rsrp} dBm`],
                  finite(m.sinr) && ['SINR', `${m.sinr} dB`],
                  finite(m.rsrq) && ['RSRQ', `${m.rsrq} dB`],
                  [tr('模块'), [m.manufacturer, m.model].filter(Boolean).join(' ') || '—'],
                  iface?.up && [tr('已连接'), duration(iface.uptime || 0)],
                ]}
              />
              {modems.length > 1 && <p className="tile__foot">{tr('另有 {0} 个模块', modems.length - 1)}</p>}
            </>
          );
        }}
      </Reading>
    </Tile>
  );
}
