import { tr, msg, MessageError } from '../../i18n/language.js';
import { IconTrash } from '../../components/icons.jsx';
import { call } from '../../lib/ubus.js';
import { execOk } from '../../lib/fs.js';
import { readGuardStatus, serviceAction } from '../../lib/serviceGuard.js';
import { leaseData } from '../../lib/statusData.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { FormRow, Select, Toggle } from '../../ui/Fields.jsx';
import { Rows, Tile } from '../../ui/Tile.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { DataTable, Refresh, Resource, useAction, useResource } from '../PageTools.jsx';

async function mappings() {
  try {
    const [table, leases] = await Promise.all([
      call('miniupnpd', 'list'),
      leaseData(false).catch(() => ({ v4: [] })),
    ]);
    const names = new Map(leases.v4.map(lease => [lease.ip, lease.name]));
    return table.rules.map(row => ({ ...row, hostname: names.get(row.intaddr) }));
  } catch (error) {
    if (error.code !== 4 && error.code !== -32000) throw error;
    const service = (await call('service', 'list', { name: 'miniupnpd' })).miniupnpd;
    if (Object.values(service?.instances || {}).some(instance => instance.running))
      throw new MessageError('当前 miniupnpd 缺少映射管理接口，请安装本固件的 miniupnpd-nftables 包。');
    return [];
  }
}

export function UpnpMappings({ page }) {
  const resource = useResource('upnp-mappings', mappings, 5000);
  const { confirm } = useFeedback();
  const action = useAction();
  async function remove(row) {
    const { proto, extport, intaddr, intport, remote } = row;
    if (!await confirm({
      title: msg('删除活动映射？'), action: msg('删除'), danger: true,
      body: msg('{0} 外部端口 {1} 将停止转发至 {2}。', proto, extport, intaddr + ':' + intport),
    })) return;
    try {
      await call('miniupnpd', 'remove', { proto, extport, intaddr, intport, remote });
    } finally {
      resource.refresh();
    }
  }
  return <Tile icon={page.icon} title={tr('活动端口映射')} side={<Refresh resource={resource} />}>
    <Resource resource={resource}>{rules => <DataTable rows={rules}
      rowKey={r => [r.proto,r.extport,r.intaddr,r.intport,r.remote].join('/')}
      cols={[
        ['proto','协议'],['extport','外部端口'],['intaddr','客户端地址'],['hostname','主机名'],['intport','内部端口'],
        ['remote','远端地址'],['description','描述'],
        ['expires','剩余租期',{render:r=>r.expires ? tr('{0} 秒',r.expires) : tr('永久')}],
      ]}
      empty={tr('当前没有活动端口映射。')}
      actions={r=>[{icon:IconTrash,label:tr('删除'),danger:true,disabled:action.busy,onClick:()=>action.run(()=>remove(r))}]}
    />}</Resource>
  </Tile>;
}

const natModes = [['0','停用'],['1','FULLCONENAT'],['2','Broadcom Fullcone NAT1']];

async function acceleration() {
  const [features, runtime, sqm] = await Promise.all([
    call('luci.turboacc','getSystemFeatures'),
    execOk('/usr/libexec/luci-turboacc-status', []).then(JSON.parse),
    call('uci','get',{config:'sqm',type:'queue'}).catch(e => {
      if (e.code !== 4) throw e;
      return {};
    }),
  ]);
  return { features, runtime, shaping:Object.values(sqm.values || {}).some(q=>q.enabled === '1') };
}

export function TurboSettings({ page }) {
  const status = useResource('turboacc-status', acceleration, 5000);
  return <Tile icon={page.icon} title={tr('转发加速')} side={<Refresh resource={status} />}>
    <Resource resource={status}>{data=><AccelerationForm {...data} refresh={status.refresh} />}</Resource>
  </Tile>;
}

function AccelerationForm({ features, runtime, shaping, refresh }) {
  const ecm = runtime.ecm_available;
  const { confirm } = useFeedback();
  // This page has no start button. A saved setting is the request: the first
  // one starts the unit so its modules load and its state is reported, and
  // turning everything off stops it. Later edits reach it through procd.
  const applied = async () => {
    try {
      const state = await readGuardStatus('turboacc');
      const wanted = state?.wanted ?? state?.running;
      if (state?.installed && state.configured && !wanted) await serviceAction('turboacc','start',confirm);
      else if (state?.installed && state.configured === false && wanted) await serviceAction('turboacc','stop',confirm);
    } finally { refresh(); }
  };
  const form = useUciForm(ecm ? ['firewall','turboacc','ecm'] : ['firewall','turboacc'], {
    page:'service-turboacc', onApplied:applied,
  });
  const row = form.sections('firewall','defaults')[0];
  const engine = form.sections('turboacc','turboacc').find(r=>r['.name']==='config');
  const ecmConfig = ecm && form.sections('ecm').find(r=>r['.name']==='global');
  const offload = ecm && ecmConfig?.acceleration_engine !== 'disabled' ? 'ecm'
    : row?.flow_offloading === '3' ? 'hnat'
    : row?.flow_offloading === '1' ? (row.flow_offloading_hw === '1' ? 'hardware' : 'software') : 'off';
  const choices = [['off','停用']];
  if (features.hasFLOWOFFLOADING) choices.push(['software','软件流量卸载']);
  if (features.hasHWFLOWOFFLOADING) choices.push(['hardware','硬件流量卸载']);
  if (runtime.hnat_available) choices.push(['hnat','MediaTek HNAT']);
  if (ecm) choices.push(['ecm','Qualcomm NSS ECM']);
  if (!choices.some(([id])=>id===offload)) choices.push([offload,'当前配置（设备未报告支持）']);
  const set = (key,value)=>form.set('firewall',row['.name'],key,value);
  const setEngine = (key,value)=>engine ? form.set('turboacc','config',key,value) : form.add('turboacc','turboacc',{[key]:value},'config');
  function setOffload(value) {
    set('flow_offloading', value==='hnat' ? '3' : ['software','hardware'].includes(value) ? '1':'0');
    set('flow_offloading_hw', value==='hardware' ? '1' : '');
    set('mediatek_hnat','');
    if (value!=='off' && engine && engine.fastpath!=='disabled') setEngine('fastpath','disabled');
    if (ecm) {
      const target = value==='ecm' ? 'auto':'disabled';
      if (ecmConfig) form.set('ecm','global','acceleration_engine',target);
      else form.add('ecm','ecm',{acceleration_engine:target},'global');
    }
  }
  const engines = [['disabled','停用']];
  if (features.hasFASTCLASSIFIER) engines.push(['fast_classifier','Fast Classifier']);
  if (features.hasSHORTCUTFECM) engines.push(['shortcut_fe_cm','SFE Connection Manager']);
  const options = pairs=>pairs.map(([id,label])=>[id,tr(label)]);
  return <>
    <Rows rows={[
      [tr('实际 NAT 模式'), tr(({disabled:'停用',fullcone:'FULLCONENAT',nat1:'Broadcom Fullcone NAT1'})[runtime.nat_mode] || '未知')],
      [tr('当前 TCP 拥塞控制'), runtime.tcp_cca || '—'],
    ]}/>
    <Resource resource={{data:form.draft,error:form.error,refresh:form.reload}}>{()=>row ? <>
      <FormRow label={tr('TCP 拥塞控制')}><Select value={row.tcpcca || runtime.tcp_cca || 'cubic'} options={['cubic','bbr','reno']} onChange={v=>set('tcpcca',v)}/></FormRow>
      {(features.hasNFTFULLCONENAT || features.hasXTFULLCONENAT) && <>
        <FormRow label={tr('全锥形 NAT 模式')}><Select value={row.fullcone || '0'} options={options(natModes)} onChange={v=>set('fullcone',v)}/></FormRow>
        <FormRow label={tr('IPv6 全锥形 NAT')}><Toggle label={tr('IPv6 全锥形 NAT')} checked={row.fullcone6==='1'} onChange={v=>set('fullcone6',v?'1':'0')}/></FormRow>
      </>}
      <FormRow label={tr('流量卸载模式')}><Select value={offload} options={options(choices)} onChange={setOffload}/></FormRow>
      {shaping && offload!=='off' && <p className="tile__note">{tr('流量卸载可能绕过已启用的 SQM 队列。')}</p>}
      {offload==='hardware' && features.hasHWFLOWOFFLOADING && <FormRow label={tr('硬件加速协议')}><Select value={row.flow_offloading_hw_ipv6 || '1'} options={options([['1','IPv4 + IPv6'],['0','IPv4']])} onChange={v=>set('flow_offloading_hw_ipv6',v)}/></FormRow>}
      {offload==='off' && engines.length>1 && <>
        <FormRow label="Shortcut-FE"><Select value={engine?.fastpath || 'disabled'} options={options(engines)} onChange={v=>setEngine('fastpath',v)}/></FormRow>
        {engine?.fastpath==='fast_classifier' && [
          ['fastpath_fc_br','桥接加速'], ...(features.hasIPV6 ? [['fastpath_fc_ipv6','IPv6 加速']] : []),
        ].map(([key,label])=><FormRow key={key} label={tr(label)}><Toggle label={tr(label)} checked={engine[key]==='1'} onChange={v=>setEngine(key,v?'1':'0')}/></FormRow>)}
      </>}
      <SaveBar form={form}/>
    </> : <p className="tile__note">{tr('缺少防火墙 defaults 配置段。')}</p>}</Resource>
  </>;
}
