import { tr } from '../i18n/language.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconRefresh } from '../components/icons.jsx';
import { describeError } from '../lib/ubus.js';
import { GuardDismissed } from '../lib/serviceGuard.js';
import { IconButton, Input, Loading, ReadError } from '../ui/Fields.jsx';
import { useFeedback } from '../ui/Feedback.jsx';
import { Table } from '../ui/Table.jsx';

// Loads are serialized per resource. Changing the resource discards late replies from the previous one.
export function useResource(key, fetchData, interval = 0) {
  const latest = useRef(fetchData);
  latest.current = fetchData;
  const [state, setState] = useState({ key: null });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let live = true,
      busy = false,
      timer;
    async function load() {
      if (!live || busy || document.hidden) return;
      busy = true;
      clearTimeout(timer);
      setState((s) => ({ ...(s.key === key ? s : {}), key, busy: true }));
      try {
        const data = await latest.current();
        if (live) setState({ key, data, busy: false });
      } catch (error) {
        if (live) setState((s) => ({ ...s, key, error, busy: false }));
      } finally {
        busy = false;
        if (live && interval && !document.hidden) timer = setTimeout(load, interval);
      }
    }
    const visible = () => {
      clearTimeout(timer);
      if (!document.hidden) load();
    };
    load();
    document.addEventListener('visibilitychange', visible);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [key, version, interval]);
  return { ...(state.key === key ? state : { busy: true }), refresh };
}
export function useAction() {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const run = async (operation, done) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      const result = await operation();
      if (done) toast(done, 'success');
      return result;
    } catch (error) {
      if (!(error instanceof GuardDismissed)) toast(() => describeError(error), 'error');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  return { busy, run };
}
// A refresh the user asked for: while it reads, the tile's content dims a little and comes back
// when the reply is in (styles: .tile:has(.tile__side [data-refreshing])). Background polling
// doesn't mark it, so polled tiles never pulse.
export function Refresh({ resource }) {
  const [asked, setAsked] = useState(false);
  const busy = resource.busy || resource.reading;
  const seen = useRef(false);
  useEffect(() => {
    if (!asked) return;
    if (busy) seen.current = true;
    else if (seen.current) {
      seen.current = false;
      setAsked(false);
    }
  }, [asked, busy]);
  return (
    <IconButton
      icon={IconRefresh}
      label={tr('刷新')}
      busy={busy}
      data-refreshing={asked ? '' : undefined}
      onClick={() => {
        setAsked(true);
        (resource.refresh ?? resource.reload)();
      }}
    />
  );
}
export function Resource({ resource, children }) {
  if (resource.error)
    return <ReadError error={resource.error} retry={resource.refresh ?? resource.reload} />;
  if (resource.data == null) return <Loading />;
  return children(resource.data);
}
export const Search = ({ value, onChange, label = tr('搜索') }) => (
  <Input type="search" aria-label={label} placeholder={label} value={value} onChange={onChange} />
);
export const values = (value) =>
  Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
export const textValue = (value) => values(value).join(tr('、'));
export function columns(pairs) {
  return pairs.map(([key, title, extra]) => ({
    key,
    title: tr(title),
    sortable: true,
    render: (row) => textValue(row[key]) || '—',
    ...extra,
  }));
}
export function DataTable({ rows, cols, query = '', ...props }) {
  const filtered = query.trim().toLowerCase();
  return (
    <Table
      columns={columns(cols)}
      rows={
        filtered
          ? rows.filter((row) =>
              Object.values(row).some((value) => textValue(value).toLowerCase().includes(filtered)),
            )
          : rows
      }
      rowKey={(row) => row.id}
      empty={filtered ? tr('没有匹配项') : tr('暂无数据')}
      {...props}
    />
  );
}
export function saveBlob(data, name) {
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
