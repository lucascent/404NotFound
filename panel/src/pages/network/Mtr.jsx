import { useEffect, useState } from 'react';
import { getLanguage, MessageError, tr } from '../../i18n/language.js';
import { exec } from '../../lib/fs.js';
import { mtrNumber, mtrTarget, parseMtrStatus } from '../../lib/mtr.js';
import { Badge, Button, Empty, FormRow, Input, Segmented, Select, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { DataTable, Refresh, Resource, saveBlob, useAction, useResource } from '../PageTools.jsx';

async function command(verb, args = []) {
  const reply = await exec('/usr/libexec/openwrt-panel-diagnose', ['mtr-' + verb, ...args]);
  if (reply.code === 0) return reply.stdout || '';
  if (verb === 'status' && reply.code === 2)
    throw new MessageError('设备上的诊断程序尚不支持 MTR，请更新面板软件包。');
  const detail = reply.stderr?.trim() || reply.stdout?.trim();
  if (detail === 'mtr-json unavailable') throw new MessageError('设备缺少 mtr-json 软件包。');
  if (detail === 'Invalid MTR parameters') throw new MessageError('请检查 MTR 的目标地址和探测参数。');
  if (detail) throw new Error(detail);
  throw new MessageError('操作失败，退出码 {0}', reply.code);
}

function Report({ result, icon }) {
  if (result.phase === 'failed' || result.phase === 'invalid') {
    return <Tile icon={icon} title={tr('逐跳结果')}>
      <p role="alert">{result.phase === 'invalid' ? tr('无法读取 MTR 返回的报告。') : tr('执行失败 · {0}', result.code)}</p>
      {result.raw && <pre className="logview">{result.raw}</pre>}
    </Tile>;
  }
  if (result.phase !== 'done') return null;
  const number = new Intl.NumberFormat(getLanguage(), { maximumFractionDigits: 3 });
  const time = value => value == null ? '—' : number.format(value) + ' ms';
  return <Tile className="mtr-report" icon={icon} title={tr('到 {0} 的逐跳结果', result.target)}>
    <DataTable rows={result.rows} cardLead="host" empty={tr('这次探测没有返回跳点。')} cols={[
      ['id', tr('跳数'), { num: true, hideSmall: true, under: true }],
      ['host', tr('跳点地址'), { mono: true, render: row => row.host === '???' ? tr('未回应') : row.host }],
      ['loss', tr('丢包率'), { num: true, render: row => row.loss == null ? '—' : number.format(row.loss) + '%' }],
      ['sent', tr('发送次数'), { num: true, hideSmall: true }],
      ['avg', tr('平均延迟'), { num: true, render: row => time(row.avg) }],
      ...[['last', tr('最近延迟')], ['best', tr('最低延迟')], ['worst', tr('最高延迟')], ['stdev', tr('延迟标准差')]]
        .map(([key, title]) => [key, title, { num: true, hideSmall: true, render: row => time(row[key]) }]),
    ]} />
    {result.rows.some(row => row.loss > 0) &&
      <p className="tile__note">{tr('中间节点可能限制探测回复。判断线路丢包时，请一起看终点的丢包率。')}</p>}
    <Toolbar><Button onClick={() => saveBlob(new Blob([result.raw + '\n'], { type: 'application/json' }), 'mtr-report.json')}>
      {tr('下载 JSON 报告')}
    </Button></Toolbar>
  </Tile>;
}

export default function Mtr({ page }) {
  const [address, setAddress] = useState('openwrt.org');
  const [family, setFamily] = useState('4');
  const [protocol, setProtocol] = useState('icmp');
  const [cycles, setCycles] = useState('5');
  const [maxHops, setMaxHops] = useState('30');
  const [port, setPort] = useState('');
  const [resolveNames, setResolveNames] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const job = useResource('mtr-diagnostic', async () => parseMtrStatus(await command('status')));
  const action = useAction();
  useEffect(() => {
    if (job.data?.phase !== 'running' || job.error) return;
    const timer = setTimeout(job.refresh, 1200);
    return () => clearTimeout(timer);
  }, [job.data, job.error, job.refresh]);

  const target = address.trim();
  const validTarget = mtrTarget(target, family);
  const validCycles = mtrNumber(cycles, 30);
  const validHops = mtrNumber(maxHops, 64);
  const validPort = protocol === 'icmp' || port === '' || mtrNumber(port, 65535);
  function start(event) {
    event.preventDefault();
    setAttempted(true);
    if (!validTarget || !validCycles || !validHops || !validPort) return;
    act('start', [family, protocol, String(Number(cycles)), String(Number(maxHops)),
      protocol === 'icmp' || !port ? '0' : String(Number(port)), resolveNames ? '1' : '0', target]);
  }
  function act(verb, args) {
    return action.run(async () => {
      try { await command(verb, args); } finally { job.refresh(); }
    });
  }

  return <div className="bento">
    <Tile icon={page.icon} title={tr('MTR 逐跳线路诊断')} side={<Refresh resource={job} />}>
      <Resource resource={job}>{result => result.phase === 'missing' ? (
        <Empty actions={<a className="sbtn" href="#/software/available?q=mtr-json">{tr('查看软件包')}</a>}>
          {tr('设备缺少 mtr-json 软件包。')}
        </Empty>
      ) : <form onSubmit={start}>
        <FormRow label={tr('目标地址')} error={attempted && !validTarget && tr('填写主机名或所选地址族的 IP 地址。')}>
          <Input value={address} onChange={setAddress} wide />
        </FormRow>
        <FormRow label={tr('地址族')}>
          <Segmented options={[['4', 'IPv4'], ['6', 'IPv6']]} value={family} onChange={setFamily} />
        </FormRow>
        <FormRow label={tr('探测协议')}>
          <Select options={[['icmp', 'ICMP'], ['tcp', 'TCP'], ['udp', 'UDP']]} value={protocol} onChange={setProtocol} />
        </FormRow>
        {protocol !== 'icmp' && <FormRow label={tr('目标端口')} error={attempted && !validPort && tr('请输入 {0} 到 {1} 之间的整数。', 1, 65535)}>
          <Input numeric value={port} onChange={setPort} placeholder={tr('自动')} />
        </FormRow>}
        <FormRow label={tr('每跳探测次数')} error={attempted && !validCycles && tr('请输入 {0} 到 {1} 之间的整数。', 1, 30)}>
          <Input numeric value={cycles} onChange={setCycles} />
        </FormRow>
        <FormRow label={tr('最大跳数')} error={attempted && !validHops && tr('请输入 {0} 到 {1} 之间的整数。', 1, 64)}>
          <Input numeric value={maxHops} onChange={setMaxHops} />
        </FormRow>
        <FormRow label={tr('解析跳点主机名')}>
          <Toggle checked={resolveNames} onChange={setResolveNames} label={tr('解析跳点主机名')} />
        </FormRow>
        <Toolbar>
          <Button type="submit" variant="primary" disabled={action.busy || job.busy || result.phase === 'running'}>{tr('开始探测')}</Button>
          {result.phase === 'running' && <Button disabled={action.busy} onClick={() => act('stop')}>{tr('停止探测')}</Button>}
          {result.phase === 'running' && <span role="status"><Badge>{tr('正在逐跳探测…')}</Badge></span>}
          {result.phase === 'stopped' && <span role="status"><Badge>{tr('已停止')}</Badge></span>}
        </Toolbar>
      </form>}</Resource>
    </Tile>
    {job.data && <Report result={job.data} icon={page.icon} />}
  </div>;
}
