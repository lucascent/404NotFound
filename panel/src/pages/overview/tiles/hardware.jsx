// The overview's hardware tiles: processor, temperatures, disks and memory. Same props as the
// network tiles (network.jsx).
import { tr } from '../../../i18n/language.js';
import { IconRefresh } from '../../../components/icons.jsx';
import { Tile, Rows, Meter } from '../../../ui/Tile.jsx';
import { Badge } from '../../../ui/Fields.jsx';
import { bytes, percent } from '../../../lib/format.js';
import { refreshSource, useSources } from '../../../lib/overview/sources.js';
import { heat, thermalLines } from '../../../lib/overview/parse.js';
import { Cores, Reading, Spark } from '../parts.jsx';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const ghz = (mhz) => (mhz >= 1000 ? (mhz / 1000).toFixed(2).replace(/0$/, '') + ' GHz' : Math.round(mhz) + ' MHz');
const loadText = (load) => (load || []).slice(0, 3).map((n) => (n / 65536).toFixed(2)).join(' · ');

export function CpuTile({ p, caps }) {
  const list = [['stat'], ['board'], ['info']];
  if (caps.freq) list.push(['cpufreq']);
  const s = useSources(list);
  const stat = s.stat;
  const mhz = s.cpufreq?.value?.mhz;
  const known = Array.isArray(mhz) ? mhz.filter(finite) : [];
  const model = s.board.value?.system || caps.probe?.cpu?.model;
  const usage = stat.value?.cores?.length ? stat.value.cores : Array.from({ length: caps.cores || 1 }, () => null);
  return (
    <Tile {...p} href="#/realtime">
      <div className="ov-cpu" data-cores={usage.length <= 4 ? 'few' : usage.length <= 8 ? 'some' : 'many'}>
        <div className="ov-cpu__total">
          <p className="hero-num">
            {finite(stat.value?.all) ? Math.round(stat.value.all * 100) : '—'}
            <span className="hero-num__unit">%</span>
          </p>
          <Spark values={stat.history} max={1} className="ov-spark-wide" />
        </div>
        <div className="ov-cpu__rows">
          <Rows
            rows={[
              model && [tr('型号'), model],
              [tr('核心'), tr('{0} 个', usage.length)],
              known.length > 0 && [tr('频率'), ghz(known.reduce((a, b) => a + b, 0) / known.length)],
              [tr('平均负载'), s.info.value ? loadText(s.info.value.load) : '—'],
            ]}
          />
        </div>
        <Cores usage={usage} mhz={mhz} />
      </div>
    </Tile>
  );
}

const KIND = {
  package: () => tr('处理器'),
  core: () => tr('处理器核心'),
  cpu: () => tr('处理器'),
  soc: () => tr('芯片'),
  nvme: () => tr('NVMe 硬盘'),
  disk: () => tr('硬盘'),
  wifi: () => tr('无线网卡'),
  sfp: () => tr('光模块'),
  chipset: () => tr('芯片组'),
  board: () => tr('主板'),
};
const lineName = (l) => {
  const base = KIND[l.kind]?.() || l.label || l.chip || tr('传感器');
  const named = l.index ? `${base} ${l.index}` : base;
  return l.kind === 'core' && l.count > 1 ? tr('{0}（最高）', named) : named;
};
const celsius = (v) => `${v.toFixed(v < 100 ? 1 : 0).replace(/\.0$/, '')} °C`;

function Sensor({ line }) {
  const h = heat(line.value, line.crit);
  return <Meter label={lineName(line)} value={h.fill} detail={celsius(line.value)} tone={h.danger ? 'danger' : undefined} />;
}

export function ThermalTile({ p }) {
  const s = useSources([['sensors']]);
  const sensors = s.sensors;
  return (
    <Tile {...p} href="#/realtime" nohold>
      <Reading entry={sensors}>
        {({ temps, fans }) => {
          const lines = thermalLines(temps);
          if (!lines.length) return <p className="tile__note">{tr('传感器没有读数')}</p>;
          const hottest = lines.reduce((a, b) => (b.value > a.value ? b : a));
          const shown = lines.slice(0, 4);
          const rest = lines.slice(4);
          return (
            <>
              <p className="hero-num" data-tone={heat(hottest.value, hottest.crit).danger ? 'danger' : undefined}>
                {Math.round(hottest.value)}
                <span className="hero-num__unit">°C</span>
                <span className="ov-hero-note">{lineName(hottest)}</span>
              </p>
              <div className="meters ov-sensors">
                {shown.map((l) => (
                  <Sensor key={l.id} line={l} />
                ))}
              </div>
              {rest.length > 0 && (
                <details className="more ov-more">
                  <summary>{tr('其余 {0} 个传感器', rest.length)}</summary>
                  <div className="meters ov-sensors">
                    {rest.map((l) => (
                      <Sensor key={l.id} line={l} />
                    ))}
                  </div>
                </details>
              )}
              {fans.length > 0 && (
                <p className="tile__foot">
                  {fans.map((f) => tr('{0} {1} 转/分', f.label || tr('风扇'), f.rpm)).join(' · ')}
                </p>
              )}
            </>
          );
        }}
      </Reading>
    </Tile>
  );
}

const TRAN = { nvme: 'NVMe', sata: 'SATA', sas: 'SAS', usb: 'USB', mmc: 'eMMC', ata: 'ATA' };
const HEALTH = { ok: () => tr('健康'), warn: () => tr('需要留意'), fail: () => tr('有故障') };

export function StorageTile({ p }) {
  const s = useSources([['disks']]);
  return (
    <Tile {...p} href="#/diskman" nohold>
      <Reading entry={s.disks}>
        {(disks) =>
          disks.length ? (
            <ul className="ov-disks">
              {disks.map((d) => (
                <li key={d.name} className="ov-disk card">
                  <div className="ov-disk__head">
                    <b className="ov-disk__model">{d.model || d.name}</b>
                    {TRAN[d.tran] && <Badge>{TRAN[d.tran]}</Badge>}
                    {d.removable && <Badge>{tr('可移除')}</Badge>}
                  </div>
                  <p className="ov-disk__meta">
                    {[
                      d.name,
                      finite(d.size) && bytes(d.size, 0),
                      finite(d.temp) && `${d.temp} °C`,
                      HEALTH[d.health]?.(),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {(d.mounts || []).length ? (
                    <div className="meters">
                      {d.mounts.map((m) => (
                        <Meter
                          key={m.path}
                          label={m.path}
                          value={m.total ? m.used / m.total : 0}
                          detail={`${bytes(m.used, 0)} / ${bytes(m.total, 0)}`}
                          tone={m.total && m.used / m.total > 0.9 ? 'danger' : undefined}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="tile__note">{tr('未挂载')}</p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tile__note">{tr('没有识别到磁盘')}</p>
          )
        }
      </Reading>
    </Tile>
  );
}

export function ResourcesTile({ p }) {
  const s = useSources([['info'], ['stat'], ['df']]);
  const info = s.info.value;
  const busy = [s.info, s.stat, s.df].some((e) => e.status === 'loading');
  const mem = info?.memory || {};
  const used = mem.total ? mem.total - (mem.available ?? mem.free ?? 0) : null;
  const swap = info?.swap?.total > 0 ? info.swap : null;
  const disk = (path) => s.df.value?.[path];
  const cpu = s.stat.value?.all;
  return (
    <Tile
      {...p}
      href="#/realtime"
      side={
        <button
          type="button"
          className="icon-btn"
          onClick={() => ['info', 'stat', 'df'].forEach((n) => refreshSource(n))}
          aria-label={tr('刷新')}
          title={tr('刷新')}
          data-busy={busy ? '' : undefined}
        >
          <IconRefresh size={16} />
        </button>
      }
    >
      <div className="meters">
        <Meter label="CPU" value={finite(cpu) ? cpu : 0} detail={finite(cpu) ? percent(cpu) : '—'} />
        <Meter
          label={tr('内存')}
          value={used != null ? used / mem.total : 0}
          detail={used != null ? `${bytes(used, 0)} / ${bytes(mem.total, 0)}` : '—'}
        />
        {swap && (
          <Meter
            label={tr('交换分区')}
            value={(swap.total - swap.free) / swap.total}
            detail={`${bytes(swap.total - swap.free, 0)} / ${bytes(swap.total, 0)}`}
          />
        )}
        {[
          [tr('根分区'), disk('/')],
          ['/tmp', disk('/tmp')],
        ].map(
          ([label, d]) =>
            d && <Meter key={label} label={label} value={d.total ? d.used / d.total : 0} detail={bytes(d.used, 0) + ' / ' + bytes(d.total, 0)} />,
        )}
      </div>
      <p className="tile__foot">{tr('平均负载 {0}', info ? loadText(info.load) : '—')}</p>
    </Tile>
  );
}
