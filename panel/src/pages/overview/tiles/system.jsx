// The overview's system tiles: key figures, the router itself, recent changes, warnings in the
import { serviceAction } from '../../../lib/serviceGuard.js';
// log and quick actions. Same props as the network tiles (network.jsx).
import { getLanguage, tr, msg } from '../../../i18n/language.js';
import { IconGlobe, IconPower, IconRefresh, IconShield, IconSignal, IconWifi } from '../../../components/icons.jsx';
import { Tile, Rows } from '../../../ui/Tile.jsx';
import { Badge } from '../../../ui/Fields.jsx';
import { useFeedback } from '../../../ui/Feedback.jsx';
import { useAction } from '../../PageTools.jsx';
import { requestPower } from '../../../shell/Power.jsx';
import { call } from '../../../lib/ubus.js';
import { duration, rate } from '../../../lib/format.js';
import { summary, titleOf } from '../../../lib/historyFormat.js';
import { useSource, useSources } from '../../../lib/overview/sources.js';
import { actionAvailable, defaultActions, defaultStats } from '../../../lib/overview/hardware.js';
import { boardName } from '../../../lib/overview/parse.js';
import { Figure, Reading, ago, trafficDevice } from '../parts.jsx';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// Uptime as the other figures read: big numbers, small units ("12天 4小时", "4h 12m").
const UNITS = { 'zh-CN': ['天', '小时', '分'], en: ['d', 'h', 'm'] };
function uptimeFigure(seconds) {
  const [day, hour, minute] = UNITS[getLanguage()] || UNITS.en;
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts = d ? [[d, day], [h, hour]] : h ? [[h, hour], [m, minute]] : [[m, minute]];
  return parts.map(([n, unit], i) => (
    <span key={unit}>
      {i > 0 && ' '}
      {n}
      <small>{unit}</small>
    </span>
  ));
}

export const STAT_LABEL = {
  cpu: () => 'CPU',
  memory: () => tr('内存'),
  temp: () => tr('温度'),
  rx: () => tr('下载'),
  tx: () => tr('上传'),
  clients: () => tr('在线设备'),
  conns: () => tr('连接数'),
  latency: () => tr('延迟'),
  load: () => tr('负载'),
  uptime: () => tr('运行时间'),
};
// Keep explicitly chosen figures in place even when the router loses a reading.
export function statsOf(tile, caps) {
  return tile.opts?.items?.length ? tile.opts.items : defaultStats(caps);
}

export function StatsTile({ p, tile, caps }) {
  const items = statsOf(tile, caps);
  const dump = useSource('netdump');
  const dev = trafficDevice(dump.value, caps);
  const want = new Set(items);
  const list = [];
  if (want.has('cpu')) list.push(['stat']);
  if (['memory', 'load', 'uptime'].some((i) => want.has(i))) list.push(['info']);
  if (want.has('temp') && caps.sensors !== false) list.push(['sensors']);
  if ((want.has('rx') || want.has('tx')) && dev) list.push(['traffic', dev]);
  if (want.has('clients')) list.push(['clients']);
  if (want.has('conns') && caps.conntrack !== false) list.push(['conntrack']);
  const target = caps.targets?.[0];
  if (want.has('latency') && caps.latency && target) list.push(['latency', target]);
  const s = useSources(list);
  const traffic = dev ? s[`traffic:${dev}`] : undefined;
  const readings = {
    cpu: s.stat, memory: s.info, load: s.info, uptime: s.info, temp: s.sensors,
    rx: traffic, tx: traffic, clients: s.clients, conns: s.conntrack, latency: s[`latency:${target}`],
  };
  const figure = (id, e) => {
    if (!e || e.status === 'unavailable') return { value: null };
    switch (id) {
      case 'cpu': {
        const v = e.value?.all;
        return { value: finite(v) ? Math.round(v * 100) : null, unit: '%', spark: e.history, max: 1 };
      }
      case 'memory': {
        const v = e.history.at(-1)?.memory;
        return { value: finite(v) ? Math.round(v * 100) : null, unit: '%', spark: e.history.map((x) => x.memory), max: 1 };
      }
      case 'load': {
        const v = e.history.at(-1)?.load;
        return { value: finite(v) ? v.toFixed(2) : null, spark: e.history.map((x) => x.load) };
      }
      case 'uptime': {
        const v = e.value?.uptime;
        return { value: finite(v) ? uptimeFigure(v) : null };
      }
      case 'temp': {
        const v = e.history.at(-1);
        return { value: finite(v) ? Math.round(v) : null, unit: '°C', spark: e.history };
      }
      case 'rx':
      case 'tx': {
        const v = e.value?.[id];
        const r = finite(v) ? rate(v) : null;
        return { value: r?.value ?? null, unit: r?.unit, spark: e.history.map((x) => x[id]) };
      }
      case 'clients': {
        const v = e.value?.devices.length;
        return { value: finite(v) ? v : null };
      }
      case 'conns': {
        const v = e.value?.count;
        return { value: finite(v) ? v.toLocaleString() : null, spark: e.history };
      }
      case 'latency': {
        const values = e.value?.[0]?.latency;
        const v = values?.at(-1);
        return { value: finite(v) ? v.toFixed(v < 10 ? 1 : 0) : null, unit: 'ms', spark: values };
      }
      default:
        return { value: null };
    }
  };
  return (
    <Tile {...p}>
      <div className="ov-figures" style={{ '--n': items.length }}>
        {items.map((id) => {
          const entry = readings[id];
          const data = figure(id, entry);
          let note;
          if (entry?.error) note = data.value == null ? tr('读取失败') : tr('上次读数');
          else if ((id === 'rx' || id === 'tx') && dump.error) note = tr('接口状态未知');
          else if (data.value == null && entry?.status !== 'loading') note = tr('暂无数据');
          return <Figure key={id} label={STAT_LABEL[id]()} note={note} {...data} />;
        })}
      </div>
    </Tile>
  );
}

export function SystemTile({ p, caps }) {
  const s = useSources([['board'], ['info']]);
  const board = s.board.value;
  const info = s.info.value;
  const name = board ? boardName(board, caps.probe) : null;
  return (
    <Tile {...p} href="#/system">
      <p className="hero-num hero-num--sm">{name?.name || '—'}</p>
      <Rows
        rows={[
          [tr('主机名'), board?.hostname || '—'],
          [tr('固件版本'), board?.release?.description || '—'],
          [tr('内核版本'), board?.kernel || '—'],
          (name?.from === 'cpu' || name?.from === 'dmi') && [tr('平台'), board?.release?.target || caps.probe?.arch || '—'],
          [tr('运行时间'), finite(info?.uptime) ? duration(info.uptime) : '—'],
        ]}
      />
    </Tile>
  );
}

export function ChangesTile({ p }) {
  const changes = useSource('changes');
  return (
    <Tile {...p} href="#/changes" nohold>
      <Reading entry={changes}>
        {(entries) =>
          entries.length ? (
            <ul className="ov-feed">
              {entries.slice(0, 5).map((e) => (
                <li key={e.id} className="ov-feed__item">
                  <span className="ov-feed__title">{titleOf(e)}</span>
                  <span className="ov-feed__sub">
                    {[e.summary ? summary(e) : null, ago((Date.now() - Date.parse(e.time)) / 1000)].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tile__note">{tr('还没有配置更改')}</p>
          )
        }
      </Reading>
    </Tile>
  );
}

const clock = (ms) =>
  new Intl.DateTimeFormat(getLanguage(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

export function EventsTile({ p, tile }) {
  const events = useSource('events');
  const level = tile.opts?.level || 'warning';
  return (
    <Tile {...p} href="#/logs" nohold side={<span className="tile__note">{level === 'error' ? tr('只看错误') : tr('错误和警告')}</span>}>
      <Reading entry={events}>
        {(lines) => {
          const shown = lines.filter((l) => level === 'warning' || l.kind === 'error').slice(0, 6);
          return shown.length ? (
            <ul className="ov-feed">
              {shown.map((l, i) => (
                <li key={l.time + ':' + i} className="ov-feed__item ov-event" data-kind={l.kind}>
                  <span className="ov-event__head">
                    <Badge kind={l.kind === 'error' ? 'danger' : 'warn'}>{l.kind === 'error' ? tr('错误') : tr('警告')}</Badge>
                    <time className="ov-feed__sub">{clock(l.time)}</time>
                  </span>
                  <span className="ov-event__text mono">{l.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="tile__note">{level === 'error' ? tr('最近没有错误') : tr('最近没有错误或警告')}</p>
          );
        }}
      </Reading>
    </Tile>
  );
}

// Each quick action: what it is called, its icon, the question before it (none for 重启路由器,
// which asks its own) and what it does.
export const ACTIONS = {
  wan: { icon: IconGlobe, label: () => tr('重新连接外网') },
  modem: { icon: IconSignal, label: () => tr('重新连接蜂窝网络') },
  wifi: { icon: IconWifi, label: () => tr('重启无线') },
  dns: { icon: IconRefresh, label: () => tr('重启 DNS') },
  firewall: { icon: IconShield, label: () => tr('重启防火墙') },
  reboot: { icon: IconPower, label: () => tr('重启路由器') },
};
export function actionsOf(tile, caps) {
  const chosen = tile.opts?.items?.filter((id) => actionAvailable(caps, id));
  return chosen?.length ? chosen : defaultActions(caps);
}
// A reply lost because the connection itself went down for a moment (7, 10) is the action
// working, not failing.
const tolerant = async (fn) => {
  try {
    await fn();
  } catch (e) {
    if (![7, 10].includes(e?.code)) throw e;
  }
};
const cycle = (object) =>
  tolerant(async () => {
    await call(object, 'down', {});
    await call(object, 'up', {});
  });

export function ActionsTile({ p, tile, caps }) {
  const { confirm } = useFeedback();
  const action = useAction();
  const items = actionsOf(tile, caps);
  const run = async (id) => {
    if (id === 'reboot') return requestPower('reboot');
    const ask = {
      wan: { title: msg('重新连接外网？'), body: msg('外网会断开几秒钟，正在进行的下载和通话会中断。'), action: msg('重新连接') },
      modem: { title: msg('重新连接蜂窝网络？'), body: msg('蜂窝网络会断开，重新拨号通常要十几秒。'), action: msg('重新连接') },
      wifi: { title: msg('重启无线？'), body: msg('所有无线设备会断开约 10 秒。如果你正通过无线访问面板，页面会暂时失去连接。'), action: msg('重启无线') },
      dns: { title: msg('重启 DNS 服务？'), body: msg('局域网的域名解析和 DHCP 会中断几秒钟。'), action: msg('重启') },
      firewall: { title: msg('重启防火墙？'), body: msg('防火墙规则会重新加载，部分现有连接可能会断开。'), action: msg('重启') },
    }[id];
    if (!(await confirm({ ...ask, danger: true }))) return;
    const work = {
      wan: () => cycle('network.interface.' + caps.wanIface),
      modem: () => cycle('network.interface.' + caps.modemIfaces[0]),
      wifi: () => cycle('network.wireless'),
      dns: () => serviceAction('dnsmasq', 'restart', confirm),
      firewall: () => serviceAction('firewall', 'restart', confirm),
    }[id];
    const done = {
      wan: msg('外网已重新连接'),
      modem: msg('蜂窝网络已重新连接'),
      wifi: msg('无线已重启'),
      dns: msg('DNS 服务已重启'),
      firewall: msg('防火墙已重启'),
    }[id];
    await action.run(work, done);
  };
  return (
    <Tile {...p}>
      <div className="ov-actions">
        {items.map((id) => {
          const a = ACTIONS[id];
          return (
            <button key={id} type="button" className="ov-action" disabled={action.busy} onClick={() => run(id)} data-danger={id === 'reboot' ? '' : undefined}>
              <a.icon size={18} />
              <span>{a.label()}</span>
            </button>
          );
        })}
      </div>
    </Tile>
  );
}
