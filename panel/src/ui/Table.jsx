import { getLanguage, tr } from '../i18n/language.js';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Button, IconButton, More, Select } from './Fields.jsx';
import { Dialog } from './Feedback.jsx';
import { IconDown, IconGrip, IconList, IconMore, IconUp } from '../components/icons.jsx';
import { useMedia, useScrollEdges } from '../lib/hooks.js';

const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// What a column sorts by: its own `sortValue(row)` if it has one, else the row's field of that
// name, else what the cell shows (a column drawn from other fields, like a share of the total,
// has no field of its own; sorting by a missing field would leave every row where it was).
const textOf = (node) =>
  node == null || typeof node === 'boolean'
    ? ''
    : typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : Array.isArray(node)
        ? node.map(textOf).join('')
        : textOf(node.props?.children);
const blank = (v) => v == null || v === '' || v === '—' || (typeof v === 'number' && Number.isNaN(v));
// Numbers as numbers, text as people read it (numeric runs by value); nothing at all goes last,
// whichever way the column is sorted.
function compare(a, b, direction) {
  if (blank(a) || blank(b)) return blank(a) - blank(b);
  if (typeof a === 'number' && typeof b === 'number') return (a - b) * direction;
  return String(a).localeCompare(String(b), getLanguage(), { numeric: true }) * direction;
}

// A row that left (filtered out, deleted) fades where it was, in a copy of the table laid over the
// real one with the same column widths, while the rows that stayed slide up past it.
function ghost(box, snap, row) {
  const g = document.createElement('table');
  g.className = 'dtable dtable__ghost';
  g.toggleAttribute('data-stack', snap.stack);
  g.toggleAttribute('data-scroll', snap.scroll);
  g.setAttribute('aria-hidden', 'true');
  g.inert = true;
  g.style.left = snap.left + 'px';
  g.style.top = snap.top + row.top + 'px';
  g.style.width = snap.width + 'px';
  const cols = document.createElement('colgroup');
  for (const w of snap.cols) {
    const c = document.createElement('col');
    c.style.width = w + 'px';
    cols.append(c);
  }
  const body = document.createElement('tbody');
  body.append(row.el);
  g.append(cols, body);
  box.append(g);
  const a = g.animate(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(-4px) scale(.985)' },
    ],
    { duration: 220, easing: 'ease-out', fill: 'forwards' },
  );
  a.finished.then(
    () => g.remove(),
    () => g.remove(),
  );
}

// Rows change in place instead of jumping: when the list is filtered, sorted, paged or refreshed,
// rows that stay slide from where they were, new ones fade in, gone ones fade out, and the table's
// height eases to the new size so the tile around it doesn't jump either.
function useRowMotion(wrap) {
  const last = useRef(null);
  useLayoutEffect(() => {
    const box = wrap.current;
    const table = box?.querySelector('table:not(.dtable__ghost)');
    if (!table) return;
    const rows = new Map();
    for (const tr of table.tBodies[0].rows) rows.set(tr.dataset.key ?? '\u0000' + tr.className, { el: tr, top: tr.offsetTop });
    const before = last.current;
    const snap = {
      rows,
      stack: table.hasAttribute('data-stack'),
      scroll: table.hasAttribute('data-scroll'),
      height: table.offsetHeight,
      top: table.offsetTop,
      left: table.offsetLeft,
      width: table.offsetWidth,
      cols: [...(table.tHead?.rows[0]?.cells || [])].map((c) => c.getBoundingClientRect().width),
    };
    last.current = snap;
    if (!before || calm() || !box.animate) return;

    const gone = [...before.rows].filter(([k]) => !rows.has(k));
    let added = 0;
    for (const [k] of rows) if (!before.rows.has(k)) added++;
    if (!gone.length && !added && [...rows].every(([k, r]) => before.rows.get(k).top === r.top)) return;
    // A whole new page of rows: one soft fade, not a hundred small ones.
    const wholesale = gone.length > 40 || added > 40;

    let entering = 0,
      order = 0;
    for (const [k, r] of rows) {
      const was = before.rows.get(k);
      r.el.getAnimations().forEach((a) => a.cancel());
      if (was && !wholesale) {
        // A reorder (a sort): each row sets off a beat after the one above its new place, the
        // ones going furthest take a little longer and settle with a slight give, and while rows
        // cross each other they thin out a little, so the passing reads instead of the text piling up.
        const dy = was.top - r.top;
        const i = order++;
        if (Math.abs(dy) > 0.5) {
          const far = Math.min(1, Math.abs(dy) / 260);
          const timing = { duration: 380 + far * 200, delay: Math.min(i, 12) * 14, easing: 'cubic-bezier(.2, .9, .25, 1.04)', fill: 'backwards' };
          r.el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], timing);
          if (far > 0.15) r.el.animate({ opacity: [1, 1 - 0.45 * far, 1], offset: [0, 0.4, 1] }, { ...timing, easing: 'ease-in-out' });
        }
      } else {
        r.el.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: 320,
            delay: wholesale ? 0 : 70 + Math.min(entering++, 10) * 22,
            easing: EASE,
            fill: 'backwards',
          },
        );
      }
    }
    if (!wholesale) for (const [, r] of gone) ghost(box, before, r);

    if (Math.abs(before.height - snap.height) > 1) {
      box.getAnimations().forEach((a) => a.cancel());
      box.animate(
        [
          { height: before.height + 'px', overflowY: 'hidden' },
          { height: snap.height + 'px', overflowY: 'hidden' },
        ],
        { duration: 400, easing: EASE },
      );
    }
  });
}

export function Table({
  columns,
  rows,
  rowKey,
  actions,
  onRowClick,
  disabled,
  onMove,
  stack = false,
  scroll = false,
  cardLead,
  empty = tr('暂无数据'),
  pageSize = 100,
  paginateAt = 200,
}) {
  const [sort, setSort] = useState(null),
    [page, setPage] = useState(0),
    [more, setMore] = useState(null),
    [details, setDetails] = useState(null),
    [drag, setDrag] = useState(null);
  const id = useId();
  const wrap = useRef(null);
  const coarse = useMedia('(pointer: coarse)');
  const small = useMedia('(max-width: 560px)');
  const touchMenu = coarse && small;
  const grip = onMove && !coarse;
  const majors = columns.filter((c) => !c.hideSmall);
  const keep = stack || scroll ? majors : majors.slice(0, 3);
  const minor = (c) => !scroll && !keep.includes(c);
  const lead = keep.find((c) => c.key === cardLead) || keep[0];
  const subs = columns.filter((c) => c.under && minor(c)).sort((a, b) => Number(a.under) - Number(b.under));
  const sortFields = columns.filter((c) => c.sortable);
  const extra = columns.filter((c) => minor(c) && !c.under);
  const showDetails = small && !onRowClick && extra.length > 0;
  const actionsColumn = actions || (coarse && onMove && rows.length > 1) || showDetails;
  const cell = (c, r) => c.render ? c.render(r) : r[c.key];
  const rowName = (r) => String(r[lead?.key] || r.name || r.target || rowKey(r));
  useScrollEdges(wrap);
  useRowMotion(wrap);
  const sortBy = sort && columns.find((c) => c.key === sort.key);
  const sortValue = (r) =>
    sortBy?.sortValue ? sortBy.sortValue(r) : r[sort.key] !== undefined ? r[sort.key] : textOf(cell(sortBy, r));
  const ordered = sortBy
    ? rows
        .map((r) => [r, sortValue(r)])
        .sort((a, b) => compare(a[1], b[1], sort.direction))
        .map(([r]) => r)
    : rows;
  const paged = rows.length > paginateAt;
  const pages = paged ? Math.ceil(rows.length / pageSize) : 1,
    at = Math.min(page, pages - 1);
  const visible = paged ? ordered.slice(at * pageSize, (at + 1) * pageSize) : ordered;
  const changeSort = (key) => {
    setPage(0);
    setSort((s) => ({ key, direction: s?.key === key ? -s.direction : 1 }));
  };
  function move(row, offset) {
    const target = rows.findIndex((r) => rowKey(r) === rowKey(row)) + offset;
    if (target >= 0 && target < rows.length) {
      setSort(null);
      onMove(row, target);
    }
  }
  function rowActions(row) {
    const buttons = actions?.(row) || [];
    const inline = touchMenu ? buttons.filter((b) => b.primary).slice(0, 1)
      : buttons.length > 3 ? buttons.slice(0, 2) : buttons;
    const menu = buttons.filter((b) => !inline.includes(b));
    if (coarse && onMove) {
      const i = rows.indexOf(row);
      if (i > 0) menu.push({ label: tr('上移'), icon: IconUp, onClick: () => move(row, -1) });
      if (i < rows.length - 1) menu.push({ label: tr('下移'), icon: IconDown, onClick: () => move(row, 1) });
    }
    // After the row's own actions and moves, so moving items stay together.
    if (showDetails) menu.push({ label: tr('详细信息'), icon: IconList, onClick: () => setDetails(rowKey(row)) });
    return { inline, menu: touchMenu ? menu.sort((a, b) => Number(!!a.danger) - Number(!!b.danger)) : menu };
  }
  const selected = more == null ? null : rows.find((r) => rowKey(r) === more);
  const detailRow = details == null ? null : rows.find((r) => rowKey(r) === details);
  const classes = (col) =>
    [col.mono && 'mono', col.num && 'num', minor(col) && 'dtable__minor', col === lead && 'dtable__lead'].filter(Boolean).join(' ');
  return (
    <>
      <div ref={wrap} className="dtable-wrap">
        <table className="dtable" data-stack={stack ? '' : undefined} data-scroll={scroll ? '' : undefined}>
          <thead>
            <tr>
              {grip && (
                <th scope="col" className="dtable__grip">
                  <span className="sr-only">{tr('顺序')}</span>
                </th>
              )}
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={classes(c)}
                  aria-sort={
                    c.sortable
                      ? sort?.key === c.key
                        ? sort.direction === 1
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                      : undefined
                  }
                >
                  {c.sortable ? (
                    <button className="th-sort" onClick={() => changeSort(c.key)}>
                      {c.title}
                    </button>
                  ) : (
                    c.title
                  )}
                </th>
              ))}
              {actionsColumn && (
                <th scope="col" className="dtable__acts">
                  <span className="sr-only">{tr('操作')}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const key = rowKey(r),
                { inline, menu } = rowActions(r);
              const run = (b) => {
                setMore(null);
                b.onClick(r);
              };
              return (
                <tr
                  key={key}
                  data-key={key}
                  data-clickable={onRowClick ? '' : undefined}
                  data-disabled={disabled?.(r) ? '' : undefined}
                  tabIndex={onRowClick || onMove ? 0 : undefined}
                  onKeyDown={(e) => {
                    if (onMove && e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault();
                      move(r, e.key === 'ArrowUp' ? -1 : 1);
                    } else if (onRowClick && e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) {
                      e.preventDefault();
                      onRowClick(r);
                    }
                  }}
                  onClick={(e) => {
                    if (!e.target.closest('button,input,a,select,label,summary')) onRowClick?.(r);
                  }}
                  onDragOver={(e) => {
                    if (onMove && drag !== null) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (onMove && drag !== null) {
                      const from = rows.find((x) => rowKey(x) === drag);
                      if (from) onMove(from, rows.indexOf(r));
                    }
                    setDrag(null);
                  }}
                >
                  {grip && (
                    <td className="dtable__grip">
                      <button
                        type="button"
                        className="icon-btn grip"
                        draggable
                        title={tr('拖动排序，或按 Alt 加上下方向键')}
                        aria-label={tr('调整顺序')}
                        onDragStart={(e) => {
                          setDrag(key);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(key));
                        }}
                        onDragEnd={() => setDrag(null)}
                      >
                        <IconGrip size={15} />
                      </button>
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} className={classes(c)} data-label={typeof c.title === 'string' ? c.title : ''}>
                      {cell(c, r)}
                      {small && c === lead && subs.length > 0 && <div className="dtable__sub">
                        {subs.map((s) => <span className={s.mono ? 'mono' : undefined} key={s.key}>{cell(s, r)}</span>)}
                      </div>}
                    </td>
                  ))}
                  {actionsColumn && (
                    <td className="dtable__acts">
                      <div className="row-acts">
                        {inline.map((b) => (
                          <IconButton
                            key={b.label}
                            icon={b.icon}
                            label={b.label}
                            danger={b.danger}
                            disabled={b.disabled}
                            onClick={() => run(b)}
                          />
                        ))}
                        {menu.length > 0 && (
                          <IconButton
                            icon={IconMore}
                            label={tr('更多操作')}
                            aria-haspopup="dialog"
                            aria-controls={id}
                            onClick={() => setMore(key)}
                          />
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
            {!rows.length && (
              <tr className="dtable__empty">
                <td colSpan={columns.length + Number(!!actionsColumn) + Number(!!grip)}>{empty}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {small && (stack || sortFields.some(minor)) && rows.length > 1 && sortFields.length > 0 &&
        <More title={tr('排序')}>
          <div className="toolbar table-sort">
            <Select aria-label={tr('排序')} value={sort?.key ?? ''} options={[[ '', tr('默认顺序') ], ...sortFields.map(c => [c.key, c.title])]}
              onChange={key => { setPage(0); setSort(key ? { key, direction: 1 } : null); }} />
            {sort && <Button onClick={() => changeSort(sort.key)}>{sort.direction === 1 ? tr('升序') : tr('降序')}</Button>}
          </div>
        </More>}
      {paged && (
        <nav className="pager" aria-label={tr('表格分页')}>
          <Button disabled={!at} onClick={() => setPage(at - 1)}>
            {tr('上一页')}
          </Button>
          <span>
            {tr('第 {0} / {1} 页', at + 1, pages)}
          </span>
          <Button disabled={at + 1 === pages} onClick={() => setPage(at + 1)}>
            {tr('下一页')}
          </Button>
        </nav>
      )}
      {selected && (
        <Dialog title={touchMenu ? rowName(selected) : tr('更多操作')} tier="float" compact actionSheet={touchMenu}
          onClose={() => setMore(null)} footer={touchMenu && <Button onClick={() => setMore(null)}>{tr('取消')}</Button>}>
          <div id={id} className={touchMenu ? 'action-list' : 'toolbar'}>
            {rowActions(selected).menu.map((b) => (
                <Button
                  key={b.label}
                  variant={b.danger ? 'danger' : undefined}
                  disabled={b.disabled}
                  onClick={() => {
                    setMore(null);
                    b.onClick(selected);
                  }}
                >
                  {touchMenu && b.icon && <b.icon size={20} />}{b.label}
                </Button>
              ))}
          </div>
        </Dialog>
      )}
      {small && detailRow && <Dialog title={rowName(detailRow)} compact onClose={() => setDetails(null)}>
        <dl className="row-details">{extra.map((c) => <div key={c.key}><dt>{c.title}</dt><dd>{cell(c, detailRow)}</dd></div>)}</dl>
      </Dialog>}
    </>
  );
}
