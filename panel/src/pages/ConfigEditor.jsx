import { tr, msg, MessageError } from '../i18n/language.js';
import { useId, useState } from 'react';
import { IconPen, IconPlus, IconTrash } from '../components/icons.jsx';
import {
  Button,
  DynamicList,
  FormRow,
  Input,
  Password,
  Segmented,
  Select,
  TextArea,
  Toggle,
  Toolbar,
} from '../ui/Fields.jsx';
import { Dialog, useFeedback } from '../ui/Feedback.jsx';
import { Tile } from '../ui/Tile.jsx';
import { displayField, fieldIssue, labelTabs, valueFor, visible } from '../lib/formSchema.js';
import { DataTable, Refresh, values } from './PageTools.jsx';
import { upload } from '../lib/fs.js';
import { wifiCredentialPath } from '../lib/transfers.js';
import { UploadField } from './system/Files.jsx';
import { useAction } from './PageTools.jsx';
import { uciname } from '../lib/validate.js';

function Multi({ title, options, value, change }) {
  const [query, setQuery] = useState('');
  const content = (
    <>
      {options.length > 6 && (
        <Input type="search" aria-label={tr('搜索{0}', title)} value={query} onChange={setQuery} placeholder={tr('搜索选项')} />
      )}
      <div className="choice-grid">
        {options
          .filter(([, label]) => label.toLowerCase().includes(query.toLowerCase()))
          .map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={value.includes(key)}
                onChange={(e) =>
                  change(e.target.checked ? [...value, key] : value.filter((i) => i !== key))
                }
              />
              {label}
            </label>
          ))}
      </div>
    </>
  );
  return options.length > 6 ? (
    <details className="more">
      <summary>{value.join(tr('、')) || tr('选择{0}', title)}</summary>
      {content}
    </details>
  ) : (
    content
  );
}
function WirelessFile({ field, value, change }) {
  const action = useAction();
  return (
    <>
      <Input value={value} onChange={change} placeholder="/etc/openwrt-panel/wifi/" />
      <UploadField
        label={tr('上传{0}', field.title)}
        disabled={action.busy}
        onFile={(file) =>
          action.run(async () => {
            const path = wifiCredentialPath(),
              result = await upload(path, file);
            if (result.size !== file.size) throw new MessageError('上传文件大小不一致。');
            change(path);
          }, msg('文件已存入设备，保存并应用后生效。'))
        }
      />
    </>
  );
}
function fieldKeyboard({ key, datatype = '' }) {
  if (datatype === 'email' || /(?:^|_)(?:e?mail|mail_?(?:sender|receiver|recipient))$/i.test(key)) return { type: 'email' };
  if (/^(?:url|https?url)$/.test(datatype) || /(?:^|_)\w*urls?$/i.test(key)) return { inputMode: 'url' };
  if (/^ip4addr\((?:1|true|"nomask"|'nomask')\)$/.test(datatype) || datatype === 'netmask4' || key === 'netmask')
    return { inputMode: 'decimal' };
  if (/^(?:port|uinteger|ip4prefix|ip6prefix)$|^(?:range|min|max)\(\d+(?:,\s*\d+)?\)$|^and\(uinteger,/.test(datatype)
    || (!datatype && /^(?:.*_)?(?:port|mtu|metric|vlan_id|timeout(?:_ms|_s)?|seconds)$/i.test(key)))
    return { inputMode: 'numeric' };
  if (/^(?:description|notes?|comment)$/.test(key)) return { autoCapitalize: 'sentences' };
  return {};
}
function FieldControl({ f, row, set, options }) {
  const listId = useId();
  const value = valueFor(row, f),
    key = f.ucioption || f.key;
  const change = (v) => set(key, f.separator && Array.isArray(v) ? v.join(f.separator) : v);
  const custom = typeof options?.[f.key] === 'function' ? options[f.key](row) : options?.[f.key];
  const source = custom ?? options?.[f.kind] ?? f.choices ?? [];
  const choices = source.map((v) => (Array.isArray(v) ? v : [String(v), String(v)]));
  const a = f.separator && typeof value === 'string' ? value.split(f.separator).filter(Boolean) : values(value);
  if (f.kind === 'Flag')
    return (
      <Toggle
        label={f.title}
        checked={String(value) === String(f.enabled ?? '1')}
        onChange={(on) => change(on ? (f.enabled ?? '1') : (f.disabled ?? '0'))}
      />
    );
  if (f.kind === 'FileUpload') return <WirelessFile field={f} value={value} change={change} />;
  if (f.password) return <Password value={value} onChange={change} />;
  const typing = fieldKeyboard(f);
  if (
    f.kind === 'DynamicList' ||
    f.multiple ||
    f.kind === 'MultiValue' ||
    f.kind === 'CBIProtocolSelect' ||
    Array.isArray(value)
  ) {
    if ((f.multiple || f.kind === 'MultiValue' || f.kind === 'CBIProtocolSelect') && choices.length) {
      const picked = typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : a;
      const allowed = [
        ...choices,
        ...picked.filter((k) => !choices.some(([v]) => v === k)).map((k) => [k, k]),
      ];
      return <Multi title={f.title} options={allowed} value={picked} change={change} />;
    }
    return (
      <DynamicList
        {...typing}
        values={a}
        label={f.title}
        onChange={change}
        list={choices.length ? listId : undefined}
        suggestions={choices}
      />
    );
  }
  if (f.kind === 'TextValue') return <TextArea {...typing} indent value={value} onChange={change} />;
  const select =
    f.kind.includes('ListValue') ||
    ['NetworkSelect', 'DeviceSelect', 'ZoneSelect'].includes(f.kind) ||
    f.select;
  if (select && choices.length) {
    if (!choices.some(([v]) => v === '')) choices.unshift(['', tr('未指定')]);
    if (value !== '' && !choices.some(([v]) => v === String(value)))
      choices.push([String(value), String(value)]);
    return <Select value={value} options={choices} onChange={change} />;
  }
  return (
    <>
      <Input
        {...typing}
        value={value}
        onChange={change}
        placeholder={f.placeholder != null ? String(f.placeholder) : undefined}
        mono={/addr|cidr|port|mac|ip/.test(f.datatype || '')}
        list={choices.length ? listId : undefined}
      />
      {choices.length > 0 && (
        <datalist id={listId}>
          {choices.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </datalist>
      )}
    </>
  );
}
export function FieldSet({ defs, row, set, options, errors = {}, changed, all = defs }) {
  return defs
    .filter((f) => visible(f, row, all))
    .map(displayField)
    .map((f) => (
      <FormRow
        key={f.key}
        field={f.key}
        label={f.title}
        hint={f.hint}
        error={errors[f.key]}
        changed={changed?.(f.ucioption || f.key)}
      >
        <FieldControl f={f} row={row} set={set} options={options} />
      </FormRow>
    ));
}
const clean = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);
export function saveRow(form, config, type, original, row, name) {
  const data = Object.fromEntries(
    Object.entries(row).filter(([k, v]) => !k.startsWith('.') && !k.startsWith('$') && !clean(v)),
  );
  if (!original) return form.add(config, type, data, name);
  for (const key of new Set([...Object.keys(original), ...Object.keys(data)])) {
    if (!key.startsWith('.') && JSON.stringify(original[key]) !== JSON.stringify(data[key]))
      form.set(config, original['.name'], key, data[key]);
  }
  return original['.name'];
}
export function Editor({
  title,
  initial = {},
  defs,
  options = {},
  onSave,
  onClose,
  nameRequired = false,
  nameLabel = tr('接口名称'),
  nameMaxLength = 15,
  names = [],
  transform,
  extra,
  validate,
}) {
  const [row, setRow] = useState(() => structuredClone(initial)),
    [name, setName] = useState(''),
    [active, setActive] = useState(''),
    [attempt, setAttempt] = useState(false);
  const { confirm } = useFeedback();
  const fields = typeof defs === 'function' ? defs(row) : defs;
  const shown = fields.filter((f) => visible(f, row, fields));
  const tabs = [...new Set(shown.map((f) => f.tab || 'general'))];
  const current = tabs.includes(active) ? active : tabs[0];
  const issues = Object.fromEntries(
    shown.map((f) => [f.key, fieldIssue(f, row)]).filter(([, issue]) => issue),
  );
  Object.assign(issues, validate?.(row) || {});
  const nameIssue =
    nameRequired && (!uciname(name) || (nameMaxLength && name.length > nameMaxLength) || names.includes(name))
      ? (nameMaxLength ? tr('填写不重复的名称，最多 {0} 个字母、数字或下划线。', nameMaxLength)
        : tr('填写不重复的名称，可用字母、数字或下划线。'))
      : '';
  const set = async (key, value) => {
    const next = transform ? await transform(row, key, value, confirm) : { ...row, [key]: value };
    if (next) setRow(next);
  };
  const save = () => {
    setAttempt(true);
    if (nameIssue || Object.keys(issues).length) {
      const first = fields.find((f) => issues[f.key]);
      if (first) setActive(first.tab);
      return;
    }
    onSave(row, name);
    onClose();
  };
  return (
    <Dialog
      wide
      title={title}
      onClose={onClose}
      dirty={JSON.stringify(row) !== JSON.stringify(initial) || !!name}
      footer={
        <>
          <Button onClick={onClose}>{tr('取消')}</Button>
          <Button variant="primary" onClick={save}>
            {tr('确定')}
          </Button>
        </>
      }
    >
      {nameRequired && (
        <FormRow label={nameLabel} error={attempt && nameIssue}>
          <Input value={name} onChange={setName} autoComplete="off" />
        </FormRow>
      )}
      {tabs.length > 1 && (
        <Segmented
          label={tr('编辑分组')}
          value={current}
          onChange={setActive}
          options={tabs.map((k) => [k, tr(labelTabs[k] || k)])}
        />
      )}
      <FieldSet
        all={fields}
        defs={shown.filter((f) => (f.tab || 'general') === current)}
        row={row}
        set={set}
        options={options}
        errors={attempt ? issues : {}}
      />
      {extra?.(row, set, current)}
    </Dialog>
  );
}
export function SectionTable({
  form,
  config,
  type,
  title,
  icon,
  defs,
  options,
  cols,
  stack = false,
  hideEnabledSmall = false,
  defaults = {},
  ordered = false,
  enabled,
  extraCols = [],
  prepare,
  commit,
  validate,
  extraEditor,
  side,
  children,
  filter,
  transform,
  onRemove,
  removeHint,
  nameRequired = false,
  nameLabel,
  nameMaxLength,
}) {
  const [editing, setEditing] = useState(null);
  const { confirm } = useFeedback();
  const rows = form.sections(config, type).filter((r) => !filter || filter(r));
  const open = (r) =>
    setEditing({ original: r, initial: prepare ? prepare(r || defaults) : r || defaults });
  const remove = async (r) => {
    if (
      await confirm({
        title: msg('删除此项？'),
        body: removeHint || msg('保存并应用后生效。'),
        action: msg('删除'),
        danger: true,
      })
    ) {
      if (onRemove) onRemove(r);
      else form.remove(config, r['.name']);
    }
  };
  const enabledCol = enabled
    ? [
        [
          '$on',
          tr('启用'),
          {
            hideSmall: hideEnabledSmall,
            render: (r) => (
              <Toggle
                label={tr('启用 {0}', r.name || r.target || r.priority || title)}
                checked={enabled === 'disabled' ? r.disabled !== '1' : r[enabled] !== '0'}
                onChange={(v) =>
                  form.set(
                    config,
                    r['.name'],
                    enabled,
                    enabled === 'disabled' ? (v ? '0' : '1') : v ? '1' : '0',
                  )
                }
              />
            ),
          },
        ],
      ]
    : [];
  return (
    <Tile icon={icon} title={title} side={side ?? <Refresh resource={form} />}>
      {children}
      <Toolbar>
        <Button onClick={() => open(null)}>
          <IconPlus size={15} />
          {tr('添加')}
        </Button>
      </Toolbar>
      <DataTable
        stack={stack}
        rows={rows}
        cols={[...cols, ...extraCols, ...enabledCol]}
        rowKey={(r) => r['.name']}
        onRowClick={open}
        actions={(r) => [
          { icon: IconPen, label: tr('编辑'), onClick: () => open(r) },
          { icon: IconTrash, label: tr('删除'), danger: true, onClick: () => remove(r) },
        ]}
        onMove={
          ordered
            ? (r, i) =>
                form.move(
                  config,
                  r['.name'],
                  form.sections(config).findIndex((s) => s['.name'] === rows[i]['.name']),
                )
            : undefined
        }
      />
      {editing && (
        <Editor
          title={tr(editing.original ? '编辑{0}' : '添加{0}', title)}
          initial={editing.initial}
          defs={defs}
          options={options}
          transform={transform}
          validate={validate}
          extra={extraEditor}
          nameRequired={nameRequired && !editing.original}
          nameLabel={nameLabel}
          nameMaxLength={nameMaxLength}
          names={form.sections(config).map((s) => s['.name'])}
          onClose={() => setEditing(null)}
          onSave={(row, name) =>
            commit
              ? commit(editing.original, row, name)
              : saveRow(form, config, type, editing.original, row, name)
          }
        />
      )}
    </Tile>
  );
}
