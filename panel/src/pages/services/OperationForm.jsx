import { tr, msg, MessageError } from '../../i18n/language.js';
import { useEffect, useId, useRef, useState } from 'react';
import { read, write } from '../../lib/storage.js';
import { currentSession, describeError, call } from '../../lib/ubus.js';
import { exec, upload, download } from '../../lib/fs.js';
import { guardedAction } from '../../lib/serviceGuard.js';
import { serviceOperations } from '../../lib/serviceOperations.js';
import { Button, DynamicList, FormRow, Input, Password, Select, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { saveBlob, useAction, useResource } from '../PageTools.jsx';
import { FlentViewer, EveViewer } from './Results.jsx';
import { UploadField } from '../system/Files.jsx';

export const assetsPath = '/usr/libexec/openwrt-panel-assets',
  opsPath = '/usr/libexec/openwrt-panel-ops';
export const identifier = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export async function invoke(path, params) {
  const result = await exec(path, params);
  if (result.code !== 0) {
    const detail = result.stderr?.trim() || result.stdout?.trim();
    if (!detail) throw new MessageError('操作失败，退出码 {0}', result.code);
    const missing = path === opsPath && /^设备未安装 ([\w./+-]+)$/.exec(detail);
    if (missing) throw new MessageError('设备未安装 {0}', missing[1]);
    throw new Error(detail);
  }
  return result.stdout || '';
}
export const encodeValues = (values) =>
  btoa(Array.from(new TextEncoder().encode(JSON.stringify(values)), (n) => String.fromCharCode(n)).join(''));
export async function uploadInput(pkg, file, name) {
  await invoke(assetsPath, ['prepare', pkg]);
  const path = '/tmp/openwrt-panel-input/' + pkg + '/' + name;
  const result = await upload(path, file);
  if (result.size !== file.size) throw new MessageError('设备收到的文件大小不一致。');
  return name;
}
function FileInput({ pkg, title, value, onChange, available }) {
  const action = useAction();
  const files = useResource(pkg + '-inputs', async () =>
    available ? (await invoke(assetsPath, ['inputs', pkg])).trim().split('\n').filter(Boolean) : [],
  );
  return (
    <>
      <Select
        aria-label={title}
        value={value || ''}
        options={['', ...(files.data || []), ...(value && !files.data?.includes(value) ? [value] : [])]}
        onChange={onChange}
      />
      <UploadField
        label={tr('上传{0}', title)}
        disabled={action.busy || !available}
        onFile={(file) =>
          action.run(async () => {
            const safe = file.name.replace(/[^A-Za-z0-9_.-]+/g, '-').slice(-60);
            const name = identifier() + '-' + safe;
            await uploadInput(pkg, file, name);
            onChange(name);
            files.refresh();
          })
        }
      />
    </>
  );
}
const fieldDefault = (f) =>
  f.initial == null ? (f.repeat ? [] : f.type === 'switch' ? false : '') : String(f.initial);
function DeviceInput({value, change, capture}) {
  const list = useId();
  const resource = useResource('operation-interfaces', () => call('network.device','status'));
  const devices = Object.keys(resource.data || {});
  if (capture && !devices.includes('any')) devices.unshift('any');
  return <><Input list={list} value={value} onChange={change}/><datalist id={list}>
    {devices.map(name => <option key={name} value={name}/>)}
  </datalist></>;
}
function Control({ f, value, change, op, available }) {
  if (f.type === 'device') return <DeviceInput value={value} change={change} capture={op.package === 'tcpdump'}/>;
  if (f.type === 'file')
    return (
      <FileInput pkg={op.package} title={tr(f.title)} value={value} onChange={change} available={available} />
    );
  if (f.repeat && f.type === 'choice')
    return (
      <div className="choice-grid">
        {f.choices.map((choice) => (
          <label key={choice}>
            <input
              type="checkbox"
              checked={value.includes(choice)}
              onChange={(e) =>
                change(e.target.checked ? [...value, choice] : value.filter((k) => k !== choice))
              }
            />
            {choice}
          </label>
        ))}
      </div>
    );
  if (f.repeat) return <DynamicList label={tr(f.title)} values={value} onChange={change} />;
  if (f.type === 'switch') return <Toggle label={tr(f.title)} checked={value} onChange={change} />;
  if (f.type === 'choice')
    return (
      <Select
        value={value}
        options={[
          ['', tr(f.empty) || tr('使用默认值')],
          ...f.choices.map((c, i) => [
            c,
            tr(f.labels?.[i]) || (c === 'true' ? tr('开启') : c === 'false' ? tr('关') : c),
          ]),
        ]}
        onChange={change}
      />
    );
  if (f.type === 'password') return <Password value={value} onChange={change} />;
  return (
    <>
      <Input
        numeric={f.type === 'number'}
        value={value === '@clear' ? '' : value}
        disabled={value === '@clear'}
        onChange={change}
      />
      {f.clear && (
        <label>
          <input
            type="checkbox"
            checked={value === '@clear'}
            onChange={(e) => change(e.target.checked ? '@clear' : '')}
          />{' '}
          {tr('清除此设置')}
        </label>
      )}
    </>
  );
}
function issue(f, v) {
  if (f.required && !(Array.isArray(v) ? v.filter(Boolean).length : v)) return tr('请填写此项。');
  if (v && f.type === 'ztNetwork' && !/^[a-f0-9]{16}$/i.test(v)) return tr('请填写 16 位十六进制网络 ID。');
  if (v && f.type === 'ztPeer' && !/^[a-f0-9]{10}$/i.test(v)) return tr('请填写 10 位十六进制节点 ID。');
  if (v && f.type === 'number' && (!/^\d+$/.test(v) || Number(v) < f.min || Number(v) > f.max))
    return tr('请输入 {0} 到 {1} 之间的整数。', f.min, f.max);
  return '';
}
function displayLog(op, log, code) {
  if (op.program === '/usr/libexec/openwrt-panel-service-data') {
    const line = log.trim();
    if (line === '尚无此记录的日志。' || line === '当前日志目录尚无告警。') return tr(line);
  }
  if (op.artifact === 'flent' && code !== '0') {
    return log.replace(/^([\w.-]+) 未生成结果文件。$/gm, (_, test) => tr('{0} 未生成结果文件。', test));
  }
  return log;
}

function StatusOutput({ op, available, version, invalidate, onStateChange }) {
  const key = op.id;
  const state = useResource(key + '-' + version, async () => {
    if (!available) return { phase: 'idle' };
    const data = await invoke(opsPath, [op.write ? 'result' : 'status', key]);
    const n = data.indexOf('\n'),
      first = (n < 0 ? data : data.slice(0, n)).trim(),
      [phase, code] = first.split(' ');
    return { phase, code, log: n < 0 ? '' : data.slice(n + 1) };
  });
  const phase = state.data?.phase;
  const [picked, pick] = useState('');
  const previousPhase = useRef();
  useEffect(() => {
    if (!phase) return;
    if (previousPhase.current === 'running' && phase !== 'running') onStateChange?.();
    previousPhase.current = phase;
  }, [phase,onStateChange]);
  useEffect(() => {
    if (phase !== 'running') return;
    const t = setTimeout(state.refresh, 1200);
    return () => clearTimeout(t);
  }, [phase, state.data, state.refresh]);
  const action = useAction(),
    { confirm } = useFeedback();
  const result = useResource(key + '-files-' + phase + '-' + version, async () =>
    available && op.artifact && phase === 'done'
      ? (await invoke(assetsPath, ['outputs', key])).trim().split('\n').filter(Boolean)
      : [],
  );
  const authUrl = op.authLink && state.data?.log?.match(/https:\/\/[^\s"<>]+/i)?.[0];
  if (state.error) return <p role="alert">{describeError(state.error)}</p>;
  if (!phase || phase === 'idle') return null;
  return (
    <div className="plugin-result" aria-live="polite">
      <strong>
        {phase === 'running'
          ? tr('运行中')
          : state.data.code === '0'
            ? tr('已完成')
            : state.data.code === '143'
              ? tr('已停止')
              : tr('执行失败 · {0}', state.data.code)}
      </strong>
      {state.data.log && <pre className="logview">{displayLog(op, state.data.log, state.data.code)}</pre>}
      {authUrl && (
        <a className="sbtn" target="_blank" rel="noreferrer" href={authUrl}>
          {tr('在身份提供商完成登录')}
        </a>
      )}
      {op.artifact === 'flent' && result.data?.length > 0 && (
        <>
          {result.data.length > 1 && (
            <FormRow label={tr('测试结果')}>
              <Select
                value={result.data.includes(picked) ? picked : result.data[0]}
                onChange={pick}
                options={result.data}
              />
            </FormRow>
          )}
          <FlentViewer
            key={picked}
            path={
              '/tmp/openwrt-panel-jobs/' +
              key +
              '/output/' +
              (result.data.includes(picked) ? picked : result.data[0])
            }
          />
        </>
      )}
      {(op.artifact === 'eve.json' || op.id === 'suricata-events') && (
        <EveViewer load={() => (op.artifact ? invoke(assetsPath, ['eve', key]) : state.data.log)} />
      )}
      <Toolbar>
        {phase === 'done' && (
          <Button
            onClick={() =>
              action.run(async () => {
                const path = '/tmp/openwrt-panel-jobs/' + (op.write ? '' : 'ro-') + key + '/log';
                saveBlob(await download(path, key + '.log'), key + '.log');
              })
            }
          >
            {tr('下载完整输出')}
          </Button>
        )}
        {phase === 'running' && (
          <Button
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                if (await confirm({ title: msg('停止此操作？'), body: msg(op.title), action: msg('停止') })) {
                  await invoke(opsPath, ['stop', key]);
                  invalidate();
                }
              })
            }
          >
            {tr('停止操作')}
          </Button>
        )}
        {result.data?.map((file) => (
          <Button
            key={file}
            onClick={() =>
              action.run(async () =>
                saveBlob(await download('/tmp/openwrt-panel-jobs/' + key + '/output/' + file, file), file),
              )
            }
          >
            {tr('下载 {0}', file)}
          </Button>
        ))}
      </Toolbar>
    </div>
  );
}
function Task({ op, available, onStateChange }) {
  const [values, set] = useState(() => Object.fromEntries(op.fields.map((f) => [f.key, fieldDefault(f)]))),
    [attempt, validate] = useState(false),
    [version, updated] = useState(0);
  const action = useAction(),
    { confirm } = useFeedback(),
    id = useId();
  const problems = Object.fromEntries(
    op.fields.map((f) => [f.key, issue(f, values[f.key])]).filter(([, v]) => v),
  );
  const [expanded, expand] = useState(false);
  const run = () =>
    action.run(async () => {
      validate(true);
      if (Object.keys(problems).length) {
        expand(true);
        return;
      }
      if (
        op.confirm &&
        !(await confirm({ title: msg('{0}？', msg(op.title)), body: msg(op.confirm), action: msg('继续') }))
      )
        return;
      const clean = Object.fromEntries(
        Object.entries(values)
          .map(([k, v]) => [k, Array.isArray(v) ? v.filter(Boolean) : v])
          .filter(([, v]) => v !== '' && v !== false && (!Array.isArray(v) || v.length)),
      );
      const execute = () => invoke(opsPath, [op.write ? 'run' : 'show', op.id, encodeValues(clean)]);
      if (op.write) await guardedAction({ service: 'operation', action: 'run', id: op.id, values: clean }, confirm, execute);
      else await execute();
      updated((n) => n + 1);
      if (op.write) onStateChange?.();
    });
  const draw = (f) => (
    <FormRow key={f.key} label={tr(f.title)} field={f.key} error={attempt && problems[f.key]}>
      <Control
        {...{ f, op, available }}
        value={values[f.key]}
        change={(v) => set((s) => ({ ...s, [f.key]: v }))}
      />
    </FormRow>
  );
  return (
    <>
      {op.id === 'tcp-capture' && <p className="tile__note">{tr('开始新抓包会替换上一次的 PCAP。需要保留时，请先下载。')}</p>}
      {op.fields.slice(0, 7).map(draw)}
      {op.fields.length > 7 && (
        <details className="more" open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>{tr('更多参数（{0}）', op.fields.length - 7)}</summary>
          {op.fields.slice(7).map(draw)}
        </details>
      )}
      {!available && (
        <p className="tile__note" id={id}>
          {tr('安装插件及其依赖后可执行此操作。')}
        </p>
      )}
      <Toolbar>
        <Button
          variant="primary"
          busy={action.busy}
          disabled={!available}
          aria-describedby={available ? undefined : id}
          onClick={run}
        >
          {tr(op.title)}
        </Button>
      </Toolbar>
      {!action.busy && <StatusOutput {...{ op, available, version, onStateChange }} invalidate={() => updated((n) => n + 1)} />}
    </>
  );
}
export default function OperationForm({ name, page, available, onStateChange }) {
  const ops = serviceOperations.filter((op) => op.package === name && !op.program.endsWith('frp-config')),
    preference = 'openwrt-panel.service-operation.' + (currentSession()?.username || '') + '.' + name,
    [selected, setSelected] = useState(() => read(preference) || '');
  const choose = (id) => {
    setSelected(id);
    write(preference, id);
  };
  if (!ops.length) return null;
  const op = ops.find((o) => o.id === selected) || ops[0];
  return (
    <Tile icon={page.icon} title={tr('插件操作')}>
      <FormRow label={tr('选择操作')}>
        <Select value={op.id} onChange={choose} options={ops.map((o) => [o.id, tr(o.title)])} />
      </FormRow>
      <Task key={op.id} {...{ op, available, onStateChange }} />
      {name === 'flent' && op.id === 'flent-results' && <FlentViewer />}
      {name === 'wireguard-tools' && (
        <a className="sbtn" href="#/interfaces/interfaces">
          {tr('管理隧道接口')}
        </a>
      )}
    </Tile>
  );
}
