import { Fragment, useState } from 'react';
import { getLanguage, MessageError, msg, tr } from '../../i18n/language.js';
import { call } from '../../lib/ubus.js';
import { statisticsTarget } from '../../lib/validate.js';
import { Chart } from '../../ui/Chart.jsx';
import { Badge, Button, DynamicList, Empty, FormRow, More, Select, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { Refresh, Resource, useAction, useResource } from '../PageTools.jsx';

const periods = [['2h', '最近 2 小时'], ['1d', '最近 24 小时'], ['7d', '最近 7 天'], ['30d', '最近 30 天']];
const errors = {
  missing: '设备缺少历史统计软件包。',
  changed: '设置已被其他会话修改。请刷新后再保存。',
  busy: '采集设置正在更新，请稍后重试。',
  external: '此设备正在使用已有的 collectd 配置。',
  invalid: '统计参数无效。',
  read: '读取历史数据库失败。',
  write: '无法保存采集设置。',
  reload: '设置已保存，但采集服务未能重新加载。请检查系统日志。',
};
async function history(method, params) {
  const result = await call('panel.statistics', method, params);
  if (result.error) throw new MessageError(errors[result.error] || errors.read);
  return result;
}

function Settings({ info, refresh }) {
  const action = useAction();
  const [enabled, enable] = useState(info.enabled);
  const [storage, setStorage] = useState(info.storage);
  const [targets, setTargets] = useState(info.targets);
  const probes = targets.map(value => value.trim()).filter(Boolean);
  const invalid = probes.length > 8 || probes.some(value => !statisticsTarget(value));
  const changed = enabled !== info.enabled || storage !== info.storage ||
    JSON.stringify(probes) !== JSON.stringify(info.targets);
  return <More title={tr('采集设置')}>
    <FormRow label={tr('后台记录历史')} hint={tr('关闭网页后，路由器仍会按时采集。')}>
      <Toggle checked={enabled} onChange={enable} label={tr('后台记录历史')} />
    </FormRow>
    <FormRow label={tr('保存位置')} hint={tr('切换后显示所选位置的记录，已有数据保留在原处。')}>
      <Select value={storage} onChange={setStorage} options={[
        ['disk', tr('路由器磁盘（重启后保留）')], ['ram', tr('内存（重启后清空）')],
        ...(info.storage === 'keep' ? [['keep', info.directory]] : []),
      ]} />
    </FormRow>
    <FormRow label={tr('线路探测目标')} hint={tr('输入网关、IP 或域名。每个目标单独记录延迟和丢包；留空可关闭探测。')}
      error={invalid ? tr('最多输入 8 个有效的 IP 地址或域名。') : undefined}>
      <DynamicList label={tr('线路探测目标')} values={targets} onChange={setTargets} />
    </FormRow>
    <Toolbar><Button variant="primary" busy={action.busy} disabled={!changed || invalid} onClick={() => action.run(async () => {
      try {
        await history('configure', { revision: info.revision, enabled, storage, targets: probes });
      } finally { refresh(); }
    }, msg('采集设置已保存'))}>{tr('保存并应用')}</Button></Toolbar>
  </More>;
}

const metrics = {
  bandwidth: ['接口带宽', 'rate', [['rx', '接收'], ['tx', '发送']]],
  cpu: ['CPU 使用率', '%', [['value', 'CPU 使用率']]],
  memory: ['已用内存', 'bytes', [['value', '已用内存']]],
  load: ['平均负载', '', [['shortterm', '1 分钟'], ['midterm', '5 分钟'], ['longterm', '15 分钟']]],
  latency: ['往返延迟', 'ms', [['value', '往返延迟']]],
  loss: ['丢包率', '%', [['value', '丢包率']]],
};
function HistoryChart({ icon, metric, period, source = '' }) {
  const [title, unit, fields] = metrics[metric];
  const res = useResource([metric, period, source].join('/'), () => history('series', { metric, period, source }), 60000);
  const date = new Intl.DateTimeFormat(getLanguage(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return <Tile icon={icon} title={tr(title)} side={<Refresh resource={res} />}>
    <Resource resource={res}>{({ columns, rows }) => {
      const lines = fields.map(([key, label]) => {
        const index = columns.indexOf(key);
        return { label: tr(label), values: rows.map(row => index < 0 ? null : row[index + 1]) };
      });
      return lines.some(line => line.values.some(Number.isFinite)) ? (
        <Chart series={lines} unit={unit} at={rows.map(row => row[0])} xFormat={t => date.format(t * 1000)} />
      ) : <Empty>{tr('所选时段尚无记录。')}</Empty>;
    }}</Resource>
  </Tile>;
}

function HistoryView({ page, info, resource }) {
  const [period, setPeriod] = useState('1d');
  const [preferredDevice, chooseDevice] = useState('');
  const [preferredHost, chooseHost] = useState('');
  if (!info.installed) return <Tile icon={page.icon} title={tr('历史统计')}><Empty>{tr(errors.missing)}</Empty></Tile>;
  const device = info.interfaces.includes(preferredDevice) ? preferredDevice :
    info.interfaces.includes(info.wan) ? info.wan : info.interfaces[0];
  const probe = info.probes.includes(preferredHost) ? preferredHost : info.probes[0];
  return <>
    <Tile icon={page.icon} title={tr('历史统计')} side={<Refresh resource={resource} />}>
      <Toolbar><Badge kind={info.enabled && info.running ? 'good' : undefined}>
        {info.enabled && info.running ? tr('正在记录') : tr('采集已停止')}
      </Badge>{!info.canConfigure && <Badge>{tr('只读')}</Badge>}</Toolbar>
      <FormRow label={tr('时间范围')}><Select options={periods.map(([key, label]) => [key, tr(label)])}
        value={period} onChange={setPeriod} /></FormRow>
      {device && <FormRow label={tr('网络接口')}><Select options={info.interfaces.map(name => [
        name, name === info.wan ? name + ' (WAN)' : name,
      ])} value={device} onChange={chooseDevice} /></FormRow>}
      {probe && <FormRow label={tr('探测目标')}><Select options={info.probes} value={probe} onChange={chooseHost} /></FormRow>}
      {info.writable && info.canConfigure && <Settings key={info.revision} info={info} refresh={resource.refresh} />}
      {!info.writable && <p className="tile__note">{tr(errors.external)}</p>}
    </Tile>
    <Fragment key={info.revision}>
    {device && <HistoryChart icon={page.icon} metric="bandwidth" period={period} source={device} />}
    <HistoryChart icon={page.icon} metric="cpu" period={period} />
    <HistoryChart icon={page.icon} metric="load" period={period} />
    <HistoryChart icon={page.icon} metric="memory" period={period} />
    {probe ? <>
      <HistoryChart icon={page.icon} metric="latency" period={period} source={probe} />
      <HistoryChart icon={page.icon} metric="loss" period={period} source={probe} />
    </> : <Tile icon={page.icon} title={tr('线路质量')}><Empty>{tr('在采集设置中添加探测目标，即可记录延迟和丢包。')}</Empty></Tile>}
    </Fragment>
  </>;
}
export default function History({ page }) {
  const info = useResource('statistics/status', async () => {
    const [status, permission] = await Promise.all([
      history('status'),
      call('session', 'access', { scope: 'ubus', object: 'panel.statistics', function: 'configure' }).catch(() => ({})),
    ]);
    return { ...status, canConfigure: permission.access === true };
  }, 30000);
  return <Resource resource={info}>{data => <HistoryView page={page} info={data} resource={info} />}</Resource>;
}
