import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  IconBox, IconChevron, IconClose, IconColumns, IconCopy, IconCpu, IconDisk, IconDownload, IconFile, IconFileCode,
  IconFileText, IconFileZip, IconFolder, IconGrid, IconImage, IconKey, IconLink, IconPen, IconRows, IconServer,
  IconSliders, IconTrash, IconUp, IconUpload,
} from '../../components/icons.jsx';
import { getLanguage, msg, tr, MessageError } from '../../i18n/language.js';
import {
  crumbs, isCritical, isLink, joinPath, KINDS, kindOf, noteOf, parentOf, permissions, resolvePath, within,
} from '../../lib/fileKinds.js';
import { download, list, removeFile, stat, upload } from '../../lib/fs.js';
import { bytes } from '../../lib/format.js';
import { useStored } from '../../lib/hooks.js';
import { describeError } from '../../lib/ubus.js';
import { Button, Empty, FormRow, IconButton, Input, Loading, ReadError, Segmented } from '../../ui/Fields.jsx';
import { Dialog, useFeedback } from '../../ui/Feedback.jsx';
import { Table } from '../../ui/Table.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { Refresh, saveBlob, useAction, useResource } from '../PageTools.jsx';
import { UploadField } from './Files.jsx';
import './fileBrowser.css';

// A folder on the router, seen three ways (a list, Finder-style columns, or icons), with an
// address bar that takes a typed path. Files are picked first and act from the bar that opens
// under the list (or the last column); a double-click downloads at once.

const GLYPHS = {
  folder: IconFolder, link: IconLink, config: IconSliders, code: IconFileCode, text: IconFileText, zip: IconFileZip,
  package: IconBox, image: IconImage, key: IconKey, file: IconFile, disk: IconDisk, device: IconCpu,
};
const TAG_HUES = { 内存: 172, 虚拟: 300 };
const VIEWS = ['list', 'columns', 'grid'];
const VIEW_ICONS = { list: [IconRows, '列表'], columns: [IconColumns, '分栏'], grid: [IconGrid, '图标'] };

function shape(dir, raw) {
  return raw
    .filter((e) => e.name !== '.' && e.name !== '..')
    .map((e) => {
      const path = joinPath(dir, e.name);
      const [note, tag] = noteOf(path);
      return { ...e, path, note, tag, kind: kindOf(e, path), folder: e.type === 'directory', hidden: e.name.startsWith('.') };
    })
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
// Long names wrap after a dot, dash or underscore before they wrap anywhere.
const breakable = (name) =>
  name.split(/(?<=[._-])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
const describe = (e) => tr(e.note || KINDS[e.kind]?.label || '文件');

function when(mtime) {
  if (!mtime) return '—';
  const d = new Date(mtime * 1000),
    now = new Date(),
    lang = getLanguage();
  const time = d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.toDateString() === now.toDateString()) return tr('今天 {0}', time);
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString(lang, { month: 'short', day: 'numeric' }) + ' ' + time;
  return d.toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' });
}

// The router is usually reached over plain http, where the clipboard API is missing.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    /* not a secure page: fall back */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

function Glyph({ entry, size = 'md' }) {
  const kind = KINDS[entry.kind] ?? KINDS.file;
  const Icon = GLYPHS[kind.glyph];
  return (
    <span
      className="fb-glyph"
      data-size={size}
      data-neutral={kind.hue == null ? '' : undefined}
      style={kind.hue == null ? undefined : { '--h': kind.hue }}
      aria-hidden="true"
    >
      <Icon size={size === 'lg' ? 26 : size === 'sm' ? 15 : 18} />
    </span>
  );
}
const Tag = ({ name }) =>
  name ? (
    <span className="fb-tag" data-neutral={TAG_HUES[name] ? undefined : ''} style={{ '--h': TAG_HUES[name] }}>
      {tr(name)}
    </span>
  ) : null;

function EntryName({ entry, picked }) {
  return (
    <span className="fb-name" data-picked={picked ? '' : undefined} data-hidden={entry.hidden ? '' : undefined}>
      <Glyph entry={entry} />
      <span className="fb-name__text">
        <span className="fb-name__title">
          <span className="fb-name__label">{entry.name}</span>
          <Tag name={entry.tag} />
        </span>
        <span className="fb-name__note">{describe(entry)}</span>
      </span>
    </span>
  );
}

// The location: a trail of folders to click, which turns into a text field (click the blank
// part, the pen, or press Enter on it) that completes names from the router as you type.
function AddressBar({ path, root, onPick, onGo }) {
  const [draft, setDraft] = useState(null),
    [typed, setTyped] = useState(false),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false),
    [hints, setHints] = useState({ items: [], at: -1, base: '' });
  const input = useRef(null),
    trail = useRef(null),
    box = useRef(null),
    cache = useRef(new Map());
  const listId = useId();
  const editing = draft !== null;

  useLayoutEffect(() => {
    const el = trail.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [path, editing]);
  useLayoutEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);

  // Suggestions: the entries of the folder named before the last slash that start with what
  // follows it. Hidden ones only once a dot is typed.
  useEffect(() => {
    if (draft == null || !typed) return setHints({ items: [], at: -1, base: '' });
    const cut = draft.lastIndexOf('/');
    const base = draft.slice(0, cut + 1),
      partial = draft.slice(cut + 1);
    const dir = base ? resolvePath(base, path) : path;
    if (!within(dir, root)) return setHints({ items: [], at: -1, base });
    let live = true;
    if (!cache.current.has(dir)) cache.current.set(dir, list(dir).then((raw) => shape(dir, raw)).catch(() => []));
    cache.current.get(dir).then((entries) => {
      if (!live) return;
      const lower = partial.toLowerCase();
      const items = entries
        .filter((e) => e.name.toLowerCase().startsWith(lower) && (!e.hidden || partial.startsWith('.')))
        // A file already typed out in full needs no suggestion of itself.
        .filter((e) => e.folder || e.name !== partial)
        .slice(0, 8);
      setHints({ items, at: -1, base });
    });
    return () => {
      live = false;
    };
  }, [draft, typed, path, root]);

  const begin = () => {
    cache.current.clear();
    setError(null);
    setTyped(false);
    setDraft(path);
  };
  const cancel = () => {
    setDraft(null);
    setError(null);
  };
  const change = (v) => {
    setDraft(v);
    setTyped(true);
    setError(null);
  };
  const accept = (item) => change(hints.base + item.name + (item.folder ? '/' : ''));
  const complete = () => {
    const { items, at, base } = hints;
    if (at >= 0 || items.length === 1) return accept(items[Math.max(at, 0)]);
    let prefix = items[0].name;
    for (const { name } of items) while (!name.startsWith(prefix)) prefix = prefix.slice(0, -1);
    if (prefix.length > draft.length - base.length) change(base + prefix);
  };
  const submit = async () => {
    const target = resolvePath(draft, path);
    if (!target) return cancel();
    if (!within(target, root)) return setError(tr('这里只能查看 {0} 之内的文件', root));
    setBusy(true);
    const problem = await onGo(target);
    setBusy(false);
    if (problem) setError(problem);
    else cancel();
  };
  const keys = (e) => {
    const { items, at } = hints;
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      setHints((h) => ({ ...h, at: (h.at + 1) % items.length }));
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      setHints((h) => ({ ...h, at: h.at <= 0 ? items.length - 1 : h.at - 1 }));
    } else if (e.key === 'Tab' && items.length && !e.shiftKey) {
      e.preventDefault();
      complete();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (at >= 0) accept(items[at]);
      else if (!busy) submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (items.length) setHints((h) => ({ ...h, items: [] }));
      else cancel();
    }
  };
  const trailItems = crumbs(path, root);
  const open = hints.items.length > 0;
  return (
    <div className="fb-addr-wrap" ref={box}>
      <div
        className="fb-addr"
        data-editing={editing ? '' : undefined}
        data-error={error ? '' : undefined}
        data-busy={busy ? '' : undefined}
      >
        {editing ? (
          <input
            ref={input}
            className="fb-addr__input"
            value={draft}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            role="combobox"
            aria-label={tr('位置')}
            aria-invalid={error ? true : undefined}
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={hints.at >= 0 ? listId + '-' + hints.at : undefined}
            onChange={(e) => change(e.target.value)}
            onKeyDown={keys}
            onBlur={(e) => {
              if (!busy && !box.current?.contains(e.relatedTarget)) cancel();
            }}
          />
        ) : (
          <>
            <nav className="fb-crumbs" ref={trail} aria-label={tr('位置')}>
              {trailItems.map((c, i) => (
                <Fragment key={c.path}>
                  {i > 0 && <IconChevron size={13} className="fb-crumbs__sep" />}
                  <button
                    type="button"
                    className="fb-crumb"
                    data-home={c.home ? '' : undefined}
                    aria-current={i === trailItems.length - 1 ? 'location' : undefined}
                    onClick={() => onPick(c.path)}
                  >
                    {c.home && <IconServer size={15} />}
                    {!c.home || root !== '/' ? (
                      c.name
                    ) : (
                      <span className={trailItems.length > 1 ? 'sr-only' : undefined}>{tr('根目录')}</span>
                    )}
                  </button>
                </Fragment>
              ))}
            </nav>
            <button type="button" className="fb-addr__fill" tabIndex={-1} onClick={begin}>
              <span>{tr('输入路径')}</span>
            </button>
            <IconButton icon={IconPen} label={tr('输入路径')} onClick={begin} />
          </>
        )}
      </div>
      {error && (
        <p className="fb-addr__error" role="alert">
          {error}
        </p>
      )}
      {editing && open && (
        <ul className="fb-hints" id={listId} role="listbox" aria-label={tr('匹配的文件')}>
          {hints.items.map((item, i) => (
            <li
              key={item.name}
              id={listId + '-' + i}
              role="option"
              aria-selected={i === hints.at}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => accept(item)}
            >
              <Glyph entry={item} size="sm" />
              <span className="fb-hints__name">
                <b>{item.name.slice(0, draft.length - hints.base.length)}</b>
                {item.name.slice(draft.length - hints.base.length)}
              </span>
              <span className="fb-hints__note">{describe(item)}</span>
            </li>
          ))}
          <li className="fb-hints__keys" aria-hidden="true">
            {tr('Tab 补全 · ↑↓ 选择 · Enter 前往')}
          </li>
        </ul>
      )}
    </div>
  );
}
function Inspector({ entry, layout, busy, onSave, onCopy, onDelete, onClose }) {
  const kind = KINDS[entry.kind] ?? KINDS.file;
  const file = entry.type === 'file' || entry.resolved === 'file';
  const facts = [
    tr(kind.label),
    entry.type === 'file' && bytes(entry.size),
    permissions(entry.mode),
    entry.mtime && when(entry.mtime),
  ].filter(Boolean);
  return (
    <section className="fb-inspect" data-layout={layout} aria-label={tr('已选文件')}>
      <Glyph entry={entry} size="lg" />
      <div className="fb-inspect__text">
        <strong className="fb-inspect__name">{entry.name}</strong>
        <span className="fb-inspect__facts">{facts.join(' · ')}</span>
        {entry.note && <span className="fb-inspect__note">{tr(entry.note)}</span>}
        {layout === 'column' && <span className="fb-inspect__path mono">{entry.path}</span>}
        {!file && <span className="fb-inspect__note">{tr('这个条目不能下载。')}</span>}
      </div>
      <div className="fb-inspect__acts">
        {file && (
          <Button variant="primary" disabled={busy} onClick={() => onSave(entry)}>
            <IconDownload size={15} />
            {tr('下载')}
          </Button>
        )}
        <IconButton icon={IconCopy} label={tr('复制路径')} onClick={() => onCopy(entry)} />
        <IconButton icon={IconTrash} label={tr('删除')} danger disabled={busy} onClick={() => onDelete(entry)} />
        {onClose && <IconButton icon={IconClose} label={tr('取消选择')} onClick={onClose} />}
      </div>
    </section>
  );
}

function ListView({ entries, picked, busy, onOpen, onSave, onCopy, onDelete }) {
  return (
    <div
      className="fb-list"
      onDoubleClick={(e) => {
        const key = e.target.closest('tr[data-key]')?.dataset.key;
        const entry = entries.find((x) => x.name === key);
        if (entry?.type === 'file') onSave(entry);
      }}
    >
      <Table
        columns={[
          {
            key: 'name',
            title: tr('名称'),
            sortable: true,
            sortValue: (r) => r.name,
            render: (r) => <EntryName entry={r} picked={r.path === picked} />,
          },
          {
            key: 'size',
            title: tr('大小'),
            sortable: true,
            num: true,
            sortValue: (r) => (r.type === 'file' ? r.size : null),
            render: (r) => (r.type === 'file' ? bytes(r.size) : '—'),
          },
          {
            key: 'mtime',
            title: tr('修改时间'),
            sortable: true,
            hideSmall: true,
            sortValue: (r) => r.mtime ?? null,
            render: (r) => when(r.mtime),
          },
        ]}
        rows={entries}
        rowKey={(r) => r.name}
        onRowClick={onOpen}
        actions={(r) => [
          ...(r.type === 'file' ? [{ label: tr('下载'), icon: IconDownload, disabled: busy, onClick: () => onSave(r) }] : []),
          { label: tr('复制路径'), icon: IconCopy, onClick: () => onCopy(r) },
          { label: tr('删除'), icon: IconTrash, danger: true, disabled: busy, onClick: () => onDelete(r) },
        ]}
      />
    </div>
  );
}

function GridView({ entries, picked, onOpen, onSave }) {
  return (
    <ul className="fb-grid">
      {entries.map((e) => (
        <li key={e.name}>
          <button
            type="button"
            className="fb-cell"
            data-picked={e.path === picked ? '' : undefined}
            data-hidden={e.hidden ? '' : undefined}
            title={e.note ? e.name + ' · ' + tr(e.note) : e.name}
            onClick={() => onOpen(e)}
            onDoubleClick={() => e.type === 'file' && onSave(e)}
          >
            <Glyph entry={e} size="lg" />
            <span className="fb-cell__name">{breakable(e.name)}</span>
            <span className="fb-cell__meta">
              {e.tag ? tr(e.tag) : e.type === 'file' ? bytes(e.size) : tr(KINDS[e.kind]?.label || '文件')}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Column({ dir, trail, picked, epoch, onOpen, onSave }) {
  const res = useResource('column/' + dir, () => list(dir));
  const entries = useMemo(() => (res.data ? shape(dir, res.data) : null), [res.data, dir]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else res.refresh();
  }, [epoch]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fb-col" role="group" aria-label={dir}>
      {res.error ? (
        <p className="fb-col__msg">{describeError(res.error)}</p>
      ) : !entries ? (
        <p className="fb-col__msg">{tr('正在读取…')}</p>
      ) : !entries.length ? (
        <p className="fb-col__msg">{tr('空文件夹')}</p>
      ) : (
        <ul>
          {entries.map((e) => (
            <li key={e.name}>
              <button
                type="button"
                className="fb-item"
                data-trail={e.path === trail ? '' : undefined}
                data-picked={e.path === picked ? '' : undefined}
                data-hidden={e.hidden ? '' : undefined}
                title={e.note ? tr(e.note) : undefined}
                onClick={() => onOpen(e)}
                onDoubleClick={() => e.type === 'file' && onSave(e)}
              >
                <Glyph entry={e} size="sm" />
                <span className="fb-item__name">{e.name}</span>
                {e.folder && <IconChevron size={13} className="fb-item__more" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ColumnsView({ chain, picked, epoch, inspector, onOpen, onSave }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
  }, [chain.length, !!inspector]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fb-cols" ref={box}>
      {chain.map((dir, i) => (
        <Column key={dir} dir={dir} trail={chain[i + 1]} picked={picked} epoch={epoch} onOpen={onOpen} onSave={onSave} />
      ))}
      {inspector && <div className="fb-col fb-col--info">{inspector}</div>}
    </div>
  );
}

function UploadDialog({ file, dir, onClose, onDone }) {
  const [name, setName] = useState(file.name),
    [error, setError] = useState(null),
    [progress, setProgress] = useState(null);
  const { confirm } = useFeedback();
  const action = useAction();
  const send = () =>
    action.run(async () => {
      const clean = name.trim();
      if (!clean || clean === '.' || clean === '..' || /[/\0]/.test(clean)) {
        setError(tr('填写不含斜杠的文件名。'));
        return;
      }
      const dest = joinPath(dir, clean);
      const old = (await list(dir)).find((entry) => entry.name === clean);
      if (old && old.type !== 'file') throw new MessageError('该名称已由目录或特殊文件占用。');
      if (old && !(await confirm({ title: msg('覆盖已有文件？'), body: dest, action: msg('覆盖'), danger: true })))
        return;
      setProgress(0);
      try {
        const mode = old?.mode ? (old.mode & 0o777).toString(8).padStart(4, '0') : '0600';
        const result = await upload(dest, file, { mode, onProgress: setProgress });
        if (result.size !== file.size) throw new MessageError('上传文件大小不一致。');
      } finally {
        setProgress(null);
      }
      onDone(dest, clean);
    });
  const sending = progress != null;
  return (
    <Dialog
      title={tr('上传文件')}
      onClose={sending ? undefined : onClose}
      footer={
        <>
          <Button disabled={action.busy} onClick={onClose}>
            {tr('取消')}
          </Button>
          <Button variant="primary" busy={action.busy} onClick={send}>
            {sending ? tr('正在上传 {0}%', Math.round(progress * 100)) : tr('上传')}
          </Button>
        </>
      }
    >
      <div className="fb-upload">
        <div className="fb-upload__file">
          <Glyph entry={{ kind: kindOf({ name: file.name, type: 'file' }, joinPath(dir, file.name)) }} size="lg" />
          <div>
            <strong>{file.name}</strong>
            <span>
              {bytes(file.size)} · {tr('上传到 {0}', dir)}
            </span>
          </div>
        </div>
        <FormRow label={tr('保存为')} error={error} stack>
          <Input
            mono
            wide
            value={name}
            onChange={(v) => {
              setName(v);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') send();
            }}
          />
        </FormRow>
        {sending && (
          <div className="fb-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <i style={{ width: progress * 100 + '%' }} />
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function DirectoryBrowser({ page, root = '/', title = '文件浏览器' }) {
  const [path, setPath] = useState(root),
    [picked, setPicked] = useState(null),
    [epoch, setEpoch] = useState(0),
    [pending, setPending] = useState(null),
    [over, setOver] = useState(false),
    [last, setLast] = useState(null);
  const [view, setView] = useStored('panel.files.view', () => 'list', (v) => VIEWS.includes(v));
  const { confirm, toast } = useFeedback();
  const action = useAction();
  const state = useResource('directory/' + path, () => list(path));
  const entries = useMemo(() => (state.data ? shape(path, state.data) : null), [state.data, path]);
  useEffect(() => {
    if (entries) setLast(entries);
  }, [entries]);
  // While the next folder reads, the last one stays (dimmed) instead of the card collapsing.
  const shown = entries ?? (state.error ? null : last);
  const stale = !entries && !!shown;
  const pickedEntry = picked && shown?.find((e) => e.path === picked.path);
  const chosen = pickedEntry && { ...pickedEntry, resolved: picked.resolved };
  const drag = useRef(0);

  const go = (dest, pick = null) => {
    setPath(dest);
    setPicked(pick);
  };
  const reload = () => {
    state.refresh();
    setEpoch((n) => n + 1);
  };
  const goTo = async (target) => {
    if (target === path) {
      reload();
      return null;
    }
    try {
      await list(target);
      go(target);
      return null;
    } catch (error) {
      if (error?.code === 6) return tr('没有权限查看这个位置。');
      try {
        const s = await stat(target);
        if (s.type !== 'directory') {
          go(parentOf(target), { path: target, resolved: s.type });
          return null;
        }
      } catch {
        /* not there either */
      }
      return tr('找不到 {0}', target);
    }
  };
  const open = (entry) =>
    action.run(async () => {
      if (entry.folder) return go(entry.path);
      let resolved = entry.type;
      if (isLink(entry.type)) {
        try {
          resolved = (await stat(entry.path)).type;
        } catch {
          resolved = null; // a link to nothing
        }
        if (resolved === 'directory') return go(entry.path);
      }
      setPicked({ path: entry.path, resolved });
    });
  const save = (entry) => action.run(async () => saveBlob(await download(entry.path, entry.name), entry.name));
  const copy = async (entry) => {
    await copyText(entry.path);
    toast(msg('已复制 {0}', entry.path), 'success');
  };
  const remove = (entry) =>
    action.run(async () => {
      const critical = isCritical(entry.path);
      const ok = await confirm({
        title: critical
          ? msg('删除系统文件 {0}？', entry.path)
          : msg(entry.folder ? '删除目录及全部内容？' : '删除文件？'),
        body: critical ? msg('删除后路由器可能无法启动，或无法再登录。') : entry.path,
        action: msg('删除'),
        danger: true,
      });
      if (!ok) return;
      await removeFile(entry.path);
      if (picked?.path === entry.path) setPicked(null);
      reload();
    });
  const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

  const actions = { busy: action.busy, onSave: save, onCopy: copy, onDelete: remove };
  let body;
  if (view === 'columns') {
    body = (
      <ColumnsView
        chain={crumbs(path, root).map((c) => c.path)}
        picked={picked?.path}
        epoch={epoch}
        onOpen={open}
        onSave={save}
        inspector={chosen && <Inspector entry={chosen} layout="column" {...actions} />}
      />
    );
  } else if (state.error && !entries) {
    body = (
      <div className="fb-error">
        <ReadError error={state.error} retry={state.refresh} />
        {path !== root && <Button onClick={() => go(parentOf(path))}>{tr('返回上一级')}</Button>}
      </div>
    );
  } else if (!shown) body = <Loading />;
  else if (!shown.length)
    body = <Empty icon={IconFolder}>{tr('这个文件夹是空的。把文件拖到这里就能上传。')}</Empty>;
  else
    body =
      view === 'grid' ? (
        <GridView entries={shown} picked={picked?.path} onOpen={open} onSave={save} />
      ) : (
        <ListView entries={shown} picked={picked?.path} onOpen={open} {...actions} />
      );

  return (
    <Tile
      icon={page.icon}
      title={tr(title)}
      side={
        <div className="fb-side">
          <Segmented
            className="segmented fb-views"
            label={tr('显示方式')}
            value={view}
            onChange={setView}
            options={VIEWS.map((v) => {
              const [Icon, name] = VIEW_ICONS[v];
              return [
                v,
                <span className="fb-views__opt" title={tr(name)} key={v}>
                  <Icon size={16} />
                  <span className="sr-only">{tr(name)}</span>
                </span>,
              ];
            })}
          />
          <Refresh resource={{ ...state, refresh: reload }} />
        </div>
      }
    >
      <div
        className="fb"
        data-view={view}
        data-stale={stale ? '' : undefined}
        aria-busy={stale || undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && picked) setPicked(null);
        }}
        onDragEnter={(e) => {
          if (!files(e)) return;
          e.preventDefault();
          drag.current += 1;
          setOver(true);
        }}
        onDragOver={(e) => {
          if (files(e)) e.preventDefault();
        }}
        onDragLeave={(e) => {
          if (!files(e)) return;
          drag.current -= 1;
          if (drag.current <= 0) {
            drag.current = 0;
            setOver(false);
          }
        }}
        onDrop={(e) => {
          if (!files(e)) return;
          e.preventDefault();
          drag.current = 0;
          setOver(false);
          if (e.dataTransfer.files[0]) setPending(e.dataTransfer.files[0]);
        }}
      >
        <div className="fb-bar">
          <IconButton
            icon={IconUp}
            label={tr('上一级目录')}
            disabled={path === root}
            onClick={() => go(parentOf(path))}
          />
          <AddressBar path={path} root={root} onPick={(p) => go(p)} onGo={goTo} />
          <UploadField label={tr('上传')} onFile={setPending} disabled={!shown && view !== 'columns'} />
        </div>
        <div className="fb-view">{body}</div>
        {view !== 'columns' && chosen && (
          <Inspector entry={chosen} layout="bar" {...actions} onClose={() => setPicked(null)} />
        )}
        {over && (
          <div className="fb-drop" aria-hidden="true">
            <IconUpload size={28} />
            <span>{tr('松开即可上传到 {0}', path)}</span>
          </div>
        )}
      </div>
      {pending && (
        <UploadDialog
          file={pending}
          dir={path}
          onClose={() => setPending(null)}
          onDone={(dest, name) => {
            setPending(null);
            toast(msg('已上传 {0}', name), 'success');
            reload();
            setPicked({ path: dest, resolved: 'file' });
          }}
        />
      )}
    </Tile>
  );
}

export default function FileBrowser({ page }) {
  return (
    <div className="bento">
      <DirectoryBrowser page={page} />
    </div>
  );
}
