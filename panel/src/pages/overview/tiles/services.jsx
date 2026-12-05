// The overview's service tiles: chosen plugins with start and stop, and Docker.
import { serviceAction } from '../../../lib/serviceGuard.js';
import { tr, msg } from '../../../i18n/language.js';
import { IconPlay, IconPower } from '../../../components/icons.jsx';
import { Tile, Status } from '../../../ui/Tile.jsx';
import { IconButton } from '../../../ui/Fields.jsx';
import { useFeedback } from '../../../ui/Feedback.jsx';
import { useAction } from '../../PageTools.jsx';
import { refreshSource, useSource } from '../../../lib/overview/sources.js';
import { defaultServices, serviceEntries } from '../../../lib/overview/hardware.js';
import { Reading } from '../parts.jsx';

// The services a tile shows: its own choice, of those still installed, else the first few.
export function servicesOf(tile, caps) {
  const installed = caps.serviceList || [];
  const chosen = tile.opts?.items?.filter((s) => installed.includes(s));
  return chosen?.length ? chosen : defaultServices(caps);
}
export const serviceTitle = (script) => tr(serviceEntries.get(script)?.title || script);

export function ServicesTile({ p, tile, caps }) {
  const names = servicesOf(tile, caps);
  const param = names.join('|');
  const services = useSource('services', param || undefined);
  const { confirm } = useFeedback();
  const action = useAction();
  const toggle = async (s) => {
    const title = serviceTitle(s.name);
    if (
      s.running &&
      !(await confirm({
        title: msg('停止{0}？', title),
        body: msg('停止后，它提供的功能会暂停，直到再次启动。'),
        action: msg('停止'),
        danger: true,
      }))
    )
      return;
    await action.run(async () => {
      try { await serviceAction(s.name, s.running ? 'stop' : 'start', confirm); }
      finally { refreshSource('services', param); }
    });
  };
  return (
    <Tile {...p} href="#/services">
      {!names.length ? (
        <p className="tile__note">{tr('没有选择服务')}</p>
      ) : (
        <Reading entry={services}>
          {(list) => (
            <ul className="ov-services">
              {list.map((s) => {
                const entry = serviceEntries.get(s.name);
                return (
                  <li key={s.name} className="ov-service">
                    <a className="ov-service__name" href={entry && !entry.href ? '#/' + entry.id : '#/services'}>
                      {serviceTitle(s.name)}
                    </a>
                    {s.starting ? <span>{tr('正在启动')}</span> : <Status up={s.running} on={tr('运行中')} off={s.installed ? tr('已停止') : tr('未安装')} />}
                    {s.installed && !s.starting && !['task','interface','kernel'].includes(s.kind) && (
                      <IconButton
                        icon={s.running ? IconPower : IconPlay}
                        label={s.running ? tr('停止{0}', serviceTitle(s.name)) : tr('启动{0}', serviceTitle(s.name))}
                        danger={s.running}
                        disabled={action.busy}
                        onClick={() => toggle(s)}
                      />
                    )}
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

export function DockerTile({ p }) {
  const docker = useSource('docker');
  return (
    <Tile {...p} href="#/docker-containers" nohold>
      <Reading entry={docker}>
        {(d) => {
          if (!d.running) return <p className="tile__note">{d.detail || tr('Docker 没有运行')}</p>;
          const list = [...d.containers].sort((a, b) => (b.state === 'running') - (a.state === 'running'));
          const running = list.filter((c) => c.state === 'running').length;
          return (
            <>
              <div className="ov-docker">
                <p className="hero-num">
                  {running}
                  <span className="hero-num__unit">/{list.length}</span>
                </p>
                <p className="tile__note">
                  {tr('个容器在运行')}
                  {Number.isFinite(d.info?.images) && ' · ' + tr('{0} 个镜像', d.info.images)}
                </p>
              </div>
              <ul className="ov-services">
                {list.slice(0, 5).map((c) => (
                  <li key={c.id || c.name} className="ov-service">
                    <span className="ov-service__name">{c.name}</span>
                    <span className="ov-service__sub mono">{c.image}</span>
                    <Status up={c.state === 'running'} on={tr('运行中')} off={c.state === 'paused' ? tr('已暂停') : tr('已停止')} />
                  </li>
                ))}
              </ul>
              {list.length > 5 && (
                <a className="tile__more" href="#/docker-containers">
                  {tr('查看全部')}
                </a>
              )}
            </>
          );
        }}
      </Reading>
    </Tile>
  );
}
