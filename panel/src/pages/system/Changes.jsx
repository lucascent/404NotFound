import { getLanguage, tr, msg, MessageError } from '../../i18n/language.js';
import { Fragment, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Alert } from '../../components/controls.jsx';
import {
  IconArrow,
  IconCheck,
  IconChevron,
  IconDownload,
  IconEye,
  IconEyeOff,
  IconHistory,
  IconKey,
  IconList,
  IconShield,
} from '../../components/icons.jsx';
import { Badge, Button, Empty, IconButton, Loading, More, ReadError, Segmented, Toolbar } from '../../ui/Fields.jsx';
import { Dialog, useFeedback } from '../../ui/Feedback.jsx';
import { Rows, Status, Tile, rise } from '../../ui/Tile.jsx';
import { useMedia } from '../../lib/hooks.js';
import { Resource, Search, saveBlob, useAction, useResource } from '../PageTools.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { isSecret } from '../../lib/configDiff.js';
import { createHistoryReader, downloadVersion, HISTORY_PAGE } from '../../lib/history.js';
import { useHistoryRestore } from '../../lib/useHistoryRestore.js';
import { serviceOutcome, shortPath, summary, titleOf } from '../../lib/historyFormat.js';
import './changes.css';

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const at = (iso) => new Date(iso);
const format = (date, options) => new Intl.DateTimeFormat(getLanguage(), { hourCycle: 'h23', ...options }).format(date);
const clock = (date) => format(date, { hour: '2-digit', minute: '2-digit' });
const stamp = (date) => format(date, { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const fullTime = (date) =>
  format(date, { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
function dayLabel(date) {
  const now = new Date();
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) /
      864e5,
  );
  const day = format(date, { month: 'long', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
  return days === 0 ? tr('今天') + ' · ' + day : days === 1 ? tr('昨天') + ' · ' + day : day;
}

const touched = (diff) => [...diff.configs.map((c) => c.name), ...diff.files.map((f) => f.path)];
const restoreLabel = (entry) => (entry.kind === 'rollback' ? tr('重新应用') : tr('恢复到此版本'));
const serviceOnly = entry => entry.kind === 'service' && !entry.summary?.count;
const restorable = (entry) => !['password', 'baseline'].includes(entry.kind) && !serviceOnly(entry) && !entry.current;

function Tags({ entry }) {
  if (entry.kind === 'service') return <Badge kind={['partial','failed'].includes(entry.outcome) ? 'danger' : undefined}>{tr('服务操作')}</Badge>;
  if (entry.kind === 'rollback') return <Badge kind="danger">{tr('已回滚')}</Badge>;
  return <>
    {entry.current && <Badge kind="link">{tr('当前')}</Badge>}
    {entry.kind === 'external' && <Badge>{tr('面板外')}</Badge>}
    {entry.kind === 'restore' && <Badge>{tr('恢复')}</Badge>}
    {entry.kind === 'baseline' && <Badge>{tr('基准')}</Badge>}
  </>;
}

function EntryState({ entry }) {
  if (entry?.kind === 'service') return <Badge kind={['partial','failed'].includes(entry.outcome) ? 'danger' : undefined}>{serviceOutcome(entry.outcome)}</Badge>;
  if (entry.kind === 'rollback') return <Badge kind="danger">{tr('未生效')}</Badge>;
  if (entry.kind === 'external') return <Badge>{tr('面板外修改')}</Badge>;
  if (entry.kind === 'baseline') return <Badge>{tr('只读')}</Badge>;
  return <Status up on={tr('已生效')} />;
}

function actionable(diff) {
  const files = diff.files.filter((f) => !f.formatOnly);
  return { ...diff, files, count: diff.count - (diff.files.length - files.length) };
}
async function saveArchive(id) {
  const { blob, filename } = await downloadVersion(id);
  saveBlob(blob, filename);
}
function useEntryActions(entry, reader, begin, expected, refresh) {
  const { confirm } = useFeedback();
  const action = useAction();
  const restore = () => action.run(async () => {
    const result = await reader.compare(entry.id);
    if (expected && result.left.fingerprint !== expected) {
      refresh();
      throw new MessageError('配置已变化，请刷新差异后重试。');
    }
    const diff = actionable(result.diff);
    if (diff.files.some((file) => file.invalid)) throw new MessageError('存在无法解析的 UCI 配置。请下载原文检查。');
    if (!diff.count) throw new MessageError('与当前配置相同。');
    const when = stamp(at(entry.time));
    if (
      await confirm({
        title: entry.kind === 'rollback' ? msg('重新应用 {0} 的更改？', when) : msg('恢复到 {0} 的版本？', when),
        body: msg(
          '将改动 {0} 个文件中的 {1} 项设置。应用后 90 秒内需要确认还能连上路由器，否则自动退回现在的设置。',
          touched(diff).length,
          diff.count,
        ),
        action: entry.kind === 'rollback' ? msg('重新应用') : msg('恢复'),
      })
    )
      await begin({ id: entry.id, fingerprint: result.left.fingerprint, current: result.before, target: result.after });
  });
  return { restore, download: () => action.run(() => saveArchive(entry.id)), busy: action.busy };
}

export default function Changes({ tab }) {
  const [revision, setRevision] = useState(0);
  const previous = useRef(null);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const check = useResource('history-check/' + revision, async () => {
    const reader = createHistoryReader();
    const result = await reader.check();
    const key = JSON.stringify([revision, result.fingerprint, result.currentId, result.latest, result.total,
      result.baselineAvailable, result.warning]);
    if (previous.current?.key !== key) previous.current = { ...result, reader, key };
    return previous.current;
  });
  const { begin, form } = useHistoryRestore(refresh);
  return <>
    {!check.data ? <div className="bento chg"><Tile icon={IconHistory} title={tr('配置记录')}>
      {check.error ? <ReadError error={check.error} retry={refresh} /> : <Loading />}
    </Tile></div> : tab === 'baseline'
      ? <Baseline key={check.data.key} reader={check.data.reader} begin={begin} warning={check.data.warning} />
      : <History key={check.data.key} reader={check.data.reader} begin={begin} warning={check.data.warning} refresh={refresh} />}
    <SaveBar form={form} />
  </>;
}

// ---- 更改记录 ------------------------------------------------------------------------------------

function matches(entry, query) {
  if (!query) return true;
  const words = [
    titleOf(entry),
    entry.page, entry.tab, entry.object,
    ...(entry.summary?.paths || []), ...(entry.summary?.terms || []), ...(entry.peers || []),
  ];
  return words.some((w) => w && String(w).toLowerCase().includes(query));
}

function History({ reader, begin, warning, refresh }) {
  const narrow = useMedia('(max-width: 860px)');
  const [selected, setSelected] = useState(null),
    [open, setOpen] = useState(false),
    [query, setQuery] = useState(''),
    [view, setView] = useState('this'),
    [limit, setLimit] = useState(HISTORY_PAGE);
  const q = query.trim().toLowerCase();
  const wanted = q ? Infinity : limit;
  const index = useResource('history-list/' + wanted, () => reader.list(wanted));
  const entries = index.data?.entries || [];
  const found = entries.filter((e) => matches(e, q));
  const shown = found.slice(0, limit);
  const entry = shown.find((e) => e.id === selected) || shown[0];
  const inspect = entry && (!narrow || open);
  const compare = inspect && view === 'current' && restorable(entry);
  const detail = useResource('history-entry/' + (inspect ? entry.id : '') + '/' + (compare ? 'current' : 'change'), async () => {
    if (!inspect || entry.kind === 'password' || serviceOnly(entry)) return {};
    if (entry.kind === 'baseline') return { baseline: await reader.baselineMeta() };
    return compare ? reader.compare(entry.id) : reader.change(entry.id);
  });
  const actions = useEntryActions(entry, reader, begin, compare ? detail.data?.left.fingerprint : null, refresh);
  const select = (id, keyboard) => {
    setSelected(id);
    if (narrow && !keyboard) setOpen(true);
  };
  const saves = index.data ? index.data.total - Number(index.data.baselineAvailable) : null;
  const remaining = (q ? found.length : index.data?.total || 0) - shown.length;
  return (
    <>
      <div className="bento chg">
        <Tile
          icon={IconHistory}
          title={tr('保存记录')}
          span={5}
          side={saves !== null && <span className="tile__note">{tr('共 {0} 条', saves)}</span>}
        >
          <Toolbar>
            <Search value={query} onChange={(value) => { setQuery(value); setLimit(HISTORY_PAGE); }} label={tr('搜索页面、配置或选项')} />
          </Toolbar>
          {(warning === 'quota' || index.data?.warning === 'quota') && <Alert>{tr('配置记录空间不足，未能保存完整版本。')}</Alert>}
          {index.error ? <ReadError error={index.error} retry={refresh} /> : !index.data ? <Loading /> : shown.length ? (
            // On a phone the detail is a sheet: an entry reads as selected only while its sheet is open.
            <Timeline entries={shown} selected={narrow && !open ? null : entry.id} onSelect={select} dialog={narrow} />
          ) : (
            <Empty icon={IconHistory}>{q ? tr('没有匹配的记录。') : tr('尚无配置记录。')}</Empty>
          )}
          {remaining > 0 && (
            <Button className="sbtn hist__more" onClick={() => setLimit((n) => n + HISTORY_PAGE)}>
              {tr('显示更早的 {0} 条', Math.min(HISTORY_PAGE, remaining))}
            </Button>
          )}
          {index.data && <p className="tile__foot">{tr('保留最近 {0} 次保存，更早的会自动删除；基准始终保留。', index.data.keep)}</p>}
        </Tile>
        {!narrow && (
          <Tile
            icon={IconList}
            title={tr('更改详情')}
            span={7}
            className="chg__detail"
            side={entry && <EntryState entry={entry} />}
          >
            {entry ? <EntryDetail entry={entry} view={view} onView={setView} actions={actions} resource={detail} /> :
              index.data && <Empty icon={IconList}>{tr('尚未选择记录。')}</Empty>}
          </Tile>
        )}
      </div>
      {narrow && open && entry && (
        <Dialog
          title={titleOf(entry)}
          wide
          onClose={() => setOpen(false)}
          footer={
            restorable(entry) ? (
              <>
                <Button busy={actions.busy} onClick={actions.download}>{tr('下载此版本')}</Button>
                <Button busy={actions.busy} variant="primary" onClick={actions.restore}>
                  {restoreLabel(entry)}
                </Button>
              </>
            ) : undefined
          }
        >
          <EntryDetail entry={entry} view={view} onView={setView} actions={actions} resource={detail} inDialog />
        </Dialog>
      )}
    </>
  );
}

// The list is one tab stop: arrows, Home and End move through it (and show the entry beside it).
function Timeline({ entries, selected, onSelect, dialog }) {
  const list = useRef(null);
  const days = [];
  for (const entry of entries) {
    const date = at(entry.time),
      key = dayKey(date);
    if (days.at(-1)?.key !== key) days.push({ key, label: dayLabel(date), entries: [] });
    days.at(-1).entries.push(entry);
  }
  const focusable = entries.some((e) => e.id === selected) ? selected : entries[0].id;
  const onKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...list.current.querySelectorAll('.hist__item')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    items[next].focus();
    onSelect(items[next].dataset.id, true);
  };
  return (
    <ol ref={list} className="hist" aria-label={tr('保存记录')} onKeyDown={onKeyDown}>
      {days.map((day) => (
        <Fragment key={day.key}>
          <li className="hist__day">{day.label}</li>
          {day.entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="hist__item"
                data-id={entry.id}
                data-kind={entry.kind}
                data-current={entry.current ? '' : undefined}
                aria-current={entry.id === selected ? 'true' : undefined}
                aria-haspopup={dialog ? 'dialog' : undefined}
                tabIndex={entry.id === focusable ? 0 : -1}
                onClick={() => onSelect(entry.id)}
              >
                <time className="hist__time" dateTime={entry.time}>
                  {clock(at(entry.time))}
                </time>
                <span className="hist__dot" aria-hidden="true" />
                <span className="hist__body">
                  <span className="hist__title">{titleOf(entry)}</span>
                  <span className="hist__sub">{summary(entry)}</span>
                </span>
                <span className="hist__tags">
                  <Tags entry={entry} />
                </span>
              </button>
            </li>
          ))}
        </Fragment>
      ))}
    </ol>
  );
}

function EntryDetail({ entry, view, onView, actions, resource, inDialog }) {
  const body = useRef(null),
    first = useRef(true);
  // A new entry's content rises in, as a tile's does when it loads; the glass stays put.
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (body.current && !still()) rise(body.current.children);
  }, [entry.id]);
  const compare = view === 'current' && restorable(entry);
  const diff = resource.data?.diff;
  const date = at(entry.time);
  const source =
    entry.kind === 'external'
      ? tr('面板外：SSH、命令行或其他程序')
      : entry.kind === 'baseline'
        ? tr('首次启动时生成')
        : [tr('面板'), entry.user, entry.from].filter(Boolean).join(' · ');
  const result = {
    save: entry.confirmed == null ? tr('已生效') : tr('应用后 {0} 秒确认', entry.confirmed),
    restore: entry.confirmed == null ? tr('已生效') : tr('应用后 {0} 秒确认', entry.confirmed),
    file: tr('已写入文件'),
    password: tr('已修改'),
    service: serviceOutcome(entry.outcome),
    rollback: tr('90 秒内未确认，已自动恢复原设置'),
    external: tr('读取配置时发现'),
    baseline: tr('所有记录从这里开始'),
  }[entry.kind];
  return (
    <div ref={body} className="chg__body">
      <div className="chg-head">
        {!inDialog && <div className="hero-num hero-num--sm">{titleOf(entry)}</div>}
        <p className="chg-when">
          {entry.kind === 'external' ? tr('发现于 {0}', fullTime(date)) : fullTime(date)}
        </p>
      </div>
      <div className="chg-meta">
        <Rows
          rows={[
            [tr('来源'), source],
            [tr('结果'), result],
            entry.peers?.length > 0 && [tr('相关服务'), entry.peers.join(tr('、'))],
            entry.summary?.paths?.length > 0 && [tr('涉及'), entry.summary.paths.map(shortPath).join(tr('、'))],
            entry.kind === 'baseline' && resource.data?.baseline?.firmware && [tr('固件'), resource.data.baseline.firmware],
          ]}
        />
      </div>
      {entry.kind === 'rollback' && (
        <Alert>{tr('这次更改没有生效。路由器在 90 秒内没有收到确认，已经退回保存前的设置。')}</Alert>
      )}
      {entry.kind === 'external' && (
        <p className="tile__note">
          {tr('面板读取配置时发现了下列改动，实际修改时间早于此。改动来自面板之外，例如 SSH、uci 命令或其他程序。')}
        </p>
      )}
      {serviceOnly(entry) ? (
        <p className="tile__note">{tr('本次操作记录服务状态。配置文件没有改动。')}</p>
      ) : entry.kind === 'password' ? (
        <Empty icon={IconKey}>{tr('路由器密码已修改。记录里不保存密码本身。')}</Empty>
      ) : entry.kind === 'baseline' ? (
        <>
          {resource.error && <ReadError error={resource.error} retry={resource.refresh} />}
          <p className="tile__note">{tr('基准来自打包时准备好的默认配置，在路由器第一次启动时生成，之后保存设置、恢复备份都不会改变它。')}</p>
          <div className="chg-actions">
            <a className="sbtn" href="#/changes/baseline">
              {tr('查看与基准的差异')}
            </a>
          </div>
        </>
      ) : (
        <>
          <Toolbar>
            {restorable(entry) ? (
              <Segmented
                label={tr('显示')}
                value={view}
                onChange={onView}
                options={[
                  ['this', tr('本次更改')],
                  ['current', tr('与当前对比')],
                ]}
              />
            ) : (
              <span className="chg-label">{tr('本次更改')}</span>
            )}
            <span className="toolbar__grow" />
            {!inDialog && restorable(entry) && (
              <>
                <IconButton busy={actions.busy} icon={IconDownload} label={tr('下载此版本')} onClick={actions.download} />
                <Button busy={actions.busy} onClick={actions.restore}>{restoreLabel(entry)}</Button>
              </>
            )}
          </Toolbar>
          {compare && diff?.count > 0 && (
            <p className="tile__note">
              {entry.kind === 'rollback'
                ? tr('重新应用会做出下列更改：')
                : tr('恢复到此版本会做出下列更改：')}
            </p>
          )}
          <Resource resource={resource}>{({ diff: changes }) => <ConfigDiff key={entry.id + '/' + view} diff={changes} empty={compare ? tr('与当前配置相同。') : tr('这次保存没有改动任何设置。')} />}</Resource>
        </>
      )}
    </div>
  );
}

// ---- Diff --------------------------------------------------------------------------------------

function ConfigDiff({ diff, empty }) {
  if (!diff.count) return <Empty icon={IconCheck}>{empty}</Empty>;
  return (
    <div className="cdiff">
      {diff.configs.map((c) => (
        <section key={c.name} className="cdiff__file">
          <header className="cdiff__head">
            <span className="cdiff__name">{c.name}</span>
            <span className="cdiff__path">/etc/config/{c.name}</span>
            <Badge>{tr('{0} 项', c.count)}</Badge>
          </header>
          <ConfigBody config={c} />
        </section>
      ))}
      {diff.files.map((f) => (
        <section key={f.path} className="cdiff__file">
          <header className="cdiff__head">
            <span className="cdiff__name">{f.path}</span>
            <LineCount file={f} />
          </header>
          <FileBody file={f} />
        </section>
      ))}
    </div>
  );
}

const LineCount = ({ file }) => (
  <Badge kind="mono">
    {file.state === 'added' ? tr('新增') + ' ' : file.state === 'removed' ? tr('删除') + ' ' : ''}
    {file.opaque ? tr('二进制文件') : '+' + file.added + ' −' + file.removed}
  </Badge>
);

function ConfigBody({ config }) {
  return <>
    {!config.sections.length && config.state !== 'changed' && <p className="tile__note">{config.state === 'added' ? tr('新增空配置文件') : tr('删除空配置文件')}</p>}
    {config.sections.map((s) => (
    <div key={s.state + '/' + s.id} className="cdiff__sec" data-state={s.state}>
      <div className="cdiff__sechead">
        <b>{s.anonymous ? s.label || tr('第 {0} 个 {1}', s.index, s.type) : s.label}</b>
        <span className="cdiff__type">{s.type}</span>
        {s.state === 'added' && <Badge kind="link">{tr('新增')}</Badge>}
        {s.state === 'removed' && <Badge kind="danger">{tr('删除')}</Badge>}
      </div>
      {s.options.map((o) => (
        <OptionDiff key={o.name} option={o} config={config.name} type={s.type} />
      ))}
    </div>
  ))}
    {config.order && <div className="cdiff__sec"><OptionDiff option={{ name: '.order', ...config.order }} /></div>}
  </>;
}

const OP_NAME = { add: '新增', del: '删除', set: '修改' };
function OptionDiff({ option, config, type }) {
  const op = !('old' in option) ? 'add' : !('new' in option) ? 'del' : 'set';
  const secret = option.sensitive || isSecret(option.name, config, type);
  const [shown, setShown] = useState(false);
  const value = (v, className) => (
    <span className={className}>{secret && !shown ? <span className="cdiff__secret">••••••••</span> : <Value value={v} />}</span>
  );
  return (
    <div className="cdiff__row" data-op={op}>
      <span className="cdiff__mark" aria-hidden="true">
        {op === 'add' ? '+' : op === 'del' ? '−' : ''}
      </span>
      <span className="cdiff__opt">
        {option.name === '.order' ? tr('段顺序') : option.name === '.type' ? tr('段类型') : option.name}
        <span className="sr-only"> {tr(OP_NAME[op])}</span>
      </span>
      <span className="cdiff__val">
        {'old' in option && value(option.old, 'cdiff__old')}
        {op === 'set' && <IconArrow size={13} className="cdiff__arrow" />}
        {'new' in option && value(option.new, 'cdiff__new')}
        {secret && (
          <IconButton
            icon={shown ? IconEyeOff : IconEye}
            label={shown ? tr('隐藏') : tr('显示')}
            onClick={() => setShown((s) => !s)}
          />
        )}
      </span>
    </div>
  );
}

function Value({ value }) {
  if (Array.isArray(value))
    return (
      <span className="cdiff__list">
        {value.map((v, i) => (
          <span key={i}>{v}</span>
        ))}
      </span>
    );
  if (value === '') return <i className="cdiff__blank">{tr('（空）')}</i>;
  return value;
}

// Unchanged lines more than two away from a change fold into one "n 行未改动" line, when there
// are at least three of them (folding fewer saves nothing).
function FileBody({ file }) {
  const [shown, setShown] = useState(false), [limit, setLimit] = useState(300);
  if (file.opaque) {
    const bytes = [file.oldSize, file.newSize].filter((value) => value !== undefined).map((n) => tr('{0} 字节', n));
    return <p className="tile__note">
      {bytes.join(' → ')} · {file.invalid ? tr('存在无法解析的 UCI 配置。请下载原文检查。') : tr('可下载版本查看原始文件。')}
    </p>;
  }
  if (file.sensitive && !shown)
    return <div className="cdiff__row"><span className="cdiff__secret">••••••••</span><IconButton
      icon={IconEye} label={tr('显示')} onClick={() => setShown(true)} /></div>;
  const near = file.lines.map((_, i) =>
    file.lines.slice(Math.max(0, i - 2), i + 3).some(([op]) => op !== ' '),
  );
  for (let i = 0; i < near.length; ) {
    if (near[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < near.length && !near[j]) j++;
    if (j - i < 3) near.fill(true, i, j);
    i = j;
  }
  const out = [];
  let i = 0;
  while (i < file.lines.length && out.length < limit) {
    if (near[i]) {
      const [op, text] = file.lines[i];
      out.push(
        <span key={i} className="cdiff__line" data-op={op === '+' ? 'add' : op === '-' ? 'del' : 'ctx'} data-mark={op === ' ' ? '' : op === '-' ? '−' : '+'}>
          {text || ' '}
        </span>,
      );
      i++;
    } else {
      let j = i;
      while (j < file.lines.length && !near[j]) j++;
      out.push(
        <span key={i} className="cdiff__gap">
          {tr('{0} 行未改动', j - i)}
        </span>,
      );
      i = j;
    }
  }
  return <>
    {file.invalid && <p className="tile__note">{tr('存在无法解析的 UCI 配置。请下载原文检查。')}</p>}
    {file.formatOnly && <p className="tile__note">{tr('仅原文格式或注释不同，恢复时按 UCI 配置项应用。')}</p>}
    {file.sensitive && <IconButton icon={IconEyeOff} label={tr('隐藏')} onClick={() => setShown(false)} />}
    <pre className="cdiff__text">{out.length ? out : tr('（空）')}</pre>
    {i < file.lines.length && <Button onClick={() => setLimit((n) => n + 300)}>{tr('显示更多')}</Button>}
  </>;
}

// ---- 基准配置 ------------------------------------------------------------------------------------

function Baseline({ reader, begin, warning }) {
  const state = useResource('baseline', reader.baseline);
  if (state.error || !state.data || !state.data.baseline.available) {
    return <div className="bento chg"><Tile icon={IconShield} title={tr('基准配置')} span={12}>
      {state.error ? <ReadError error={state.error} retry={state.refresh} /> : !state.data ? <Loading /> :
        <Empty icon={IconShield}>{state.data.baseline.reason === 'quota' ? tr('配置记录空间不足，首次启动的基准快照未能保存。') :
          tr('这台设备没有首次启动快照。启用配置记录后保存的版本可在更改记录中查看和恢复。')}</Empty>}
    </Tile></div>;
  }
  return <BaselineData data={state.data} begin={begin} refresh={state.refresh} warning={warning} />;
}

function BaselineData({ data, begin, refresh, warning }) {
  const { baseline, diff } = data;
  const { confirm } = useFeedback(), action = useAction();
  const changed = touched(diff);
  const changedPaths = new Set([...diff.configs.map((c) => '/etc/config/' + c.name), ...diff.files.map((f) => f.path)]);
  const same = data.left.paths.map((file) => file.path).filter((path) => !changedPaths.has(path)).map(shortPath);
  const edits = actionable(diff);
  const restore = async (path) => {
    try {
      await begin({ id: 'baseline', path, fingerprint: data.right.fingerprint, current: data.after, target: data.before });
    } catch (error) {
      if (error.code === 'conflict') refresh();
      throw error;
    }
  };
  const restoreAll = () => action.run(async () => {
    if (
      await confirm({
        title: msg('恢复到基准配置？'),
        body: msg(
          '与基准不同的 {0} 项设置会全部改回基准值，包括外网账号和无线密码。软件包、路由器密码和这里的记录不受影响。应用后 90 秒内需要确认还能连上路由器，否则自动退回。',
          edits.count,
        ),
        action: msg('恢复到基准'),
        danger: true,
      })
    )
      await restore();
  });
  const restoreOne = (path, count) => action.run(async () => {
    const name = shortPath(path);
    if (
      await confirm({
        title: msg('把 {0} 恢复到基准？', name),
        body: msg('{0} 中与基准不同的 {1} 项会改回基准值，其他文件不变。', name, count),
        action: msg('恢复此文件'),
      })
    )
      await restore(path);
  });
  const fp = baseline.fingerprint;
  const size = baseline.size;
  return (
    <div className="bento chg">
      <Tile icon={IconShield} title={tr('基准配置')} span={5} side={<Badge>{tr('只读')}</Badge>}>
        <div className="chg-head">
          <div className="hero-num">{baseline.version}</div>
          <p className="chg-when">{tr('打包于 {0}', fullTime(at(baseline.builtAt)))}</p>
        </div>
        {(warning === 'quota' || baseline.warning === 'quota') && <Alert>{tr('配置记录空间不足，未能保存完整版本。')}</Alert>}
        <div className="chg-meta">
          <Rows
            rows={[
              [tr('生成于'), tr('首次启动 · {0}', fullTime(at(baseline.createdAt)))],
              [tr('固件'), baseline.firmware],
              [tr('面板'), baseline.panel],
              [tr('内容'), tr('{0} 个配置文件 · {1} 项设置 · {2} 个其他文件', size.configs, size.options, size.files)],
              [
                tr('指纹'),
                <span className="mono" title={fp}>
                  {fp.slice(0, 8)}…{fp.slice(-8)}
                </span>,
              ],
            ]}
          />
        </div>
        <p className="tile__note">{tr('基准来自打包时准备好的默认配置，在路由器第一次启动时生成，之后保存设置、恢复备份都不会改变它。')}</p>
        <p className="tile__note">
          {tr('恢复到基准只改回配置文件，已安装的软件包、路由器密码和更改记录都会保留；恢复出厂设置则会清除这些。')}
        </p>
        <div className="chg-actions">
          <Button busy={action.busy} onClick={() => action.run(() => saveArchive('baseline'))}>
            <IconDownload size={16} />
            {tr('下载基准')}
          </Button>
          <Button busy={action.busy} variant="danger" disabled={!edits.count || edits.files.some((f) => f.invalid)} onClick={restoreAll}>
            {tr('恢复到基准')}
          </Button>
        </div>
      </Tile>
      <Tile
        icon={IconList}
        title={tr('与基准的差异')}
        span={7}
        side={<span className="tile__note">{tr('基准 → 当前')}</span>}
      >
        {diff.count ? (
          <>
            <div className="hero-num">
              {diff.count}
              <span className="hero-num__unit">{tr('项不同')}</span>
            </div>
            <p className="tile__note">{tr('涉及 {0} 个文件。展开查看每一项，也可以只把其中一个文件恢复到基准。', changed.length)}</p>
            <div className="base-files">
              {diff.configs.map((c) => (
                <BaseFile key={c.name} name={c.name} path={'/etc/config/' + c.name} badge={<Badge kind="link">{tr('{0} 项', c.count)}</Badge>} busy={action.busy} onRestore={() => restoreOne('/etc/config/' + c.name, c.count)}>
                  <ConfigBody config={c} />
                </BaseFile>
              ))}
              {diff.files.map((f) => (
                <BaseFile key={f.path} name={f.path} badge={<LineCount file={f} />} busy={action.busy} onRestore={f.invalid || f.formatOnly ? undefined : () => restoreOne(f.path, 1)}>
                  <FileBody file={f} />
                </BaseFile>
              ))}
            </div>
            <More title={tr('其余 {0} 个文件与基准相同', same.length)}>
              <div className="base-same">
                {same.map((n) => (
                  <Badge key={n} kind="mono">
                    {n}
                  </Badge>
                ))}
              </div>
            </More>
          </>
        ) : (
          <Empty icon={IconCheck}>{tr('当前配置与基准完全相同。')}</Empty>
        )}
      </Tile>
    </div>
  );
}

function BaseFile({ name, path, badge, onRestore, busy, children }) {
  return (
    <details className="base-file">
      <summary>
        <IconChevron size={14} />
        <span className="cdiff__name">{name}</span>
        {path && <span className="cdiff__path">{path}</span>}
        {badge}
      </summary>
      <div className="base-file__body">
        <div className="cdiff__file">{children}</div>
        <div className="chg-actions">
          <Button busy={busy} disabled={!onRestore} onClick={onRestore}>{tr('恢复此文件')}</Button>
        </div>
      </div>
    </details>
  );
}
