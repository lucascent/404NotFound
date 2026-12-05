import { tr, msg } from '../../i18n/language.js';
import { useEffect, useState } from 'react';
import { IconBox, IconChevron, IconGauge, IconLog, IconPlay, IconPlus, IconPower, IconRefresh, IconTrash } from '../../components/icons.jsx';
import { dockerMutation, imageReference, pullStatus, readDockerPage } from '../../lib/docker.js';
import { useFeatures } from '../../lib/features.js';
import { navigate } from '../../lib/route.js';
import { serviceAction } from '../../lib/serviceGuard.js';
import { Button, ReadError, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Rows, Status, Tile } from '../../ui/Tile.jsx';
import { DataTable, Refresh, Resource, Search, useAction, useResource } from '../PageTools.jsx';
import { ContainerDialog, ContainerLogs, NameDialog } from './DockerForms.jsx';
import { DockerNoticeDialog, useDockerNotice } from './DockerNotice.jsx';

// The engine's own card: what it is and whether it runs, where it keeps its data, and the
// switches to start, stop and boot it. Missing packages and a stopped engine are shown here too.
function Engine({ state, resource }) {
  const { confirm } = useFeedback(), action = useAction(), features = useFeatures();
  const [doing, setDoing] = useState(null), [notice, setNotice] = useState(false);
  const busy = action.busy || resource.busy;
  const { client, daemon, running, service, data } = state;
  const missing = [!client && 'docker', !daemon && 'dockerd'].filter(Boolean);
  const operate = (op, label) => action.run(async () => {
    if (['stop', 'restart'].includes(op) && !(await confirm({
      title: msg('{0} Docker 引擎？', msg(label)), body: msg('运行中的容器及其提供的服务可能中断。'), action: msg(label),
    }))) return;
    setDoing(op);
    try {
      await serviceAction('dockerd', op, confirm);
    } finally {
      setDoing(null);
      resource.refresh();
    }
  });
  const button = (op, label, text, variant) => <Button variant={variant} busy={doing === op}
    disabled={busy} onClick={() => operate(op, label)}>{tr(text)}</Button>;
  const headline = missing.length ? tr('未安装') : state.starting ? tr('正在启动') : running === false ? tr('已停止')
    : running ? tr('运行中') : tr('未报告运行状态');
  const note = missing.length ? tr('需要安装 {0}。', missing.join(tr('、')))
    : state.starting ? tr('服务进程已启动，仍在等待 Docker 引擎应答，可刷新状态。')
    : running === false ? tr('启动后可查看引擎版本和容器。') : null;
  return <Tile icon={IconGauge} title={tr('本机引擎')} span={data ? 7 : 12} side={<Refresh resource={resource} />}>
    <div className="engine-hero">
      <div className="engine-hero__main">
        <p className="engine-hero__label">Docker Engine</p>
        <p className="hero-num" data-state={data ? undefined : ''}>{data ? data.version : headline}</p>
        {note && <p className="engine-hero__note">{note}</p>}
      </div>
      {data && <Status up={running ?? true} on={tr('运行中')} off={tr('已停止')} />}
    </div>
    <Rows rows={data ? [
      [tr('处理器架构'), data.arch],
      [tr('存储驱动'), data.driver],
      [tr('数据目录'), <span className="mono">{data.root}</span>],
    ] : [
      [<>Docker CLI <small className="mono">docker</small></>, <Status up={client} on={tr('已安装')} off={tr('未安装')} />],
      [<>Docker Engine <small className="mono">dockerd</small></>, <Status up={daemon} on={tr('已安装')} off={tr('未安装')} />],
    ]} />
    {service && <div className="engine-boot">
      <div>
        <p className="engine-boot__label">{tr('开机启动')}</p>
        <p className="engine-boot__hint" id="engine-boot-hint">{tr('路由器开机后自动运行 Docker 引擎')}</p>
      </div>
      <Toggle label="" aria-label={tr('开机启动')} aria-describedby="engine-boot-hint"
        checked={Boolean(Number(service.enabled))} disabled={busy}
        onChange={(on) => operate(on ? 'enable' : 'disable', on ? '启用' : '停用')} />
    </div>}
    {state.error && <ReadError error={state.error} retry={resource.refresh} />}
    <Toolbar>
      {service && !missing.length && !state.starting && running !== true && state.processRunning !== true && button('start', '启动', '启动引擎', 'primary')}
      {service && !missing.length && (running !== false || state.processRunning || state.starting) && <>
        {button('restart', '重启', '重启引擎')}
        {button('stop', '停止', '停止引擎')}
      </>}
      {missing.length > 0 && features.apk &&
        <a className="sbtn sbtn--primary" href="#/software/available?q=docker">{tr('查找 Docker 软件包')}</a>}
      <button type="button" className="engine-notice" onClick={() => setNotice(true)}>{tr('使用须知')}</button>
    </Toolbar>
    {notice && <DockerNoticeDialog review onClose={() => setNotice(false)} />}
  </Tile>;
}

// What the engine holds: containers by state, then the images, networks and volumes, each a way
// into its own page.
function Holdings({ data }) {
  const total = data.running + data.paused + data.stopped;
  const share = (n) => (total ? (n / total) * 100 : 0) + '%';
  const links = [
    ['docker-images', '本地镜像', data.images],
    ['docker-networks', '容器网络', data.networks],
    ['docker-volumes', '数据卷', data.volumes],
  ];
  return <Tile icon={IconBox} title={tr('容器')} span={5} href="#/docker-containers"
    side={<span className="tile__note">{tr('共 {0} 个', total)}</span>}>
    <div className="engine-stats">
      {[['running', '运行中', data.running], ['paused', '已暂停', data.paused], ['stopped', '已停止', data.stopped]]
        .map(([kind, label, n]) => <div key={kind} className="engine-stat" data-kind={kind} data-zero={n ? undefined : ''}>
          <span className="engine-stat__label">{kind === 'running' && <i aria-hidden="true" />}{tr(label)}</span>
          <b className="engine-stat__num">{n}</b>
        </div>)}
    </div>
    <div className="engine-split" role="img" aria-label={tr('运行中 {0}，已暂停 {1}，已停止 {2}', data.running, data.paused, data.stopped)}>
      <i data-kind="running" style={{ width: share(data.running) }} />
      <i data-kind="paused" style={{ width: share(data.paused) }} />
    </div>
    <nav className="engine-links" aria-label={tr('Docker 资源')}>
      {links.map(([id, label, n]) => <a key={id} href={'#/' + id}>
        <span>{tr(label)}</span>
        {n != null && <b>{n}</b>}
        <IconChevron size={16} />
      </a>)}
    </nav>
  </Tile>;
}

const shortId = (s) => s.replace(/^sha256:/, '').slice(0, 12);
const stateNames = {
  created: '已创建', running: '运行中', paused: '已暂停', restarting: '重启中',
  exited: '已停止', dead: '异常退出', removing: '删除中',
};
const titles = { containers: '容器列表', images: '本地镜像', networks: '网络列表', volumes: '数据卷列表' };
const cols = {
  containers: [
    ['name', '名称'], ['image', '镜像', { hideSmall: true, under: true }],
    ['state', '状态', { render: (r) => <>{tr(stateNames[r.state]) || r.state}{r.status && <small className="dtable__note">{r.status}</small>}</> }],
    ['ports', '端口', { mono: true, hideSmall: true }], ['networks', '网络', { hideSmall: true }],
  ],
  images: [
    ['reference', '镜像', { render: (r) => r.reference === r.id ? tr('未标记') : r.reference }],
    ['id', '镜像 ID', { mono: true, hideSmall: true, under: true, render: (r) => <>
      <details className="wide-value"><summary>{shortId(r.id)}</summary><span className="wrap">{r.id}</span></details>
      <span className="small-value">{r.id}</span></> }],
    ['size', '大小', { render: (r) => r.size.replace(/(\d)([KMGT]?B)$/, '$1 $2') }],
  ],
  networks: [['name', '名称'], ['driver', '驱动'], ['scope', '范围', { hideSmall: true }], ['id', '网络 ID', { mono: true, hideSmall: true, render: (r) => <details><summary>{shortId(r.id)}</summary><span className="wrap">{r.id}</span></details> }]],
  volumes: [['name', '名称'], ['driver', '驱动'], ['scope', '范围', { hideSmall: true }]],
};
const pullLabels = {
  running: '正在拉取', done: '已拉取', failed: '拉取失败，请检查镜像地址、仓库权限和网络',
  interrupted: '拉取中断，可重新拉取',
};
function PullImage({ refreshImages }) {
  const [open, setOpen] = useState(false);
  const job = useResource('docker/pull-status', pullStatus);
  const { state, image } = job.data || {};
  useEffect(() => {
    if (state !== 'running' || job.busy || job.error) return;
    const timer = setTimeout(job.refresh, 2000);
    return () => clearTimeout(timer);
  }, [state, job.busy, job.error, job.refresh]);
  useEffect(() => {
    if (state === 'done') refreshImages();
  }, [state, image, refreshImages]);
  return <>
    <Button onClick={() => setOpen(true)} disabled={state === 'running' || !job.data || Boolean(job.error)}>{tr('拉取镜像')}</Button>
    {pullLabels[state] && <span className="tile__note" role="status">{tr(pullLabels[state])} · {image}</span>}
    {job.error && <ReadError error={job.error} retry={job.refresh} />}
    {open && <NameDialog kind="pull" onClose={() => setOpen(false)} onSaved={() => { job.refresh(); refreshImages(); }} />}
  </>;
}

function Inventory({ kind, page, state, resource }) {
  const [query, setQuery] = useState(''), [dialog, setDialog] = useState(null);
  const { confirm } = useFeedback(), action = useAction();
  const busy = action.busy || resource.busy;
  const mutate = (op, target, title, body, label) => action.run(async () => {
    if (body && !(await confirm({ title, body, action: label, danger: op.startsWith('remove-') }))) return;
    try {
      await dockerMutation(op, [target], confirm);
    } finally {
      resource.refresh();
    }
  });
  const actions = (r) => {
    if (kind === 'containers') {
      const stopped = ['created', 'exited', 'dead'].includes(r.state);
      return [
        ['created', 'exited'].includes(r.state) && { primary: true, label: tr('启动容器'), icon: IconPlay, onClick: () => mutate('start', r.id) },
        ['running', 'restarting'].includes(r.state) && { primary: true, label: tr('停止容器'), icon: IconPower, onClick: () =>
          mutate('stop', r.id, msg('停止 {0}？', r.name), msg('容器提供的服务将中断。'), msg('停止')) },
        { label: tr('查看日志'), icon: IconLog, onClick: () => setDialog({ logs: r }) },
        r.state === 'running' && { label: tr('重启容器'), icon: IconRefresh, onClick: () =>
          mutate('restart', r.id, msg('重启 {0}？', r.name), msg('重启期间容器提供的服务会短暂中断。'), msg('重启')) },
        stopped && { label: tr('删除容器'), icon: IconTrash, danger: true, onClick: () =>
          mutate('remove-container', r.id, msg('删除 {0}？', r.name), msg('容器的可写层和日志将被删除。已挂载的数据卷会保留。'), msg('删除')) },
      ].filter(Boolean);
    }
    if (kind === 'images') return [
      { label: tr('创建容器'), icon: IconPlus, onClick: () => setDialog({ image: r }) },
      { label: tr('删除镜像'), icon: IconTrash, danger: true, onClick: () =>
        mutate('remove-image', r.reference, msg('删除本地镜像？'), msg('将移除 {0}。Docker 会检查容器引用。', r.reference), msg('删除')) },
    ];
    if (kind === 'networks' && (r.scope !== 'local' || ['bridge', 'host', 'none'].includes(r.name))) return [];
    const volume = kind === 'volumes';
    return [{ label: volume ? tr('删除数据卷') : tr('删除网络'), icon: IconTrash, danger: true, onClick: () =>
      mutate(volume ? 'remove-volume' : 'remove-network', volume ? r.name : r.id, msg('删除 {0}？', r.name),
        volume ? msg('该数据卷中的文件会被永久删除。') : msg('删除后，容器将无法再加入这个网络。'), msg('删除')) }];
  };
  const rows = kind === 'images' ? (state.data || []).map((r) => ({ ...r, reference: imageReference(r) })) : state.data;
  const rowKey = (r) => kind === 'images' ? [r.id, r.reference, r.digest].join('/') : r.id || r.name;
  return <Tile icon={page.icon} title={tr(titles[kind])} side={<Refresh resource={resource} />}>
    {state.error ? <ReadError error={state.error} retry={resource.refresh} /> : <>
      <Toolbar>
        <Search value={query} onChange={setQuery} label={tr('搜索{0}', page.title)} />
        {kind === 'images' && <PullImage refreshImages={resource.refresh} />}
        {kind === 'containers' && <a className="sbtn" href="#/docker-images">{tr('从镜像创建容器')}</a>}
        {kind === 'networks' && <Button onClick={() => setDialog({ kind: 'create-network' })}>{tr('创建桥接网络')}</Button>}
        {kind === 'volumes' && <Button onClick={() => setDialog({ kind: 'create-volume' })}>{tr('创建数据卷')}</Button>}
      </Toolbar>
      <DataTable rows={rows} cols={cols[kind]} query={query} rowKey={rowKey}
        actions={(row) => actions(row).map((a) => ({ ...a, disabled: busy }))} />
    </>}
    {dialog?.kind && <NameDialog kind={dialog.kind} onSaved={resource.refresh} onClose={() => setDialog(null)} />}
    {dialog?.image && <ContainerDialog image={dialog.image.id} reference={dialog.image.reference}
      onClose={() => setDialog(null)} onCreated={() => { setDialog(null); navigate('docker-containers'); }} />}
    {dialog?.logs && <ContainerLogs container={dialog.logs} onClose={() => setDialog(null)} />}
  </Tile>;
}

export default function Docker({ page }) {
  const kind = page.id === 'docker' ? 'info' : page.id.slice('docker-'.length);
  const resource = useResource(page.id, () => readDockerPage(kind));
  const [notice, dismiss] = useDockerNotice();
  // Kept at one place in the tree, so the notice stays put while the page below loads.
  return <>
    {notice && <DockerNoticeDialog onClose={dismiss} />}
    {!resource.data || resource.error ? <Tile icon={page.icon} title={tr(titles[kind]) || tr('本机引擎')}>
      <Resource resource={resource}>{() => null}</Resource>
    </Tile> : <DockerBody kind={kind} page={page} state={resource.data} resource={resource} />}
  </>;
}

function DockerBody({ kind, page, state, resource }) {
  return <div className="bento">
    {kind === 'info' || !state.client || !state.daemon || state.starting || state.running === false
      ? <>
        <Engine state={state} resource={resource} />
        {kind === 'info' && state.data && <Holdings data={state.data} />}
      </>
      : <Inventory kind={kind} page={page} state={state} resource={resource} />}
  </div>;
}
