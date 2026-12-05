import { tr, msg, MessageError } from '../../i18n/language.js';
import { useEffect, useId, useMemo, useState } from 'react';
import { parseDocument, isMap, isSeq, isScalar } from 'yaml';
import suggestions from '../../data/native-fields.json' with { type: 'json' };
import { trackedWrite } from '../../lib/historyActivity.js';
import { filesFor } from '../../lib/serviceFiles.js';
import { call } from '../../lib/ubus.js';
import { download } from '../../lib/fs.js';
import { blockNavigation } from '../../lib/route.js';
import {
  Button,
  FormRow,
  IconButton,
  Input,
  Loading,
  Password,
  ReadError,
  Select,
  TextArea,
  Toggle,
  Toolbar,
} from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { IconChevron, IconPlus, IconTrash } from '../../components/icons.jsx';
import { saveBlob, useAction, useResource } from '../PageTools.jsx';
import { assetsPath, identifier, invoke, uploadInput } from './OperationForm.jsx';

const kinds = ['文本', '数字', '开关', '列表', '对象'];
function blank(kind) {
  return kind === '数字' ? 0 : kind === '开关' ? false : kind === '对象' ? {} : kind === '列表' ? [] : '';
}
function title(key) {
  return typeof key === 'number' ? tr('第 {0} 项', key + 1) : String(key);
}
function SafeInput({ name, value, change }) {
  return /password|secret|token|private.key|credential/i.test(name) ? (
    <Password value={value} onChange={change} />
  ) : (
    <Input value={value} onChange={change} />
  );
}
function kindOf(node) {
  if (isMap(node)) return '对象';
  if (isSeq(node)) return '列表';
  const v = isScalar(node) ? node.value : node;
  return typeof v === 'number' ? '数字' : typeof v === 'boolean' ? '开关' : '文本';
}
function AddNode({ path, doc, update, schema, list, last }) {
  const [key, setKey] = useState(''),
    [kind, setKind] = useState(list ? (last ? kindOf(last) : '文本') : '文本');
  const id = useId();
  const options = schema[path.map((k) => (typeof k === 'number' ? '*' : k)).join('.')] || {};
  const duplicate = !list && (!key.trim() || doc.hasIn([...path, key.trim()]));
  const add = () => {
    if (duplicate) return;
    update((d) => (list ? d.addIn(path, blank(kind)) : d.setIn([...path, key.trim()], blank(kind))));
    setKey('');
  };
  return (
    <div className="native-add">
      {!list && (
        <>
          <Input
            aria-label={tr('新字段名称')}
            placeholder={tr('字段名称')}
            value={key}
            list={id}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) add();
            }}
            onChange={(v) => {
              setKey(v);
              if (options[v]) setKind(options[v]);
            }}
          />
          <datalist id={id}>
            {Object.keys(options)
              .filter((k) => !doc.hasIn([...path, k]))
              .map((k) => (
                <option key={k} value={k} />
              ))}
          </datalist>
        </>
      )}
      <Select
        aria-label={list ? tr('新条目类型') : tr('新字段类型')}
        value={kind}
        options={kinds.map((k) => [k, tr(k)])}
        onChange={setKind}
      />
      <Button disabled={duplicate} onClick={add}>
        <IconPlus size={15} />
        {list ? tr('添加条目') : tr('添加字段')}
      </Button>
    </div>
  );
}
// What a collapsed group holds, so it can be told apart without opening it: a map lists its
// first keys, a list of plain values its first values.
function preview(node) {
  const parts = isMap(node)
    ? node.items.map((p) => String(p.key.value))
    : node.items.filter((v) => isScalar(v)).map((v) => String(v.value));
  const text = parts.slice(0, 4).join(', ');
  return parts.length > 4 ? text + ' …' : text;
}
function Group({ label, child, path, doc, update, schema, onRemove }) {
  const list = isSeq(child);
  return (
    <div className="native-group">
      <details open={child.items.length <= 6}>
        <summary>
          <IconChevron size={14} />
          <b>{label}</b>
          <span className="native-group__meta">
            {tr(list ? '{0} 个条目' : '{0} 个字段', child.items.length)}
          </span>
          <span className="native-group__preview">{preview(child)}</span>
        </summary>
        <Tree {...{ path, doc, update, schema }} nested />
      </details>
      <IconButton
        className="icon-btn native-group__remove"
        icon={IconTrash}
        danger
        label={tr('删除 {0}', label)}
        onClick={onRemove}
      />
    </div>
  );
}
function Leaf({ label, name, value, set, plain }) {
  return typeof value === 'boolean' ? (
    <Toggle label={plain ? label : tr('启用')} checked={value} onChange={set} />
  ) : typeof value === 'number' ? (
    <input
      aria-label={label}
      className="input input--short"
      type="number"
      step="any"
      key={value}
      defaultValue={value}
      onBlur={(e) => {
        if (e.target.value !== '' && Number.isFinite(e.target.valueAsNumber) && e.target.valueAsNumber !== value)
          set(e.target.valueAsNumber);
      }}
    />
  ) : plain ? (
    <Input aria-label={label} value={String(value ?? '')} onChange={set} />
  ) : (
    <SafeInput name={name} value={String(value ?? '')} change={set} />
  );
}
function Tree({ path = [], doc, update, schema, nested }) {
  const node = path.length ? doc.getIn(path, true) : doc.contents,
    list = isSeq(node);
  const entries = list
    ? node.items.map((v, i) => [i, v])
    : isMap(node)
      ? node.items.map((p) => [String(p.key.value), p.value])
      : [];
  return (
    <div className={nested ? 'native-tree native-tree--nested' : 'native-tree'}>
      {!entries.length && nested && (
        <p className="native-empty">{list ? tr('列表为空，在下方添加第一个条目。') : tr('对象为空，在下方添加字段。')}</p>
      )}
      {entries.map(([key, child]) => {
        const next = [...path, key],
          label = title(key),
          remove = () => update((d) => d.deleteIn(next));
        if (isMap(child) || isSeq(child))
          return <Group key={key} {...{ label, child, doc, update, schema }} path={next} onRemove={remove} />;
        const v = isScalar(child) ? child.value : (child?.toString() ?? '');
        const set = (v) => update((d) => d.setIn(next, v));
        const trash = <IconButton icon={IconTrash} danger label={tr('删除 {0}', label)} onClick={remove} />;
        // A list of plain values reads as a numbered list, not as rows labelled "item 1, item 2".
        if (list)
          return (
            <div key={key} className="native-item">
              <span className="native-item__index">{key + 1}</span>
              <Leaf label={label} name={String(key)} value={v} set={set} plain />
              {trash}
            </div>
          );
        return (
          <FormRow key={key} label={label}>
            <div className="native-inline">
              <Leaf label={label} name={String(key)} value={v} set={set} />
              {trash}
            </div>
          </FormRow>
        );
      })}
      <AddNode {...{ path, doc, update, schema, list }} last={list ? node.items.at(-1) : null} />
    </div>
  );
}
function Lines({ text, change, kind }) {
  const rows = text.replace(/\r\n/g, '\n').split('\n');
  if (rows.at(-1) === '') rows.pop();
  const [page, setPage] = useState(0),
    [query, filter] = useState('');
  const wanted = rows
    .map((line, i) => ({ line, i }))
    .filter(({ line }) => line.toLowerCase().includes(query.toLowerCase()));
  const start = Math.min(page, Math.max(0, Math.ceil(wanted.length / 15) - 1)) * 15;
  function edit(i, v) {
    const next = [...rows];
    if (v === null) next.splice(i, 1);
    else next[i] = v;
    change(next.join('\n') + '\n');
  }
  return (
    <>
      <FormRow label={tr('筛选条目')}>
        <Input
          type="search"
          value={query}
          onChange={(v) => {
            filter(v);
            setPage(0);
          }}
        />
      </FormRow>
      {wanted.slice(start, start + 15).map(({ line, i }) => {
        const pair =
          kind === 'ini'
            ? /^(\s*[^;#=\s][^=]*?)(\s*=\s*)(.*)$/.exec(line)
            : kind === 'mapping'
              ? /^([^\s#]+)(\s+)(\S.*)$/.exec(line)
              : kind === 'fingerprint'
                ? /^(label|sig|classes|ua_os|sys|mtu)(\s*=\s*)(.*)$/.exec(line)
                : null;
        return (
          <FormRow key={i} label={pair ? pair[1].trim() : tr('第 {0} 行', i + 1)}>
            <div className="native-inline">
              {pair ? (
                <>
                  {kind === 'mapping' && (
                    <Input
                      aria-label={tr('流量匹配条件')}
                      value={pair[1]}
                      onChange={(v) => edit(i, v + pair[2] + pair[3])}
                    />
                  )}
                  <SafeInput name={pair[1]} value={pair[3]} change={(v) => edit(i, pair[1] + pair[2] + v)} />
                </>
              ) : (
                <Input value={line} onChange={(v) => edit(i, v)} />
              )}
              <Button aria-label={tr('删除第 {0} 行', i + 1)} onClick={() => edit(i, null)}>
                {tr('删除')}
              </Button>
            </div>
          </FormRow>
        );
      })}
      <Toolbar>
        <Button disabled={!start} onClick={() => setPage(Math.max(0, start / 15 - 1))}>
          {tr('上一页')}
        </Button>
        <span>
          {wanted.length ? start + 1 : 0}–{Math.min(start + 15, wanted.length)} / {wanted.length}
        </span>
        <Button disabled={start + 15 >= wanted.length} onClick={() => setPage(start / 15 + 1)}>
          {tr('下一页')}
        </Button>
        <Button
          onClick={() => {
            filter('');
            setPage(Math.floor(rows.length / 15));
            edit(
              rows.length,
              kind === 'mapping'
                ? 'tcp:443 CS0'
                : kind === 'ini'
                  ? 'option = '
                  : kind === 'fingerprint'
                    ? 'sig = '
                    : '',
            );
          }}
        >
          {tr('添加条目')}
        </Button>
      </Toolbar>
    </>
  );
}
const fallbackText = (kind, seed) =>
  ['json', 'yaml'].includes(kind) ? JSON.stringify(seed, null, 2) + '\n' : seed;
async function snapshot(entry, available) {
  const [id, , path, kind, seed] = entry;
  const hash = available ? (await invoke(assetsPath, ['info', id])).trim() : 'missing';
  const text =
    hash === 'missing'
      ? fallbackText(kind, seed)
      : await (await download(path, path.split('/').at(-1))).text();
  if (available && hash !== 'missing' && (await invoke(assetsPath, ['info', id])).trim() !== hash)
    throw new MessageError('读取期间文件已变化，请重试。');
  return { hash, text };
}
function FileView({ name, entry, available, onDirty }) {
  const [id, , path, kind] = entry,
    [draft, setDraft] = useState(null),
    [mode, setMode] = useState('form');
  const state = useResource(id + available, () => snapshot(entry, available));
  const action = useAction(),
    { confirm, toast } = useFeedback();
  const source = draft ?? state.data?.text ?? '',
    dirty = draft != null && draft !== state.data?.text;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const un = blockNavigation(() =>
      confirm({ title: msg('放弃文件更改？'), body: path, action: msg('放弃并离开'), danger: true }),
    );
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      un();
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, confirm, path]);
  const structured = kind === 'json' || kind === 'yaml';
  const parsed = useMemo(() => {
    if (!structured) return {};
    try {
      if (kind === 'json') JSON.parse(source || '{}');
      const doc = parseDocument(source || '{}', { keepSourceTokens: true, logLevel: 'silent' });
      if (doc.errors.length) throw doc.errors[0];
      if (!isMap(doc.contents) && !isSeq(doc.contents)) throw Error('根节点必须为对象或列表。');
      return { doc };
    } catch (e) {
      return { error: e.message };
    }
  }, [source, kind, structured]);
  const update = (fn) => {
    const d = parsed.doc.clone();
    fn(d);
    setDraft(kind === 'json' ? JSON.stringify(d.toJS(), null, 2) + '\n' : d.toString({ lineWidth: 0 }));
  };
  const refresh = async () => {
    if (dirty && !(await confirm({ title: msg('放弃文件更改？'), body: path, action: msg('重新读取') })))
      return;
    setDraft(null);
    state.refresh();
  };
  async function save() {
    const leaf = identifier();
    await uploadInput(name, new File([source], leaf, { type: 'text/plain' }), leaf);
    await trackedWrite(path, () => invoke(assetsPath, ['save', id, state.data.hash, leaf]));
    setDraft(null);
    state.refresh();
    toast(msg('已保存 {0}', path));
  }
  if (state.error) return <ReadError error={state.error} retry={state.refresh} />;
  if (!state.data) return <Loading />;
  return (
    <>
      <p className="tile__note">{path}</p>
      {name === 'ddns-scripts' && (
        <p className="tile__note">{tr('保存后，在此记录的更新脚本或地址检测脚本字段中使用上面的路径。')}</p>
      )}
      {state.data.hash === 'missing' && (
        <p className="tile__note">
          {available ? tr('此路径尚无文件，保存后将创建。') : tr('可预览和编辑表单，安装后可保存到设备。')}
        </p>
      )}
      {kind !== 'script' && (
        <FormRow label={tr('编辑方式')}>
          <Select
            value={mode}
            onChange={setMode}
            options={[
              ['form', tr('按字段编辑')],
              ['source', tr('原文')],
            ]}
          />
        </FormRow>
      )}
      {id === 'zt-local' && <p className="tile__note">{tr('在节点设置中将本地 JSON 配置路径设为 /etc/zerotier.conf，重启 ZeroTier 后生效。')}</p>}
      {parsed.error && <p role="alert">{tr(parsed.error)}</p>}
      {mode === 'source' || kind === 'script' || parsed.error ? (
        <TextArea aria-label={tr('文件内容')} code value={source} onChange={setDraft} />
      ) : structured ? (
        <Tree doc={parsed.doc} update={update} schema={suggestions[id] || {}} />
      ) : (
        <Lines text={source} change={setDraft} kind={kind} />
      )}
      <Toolbar>
        <Button
          variant="primary"
          disabled={!available || parsed.error || (!dirty && state.data.hash !== 'missing')}
          busy={action.busy}
          onClick={() => action.run(save)}
        >
          {tr('保存文件')}
        </Button>
        <Button disabled={action.busy} onClick={refresh}>
          {tr('重新读取')}
        </Button>
        <Button onClick={() => saveBlob(new Blob([source]), path.split('/').at(-1))}>{tr('导出文件')}</Button>
      </Toolbar>
    </>
  );
}
export default function NativeSettings({ name, page, available }) {
  const detector = name === 'internet-detector' || name === 'ddns-scripts';
  const config = name === 'ddns-scripts' ? 'ddns' : name,
    recordType = name === 'ddns-scripts' ? 'service' : 'instance';
  const instances = useResource('instances-' + name + available, async () =>
    detector && available
      ? Object.values((await call('uci', 'get', { config, type: recordType })).values || {}).map(
          (r) => r['.name'],
        )
      : [name === 'ddns-scripts' ? 'myddns_ipv4' : 'internet'],
  );
  const [selected, select] = useState(''),
    [id, choose] = useState(''),
    [dirty, setDirty] = useState(false),
    { confirm } = useFeedback();
  const options = instances.data || [],
    instance = options.includes(selected) ? selected : options[0];
  const entries = detector && !instance ? [] : filesFor(name, instance);
  if (detector && instances.error)
    return (
      <Tile icon={page.icon} title={tr('实例脚本')}>
        <ReadError error={instances.error} retry={instances.refresh} />
      </Tile>
    );
  if (!entries.length) return null;
  const entry = entries.find((e) => e[0] === id) || entries[0];
  return (
    <Tile icon={page.icon} title={tr('配置文件')}>
      {detector && (
        <FormRow label={tr('脚本所属实例')}>
          <Select
            options={options}
            value={instance}
            onChange={async (v) => {
              if (
                !dirty ||
                (await confirm({ title: msg('放弃脚本更改？'), body: instance, action: msg('切换实例') }))
              )
                select(v);
            }}
          />
        </FormRow>
      )}
      <FormRow label={tr('选择配置文件')}>
        <Select
          value={entry[0]}
          options={entries.map((e) => [e[0], tr(e[1])])}
          onChange={async (v) => {
            if (
              !dirty ||
              (await confirm({ title: msg('放弃文件更改？'), body: entry[2], action: msg('切换文件') }))
            )
              choose(v);
          }}
        />
      </FormRow>
      <FileView key={entry[0]} {...{ name, entry, available }} onDirty={setDirty} />
    </Tile>
  );
}
