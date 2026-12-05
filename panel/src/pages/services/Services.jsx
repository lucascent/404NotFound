import { tr, msg } from '../../i18n/language.js';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Glass } from '../../components/Glass.jsx';
import { IconToBottom, IconToTop } from '../../components/icons.jsx';
import { initScripts, packageState, serviceCatalog } from '../../lib/serviceCatalog.js';
import {
  categoryOf, defaultOrder, moveTo, same, setServiceOrder, sortByOrder, useServiceOrder,
} from '../../lib/serviceOrder.js';
import { call } from '../../lib/ubus.js';
import { guardStatusNotes, readGuardStatus, serviceAction } from '../../lib/serviceGuard.js';
import { execOk } from '../../lib/fs.js';
import { packageCatalog } from '../../lib/packages.js';
import { Button, FormRow, Loading, ReadError, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { GuardIssues, useFeedback } from '../../ui/Feedback.jsx';
import { Rows, Status, Tile } from '../../ui/Tile.jsx';
import { DataTable, Refresh, Search, useAction, useResource } from '../PageTools.jsx';
const ProxyConsole = lazy(() => import('./ProxyConsole.jsx'));
const UpnpMappings = lazy(() => import('./TrafficPlugins.jsx').then(m=>({default:m.UpnpMappings})));
const TurboSettings = lazy(() => import('./TrafficPlugins.jsx').then(m=>({default:m.TurboSettings})));
const serviceHelper = '/usr/libexec/openwrt-panel-service';
const OperationForm = lazy(() => import('./OperationForm.jsx'));
const FrpSource = lazy(() => import('./FrpSource.jsx'));
const NativeSettings = lazy(() => import('./NativeSettings.jsx'));
import './services.css';
import { WebConsole } from './WebConsole.jsx';
const ServiceConfig = lazy(() => import('./ServiceConfig.jsx'));
const WireGuardPeers = lazy(() => import('./WireGuardPeers.jsx'));
const Samba = lazy(() => import('./Samba.jsx'));
const FileBrowser = lazy(() => import('../system/FileBrowser.jsx'));
const PowerOff = lazy(() => import('../system/PowerOff.jsx'));
const Onliner = lazy(() => import('../status/Onliner.jsx'));
const Wizard = lazy(() => import('../network/Wizard.jsx'));
const UtilityStatus = lazy(() => import('./UtilityStatus.jsx'));
const builtInPages = { filebrowser: FileBrowser, poweroff: PowerOff, onliner: Onliner, wizard: Wizard };

async function readInventory(name, includeSourceTools) {
  const [packages, scripts, binaries, frpMode, queues, guard] = await Promise.all([
    packageCatalog('installed'),
    initScripts[name] ? call('rc', 'list', { name: initScripts[name] }) : {},
    includeSourceTools ? execOk(serviceHelper, ['source-tools']) : '',
    ['frpc', 'frps'].includes(name) ? execOk('/usr/libexec/openwrt-panel-frp-config', [name, 'status']) : '',
    name === 'sqm-scripts' ? execOk(serviceHelper, ['sqm-active']) : '',
    readGuardStatus(initScripts[name] || (name === 'wireguard-tools' ? 'wireguard' : name)).then(status => ({ status }), error => ({ error })),
  ]);
  if (scripts.sqm) scripts.sqm = { ...scripts.sqm, running: Boolean(queues.trim()) };
  return {
    installed: new Map(packages.map((p) => [p.name, p])),
    scripts,
    guard,
    frpMode: frpMode.includes('JSON') ? 'native' : 'uci',
    binaries: new Set(binaries.trim().split(/\s+/).filter(Boolean)),
  };
}

// Arranging the plugins' order (调整顺序 in the page header): the list loses its search, links and
// column sorting, and each row gets a grip (drag, or Alt with ↑/↓; on touch screens 上移 and 下移
// in the row's menu) and buttons to send it to either end. Nothing is kept until 完成; Esc and
// 取消 put the old order back. The order is used by the sidebar too (lib/serviceOrder.js).
function useArrangeOrder(editing, onEditing) {
  const saved = useServiceOrder();
  const [draft, setDraft] = useState(null);
  useEffect(() => setDraft(editing ? saved : null), [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = (keep) => {
    if (keep && draft && !same(draft, saved)) setServiceOrder(draft);
    onEditing(false);
  };
  useEffect(() => {
    if (!editing) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.dialog-layer')) finish(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });
  return { order: (editing && draft) || saved, setDraft, finish };
}

function ArrangeBar({ order, onReset, onCancel, onDone }) {
  return createPortal(
    <Glass tier="float" set="pane" className="savebar arrange-bar" role="region" aria-label={tr('调整插件顺序')}>
      <div className="savebar__row">
        <span className="savebar__text">{tr('拖动插件调整顺序')}</span>
        <Button onClick={onReset} disabled={same(order, defaultOrder())}>
          {tr('恢复默认')}
        </Button>
        <Button onClick={onCancel}>{tr('取消')}</Button>
        <Button variant="primary" onClick={onDone}>
          {tr('完成')}
        </Button>
      </div>
    </Glass>,
    document.body,
  );
}

const otherGroups = { status: '状态', network: '网络', system: '系统' };

function ServiceOverview({ page, inventory, resource, editing, onEditing }) {
  const [query, setQuery] = useState('');
  const { order, setDraft, finish } = useArrangeOrder(editing, onEditing);
  useEffect(() => {
    if (editing) setQuery('');
  }, [editing]);
  const groupPlugins = sortByOrder(page.group.pages.flatMap(item => item.plugin ? [item.plugin] : []), order);
  const groupIds = new Set(groupPlugins.map(plugin => plugin.id));
  const plugins = query.trim() && !editing
    ? [...groupPlugins, ...serviceCatalog.filter(plugin => !groupIds.has(plugin.id))]
    : groupPlugins;
  const rows = plugins.map(plugin => {
    const states = inventory ? plugin.packages.map((name) => packageState(name, inventory)) : [];
    const count = states.filter((s) => s.present).length;
    return {
      id: plugin.id,
      href: plugin.href || '#/' + plugin.id,
      title: tr(plugin.title),
      // Found by the search outside 服务: the group it sits in instead.
      category: tr(groupIds.has(plugin.id) ? categoryOf(plugin.id) : otherGroups[plugin.group] || '服务'),
      packages: plugin.packages,
      purpose: tr(plugin.purpose),
      upstream: plugin.luciPackage,
      status:
        !inventory ? '…' : plugin.builtIn ? tr('面板内置') : count === 0
          ? tr('未安装')
          : count < states.length
            ? tr('部分已安装')
            : states.every((s) => s.installed)
              ? tr('已安装')
              : tr('已检测到程序'),
    };
  });
  const move = (id, index) => setDraft(moveTo(order, id, index));
  const fixed = editing ? { sortable: false } : {};
  return (
    <Tile icon={page.icon} title={tr('插件列表')} side={<Refresh resource={resource} />}>
      {editing ? (
        <p className="tile__note">{tr('这里的顺序也用于侧栏，只保存在本浏览器。')}</p>
      ) : (
        <Toolbar>
          <Search label={tr('搜索插件')} value={query} onChange={setQuery} />
        </Toolbar>
      )}
      {!inventory && resource.error ? <ReadError error={resource.error} retry={resource.refresh} /> : null}
      <DataTable
        key={editing ? 'arrange' : 'view'}
        rows={rows}
        query={editing ? '' : query}
        onMove={editing ? (row, index) => move(row.id, index) : undefined}
        actions={editing ? (row) => {
          const i = order.indexOf(row.id);
          return [
            { label: tr('移到最前'), icon: IconToTop, disabled: i === 0, onClick: () => move(row.id, 0) },
            { label: tr('移到最后'), icon: IconToBottom, disabled: i === order.length - 1, onClick: () => move(row.id, order.length - 1) },
          ];
        } : undefined}
        cols={[
          [
            'title',
            tr('插件'),
            {
              ...fixed,
              render: (r) => editing ? <span className="service-name">{r.title}</span> : (
                <a className="service-link service-link--go" href={r.href}>
                  <span>{r.title}</span>
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M6 3.5 10.5 8 6 12.5" />
                  </svg>
                </a>
              ),
            },
          ],
          ['category', tr('分类'), { ...fixed, hideSmall: true, render: (r) => <span className="service-kind">{r.category}</span> }],
          ['purpose', tr('用途'), fixed],
          ['status', tr('安装状态'), fixed],
        ]}
      />
      {editing && (
        <ArrangeBar order={order} onReset={() => setDraft(defaultOrder())} onCancel={() => finish(false)} onDone={() => finish(true)} />
      )}
    </Tile>
  );
}

function PluginDetails({ name, page, tab, inventory, resource }) {
  const status = inventory.guard.status;
  const pkg = packageState(name, inventory);
  if (status?.installed) pkg.present = true;
  const action = useAction();
  const { confirm } = useFeedback();
  const init = initScripts[name],
    unit = pkg.init;
  const missing = (page.plugin.dependencies || []).filter((dep) => !inventory.installed.has(dep));
  const hasInit = unit && !['task','interface'].includes(status?.kind);
  const running = status?.running ?? (unit?.running == null ? undefined : Boolean(Number(unit.running)));
  const activeLabels = { task: '活动任务', interface: '活动接口', queue: '活动队列', kernel: '生效的内核设置', service: '运行实例' };
  const returned = () => {
    window.dispatchEvent(new Event('panel-plugin-return'));
    resource.refresh();
  };
  const operate = (op, label) =>
    action.run(async () => {
      if (
        ['stop', 'restart'].includes(op) &&
        !(await confirm({
          title: msg('{0} {1}？', msg(label), init),
          body: msg('使用此服务的连接可能中断。'),
          action: msg(label),
        }))
      )
        return;
      try { await serviceAction(init, op, confirm); } finally { resource.refresh(); }
    });
  const href =
    '#/software/' + (pkg.installed ? 'installed' : 'available') + '?q=' + encodeURIComponent(pkg.name);
  return (
    <>
      <Tile icon={page.icon} title={tr('软件包与运行状态')} side={<Refresh resource={resource} />}>
        <p className="tile__note">{tr(page.plugin.purpose)}</p>
        <Rows
          rows={[
            [tr('软件包'), pkg.name],
            [
              tr('安装状态'),
              pkg.installed ? tr('已安装') : pkg.present ? tr('已检测到独立程序') : tr('未安装'),
            ],
            pkg.version && [tr('安装版本'), pkg.version],
            status && [tr('功能配置'), status.configured == null ? tr('未报告') :
              status.configured ? tr('已配置') : tr('尚未配置')],
            Array.isArray(status?.active) && [tr(activeLabels[status.kind] || '实际生效'), status.active.join(tr('、')) || tr('无活动项')],
            (status || unit && page.id !== 'turboacc') && [
              tr('运行状态'),
              status?.waitingForDevice ? tr('等待可用网口') : status?.starting ? tr('正在启动') : running == null ? tr('未报告') : <Status up={running} on={tr('运行中')} off={tr('已停止')} />,
            ],
          ]}
        />
        {inventory.guard.error && <ReadError error={inventory.guard.error} retry={resource.refresh} />}
        {guardStatusNotes(status).map(note => <p className="tile__note" key={note}>{tr(note)}</p>)}
        {status?.issues?.length > 0 && <GuardIssues issues={status.issues} />}
        {pkg.present && hasInit && (
          <FormRow label={tr('开机启动')}>
            <Toggle
              label={null}
              checked={status?.enabled ?? Boolean(Number(unit.enabled))}
              disabled={action.busy || resource.busy}
              onChange={(on) => operate(on ? 'enable' : 'disable', on ? '启用' : '停用')}
            />
          </FormRow>
        )}
        <Toolbar>
          {pkg.present && hasInit && page.id !== 'turboacc' && (
            <>
              {running !== true && !status?.starting && (
                <Button disabled={action.busy || resource.busy} onClick={() => operate('start', '启动')}>
                  {tr('启动')}
                </Button>
              )}
              {(running !== false || status?.starting) && (
                <>
                  <Button
                    disabled={action.busy || resource.busy}
                    onClick={() => operate('restart', '重启')}
                  >
                    {tr('重启')}
                  </Button>
                  <Button disabled={action.busy || resource.busy} onClick={() => operate('stop', '停止')}>
                    {tr('停止')}
                  </Button>
                </>
              )}
            </>
          )}
          <a className="sbtn" href={href}>
            {pkg.installed ? tr('查看软件包') : tr('在软件源中查找')}
          </a>
        </Toolbar>
      </Tile>
      {!pkg.present && (
        <p className="tile__note service-availability">
          {name === 'samba4-server' ? tr('安装 samba4-server 后，回到本页即可管理共享目录和账户。') : tr('下方可查看各项功能，安装插件后即可在此操作设备。')}
        </p>
      )}
      {['lucky', 'adguardhome', 'frps', 'frpc'].includes(name) && (
        <WebConsole
          name={name}
          page={page}
          port={{ lucky: 16601, adguardhome: 3000, frps: 7500, frpc: 7400 }[name]}
          running={running}
          onReturn={returned}
          available={pkg.present}
        />
      )}
      {name === 'ttyd' && !pkg.present && <WebConsole page={page} port={7681} fixed available={false} />}
      {missing.length > 0 && (
        <Tile icon={page.icon} title={tr('缺少运行依赖')}>
          <Toolbar>
            {missing.map((dep) => (
              <a className="sbtn" key={dep} href={'#/software/available?q=' + encodeURIComponent(dep)}>
                {dep}
              </a>
            ))}
          </Toolbar>
        </Tile>
      )}
      {name === 'internet-detector' && <Tile icon={page.icon} title={tr('可选检测模块')}><Toolbar>
        {[['email','邮件通知'],['telegram','Telegram 通知'],['modem-restart','调制解调器恢复']].map(([id,title])=>{
          const pkg='internet-detector-mod-'+id, present=inventory.installed.has(pkg);
          return <a key={id} className="sbtn" href={'#/software/'+(present?'installed':'available')+'?q='+pkg}>{tr(title)} · {present ? tr('已安装') : tr('查找模块')}</a>;
        })}
      </Toolbar></Tile>}
      <Suspense fallback={<Loading />}>
        {name === 'samba4-server' ? (pkg.present && <Samba icon={page.icon} />) : <>
        {pkg.present && ['hd-idle', 'cloudflared', 'https-dns-proxy', 'ksmbd-server'].includes(name) &&
          <UtilityStatus {...{ name, page, tab, running }} />}
        {['frpc', 'frps'].includes(name) && (
          <FrpSource
            {...{ name, page }}
            mode={inventory.frpMode}
            refresh={resource.refresh}
            available={pkg.present}
          />
        )}
        {page.id === 'upnp' && pkg.present && <UpnpMappings page={page}/>}
        {page.id === 'turboacc' && pkg.present && <TurboSettings page={page}/>}
        {['openclash','homeproxy','mosdns','turboacc'].includes(page.id) && <ProxyConsole page={page} available={pkg.present && !missing.length} onReturn={returned}/>}
        <OperationForm name={name} page={page} available={pkg.present && !missing.length} onStateChange={resource.refresh} />
        {name === 'wireguard-tools' && <WireGuardPeers page={page} available={pkg.present} status={status} refresh={resource.refresh} />}
        <NativeSettings name={name} page={page} available={pkg.present} />
        {init && inventory.frpMode !== 'native' && !page.plugin.nativeFiles && (name !== 'cloudflared' || !tab || tab === 'config') && (
          <ServiceConfig
            name={name}
            page={page}
            running={running}
            available={pkg.present}
            refresh={resource.refresh}
          />
        )}
        </>}
      </Suspense>
    </>
  );
}

export default function Services({ page, tab, editing = false, onEditing = () => {} }) {
  const BuiltIn = builtInPages[page.id];
  if (BuiltIn) return <Suspense fallback={<Loading />}><BuiltIn page={page} tab={tab} /></Suspense>;
  return <DeviceService page={page} tab={tab} editing={editing} onEditing={onEditing} />;
}

function DeviceService({ page, tab, editing, onEditing }) {
  const overview = page.id === 'services';
  const name = page.id === 'frp' ? tab || 'frpc' : page.plugin?.packages[0];
  const resource = useResource('services/' + (name || 'overview'), () =>
    readInventory(name, overview || page.plugin.nativeFiles),
  );
  // Arranging needs only the names; the list shows while the installed packages are still read.
  if ((resource.error || !resource.data) && !(overview && editing))
    return (
      <Tile icon={page.icon} title={overview ? tr('插件列表') : tr('软件包与运行状态')}>
        {resource.error ? <ReadError error={resource.error} retry={resource.refresh} /> : <Loading />}
      </Tile>
    );
  return (
    <div className="bento">
      {overview ? (
        <ServiceOverview page={page} inventory={resource.data} resource={resource} editing={editing} onEditing={onEditing} />
      ) : (
        <PluginDetails key={name} name={name} page={page} tab={tab} inventory={resource.data} resource={resource} />
      )}
    </div>
  );
}
