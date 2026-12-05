// 概览: tiles the user picks from a library, arranged by hand, kept on the router.
//
// The default and saved arrangements live in lib/overview/layout.js. Every tile reads
// from one shared store (lib/overview/sources.js). This file is the page: the tiles in their
// arrangement, and editing it (handles, widths, settings, removal, the library, saving).
import { tr, msg } from '../../i18n/language.js';
import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Glass } from '../../components/Glass.jsx';
import { IconClose, IconGrip, IconPlus, IconSliders } from '../../components/icons.jsx';
import { Button, Empty, Loading, ReadError } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { describeError } from '../../lib/ubus.js';
import { useFeatures } from '../../lib/features.js';
import { spansOf } from '../../lib/overview/catalog.js';
import { add, isDefault, remove, reset, same, setOpts } from '../../lib/overview/layout.js';
import { availability } from '../../lib/overview/hardware.js';
import { rereadLayout, saveLayout, startOverview, useOverviewState } from '../../lib/overview/sources.js';
import { TILES, reasonText } from './registry.js';
import { calm, useArrange } from './arrange.js';
import './overview.css';

const Library = lazy(() => import('./Library.jsx'));
const TileSettings = lazy(() => import('./TileSettings.jsx'));

// One tile failing to draw must not take the page with it.
class Guard extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    const { p } = this.props;
    return (
      <Tile {...p} nohold>
        <p className="tile__note">{tr('这张卡片出错了，刷新页面后再试。')}</p>
      </Tile>
    );
  }
}

function ArrangeBar({ onAdd, onReset, isDefault = true, onCancel, onDone, saving, ready = true }) {
  return createPortal(
    <Glass tier="float" set="pane" className="savebar arrange-bar" role="region" aria-label={tr('编辑概览')}>
      <div className="savebar__row">
        {/* The hint only where the bar has room for it beside four buttons (wider than 1180);
            narrower, the bar is just the buttons, pushed to the right. */}
        <span className="savebar__text arrange-bar__hint">{tr('拖动卡片调整顺序，拖右边缘调整宽度')}</span>
        <Button onClick={onAdd} disabled={!ready || saving}>
          <IconPlus size={15} />
          <span className="arrange-bar__add">{tr('添加卡片')}</span>
        </Button>
        <Button onClick={onReset} disabled={!ready || saving || isDefault} title={tr('恢复默认的卡片顺序和宽度，点“完成”后保存。')}>
          {tr('恢复默认')}
        </Button>
        <Button onClick={onCancel} disabled={saving}>
          {tr('取消')}
        </Button>
        <Button variant="primary" onClick={onDone} busy={saving} disabled={!ready}>
          {tr('完成')}
        </Button>
      </div>
    </Glass>,
    document.body,
  );
}

// `editing` is switched on from the page header (Shell); the page switches it off when done.
export function Overview({ editing = false, onEditing = () => {} }) {
  const features = useFeatures();
  const state = useOverviewState();
  const { toast, confirm } = useFeedback();
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [library, setLibrary] = useState(false);
  const [settings, setSettings] = useState(null);
  const [leaving, setLeaving] = useState(null);
  const [said, setSaid] = useState('');
  const grid = useRef(null);
  const added = useRef(null);
  const saved = state?.layout.saved;
  const layout = editing && draft ? draft : saved;
  const current = useRef(layout);
  current.current = layout;
  const arrange = useArrange(grid, layout, setDraft);

  useEffect(() => {
    let live = true;
    setError(null);
    startOverview(features).catch((e) => live && e?.code !== -1 && setError(e));
    return () => {
      live = false;
    };
  }, [features, attempt]);

  // Editing starts from what is kept; when the router's copy couldn't be read at first, it is read
  // again first, so a save doesn't overwrite a layout this page never saw.
  useEffect(() => {
    setSaid('');
    setLeaving(null);
    if (!editing) {
      setDraft(null);
      setLibrary(false);
      return;
    }
    setDraft(saved || null);
    if (state?.layout.remote === 'failed')
      rereadLayout().then((l) => l && setDraft((d) => (d && saved && same(d, saved) ? l.saved : d)), () => {});
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = Boolean(editing && draft && saved && !same(draft, saved));
  const finish = async (keep) => {
    if (saving) return;
    if (keep && changed) {
      setSaving(true);
      try {
        await saveLayout(draft);
      } catch (e) {
        setSaving(false);
        toast(e?.reason === 'too-large' ? msg('概览的卡片太多，路由器没有保存。移除几张后再试。') : () => describeError(e), 'error');
        return;
      }
      setSaving(false);
    } else if (!keep && changed) arrange.commit(saved);
    onEditing(false);
  };
  const cancel = async () => {
    if (saving) return;
    if (
      changed &&
      !(await confirm({
        title: msg('放弃对概览的修改？'),
        body: msg('卡片的增减、顺序、宽度和设置都会恢复原样。'),
        action: msg('放弃修改'),
        danger: true,
      }))
    )
      return;
    finish(false);
  };
  useEffect(() => {
    if (!editing) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.dialog-layer')) cancel();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  if (!state) {
    return (
      <div className="bento ov">
        <Glass tier="slab" set="pane" className="pane tile tile--wide">
          <div className="tile__empty" role="status">
            {error ? <ReadError error={error} retry={() => setAttempt((n) => n + 1)} /> : <Loading />}
          </div>
        </Glass>
        {editing && <ArrangeBar ready={false} onCancel={() => onEditing(false)} />}
      </div>
    );
  }

  const { caps } = state;
  const announce = (key, next) => {
    const t = next.tiles.find((x) => x.key === key);
    if (!t) return;
    setSaid(tr('{0}：第 {1} 个，共 {2} 个', TILES[t.type].title(), next.tiles.indexOf(t) + 1, next.tiles.length));
  };
  const removeTile = (key, title) => {
    const keys = current.current.tiles.map((t) => t.key);
    const i = keys.indexOf(key);
    const neighbour = keys[i + 1] || keys[i - 1];
    const go = () => {
      setLeaving(null);
      if (neighbour) arrange.focusAfter(neighbour);
      arrange.commit(remove(current.current, key));
      setSaid(tr('已移除{0}', title));
    };
    if (calm()) go();
    else {
      setLeaving(key);
      setTimeout(go, 220);
    }
  };
  const addTile = (type) => {
    const r = add(current.current, type);
    if (!r) return;
    arrange.commit(r.layout);
    added.current ??= r.key;
    setSaid(tr('已添加{0}', TILES[type].title()));
  };
  const closeLibrary = () => {
    setLibrary(false);
    const key = added.current;
    added.current = null;
    if (!key) return;
    requestAnimationFrame(() => {
      const el = grid.current?.querySelector(`[data-id="${key}"]`);
      el?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
      el?.querySelector('.tile__grip')?.focus({ preventScroll: true });
    });
  };
  const openLibrary = () => {
    if (!editing) onEditing(true);
    setLibrary(true);
  };

  const shown = layout.tiles.filter((t) => TILES[t.type]);
  const editingTile = settings && layout.tiles.find((t) => t.key === settings);

  return (
    <div className="bento ov" ref={grid} data-arranging={editing ? '' : undefined}>
      {!shown.length && (
        <Glass tier="slab" set="pane" className="pane tile tile--wide">
          <Empty
            icon={IconPlus}
            actions={
              <Button variant={editing ? 'primary' : undefined} onClick={openLibrary}>
                {tr('添加卡片')}
              </Button>
            }
          >
            {tr('概览里没有卡片')}
          </Empty>
        </Glass>
      )}
      {shown.map((t) => {
        const def = TILES[t.type];
        const title = def.title();
        const avail = availability(caps, t.type);
        const p = { icon: def.icon, title, span: t.span, 'data-id': t.key, 'data-leaving': leaving === t.key ? '' : undefined };
        if (editing) {
          const spans = spansOf(t.type);
          Object.assign(p, {
            onPointerDown: arrange.start,
            bodyProps: { inert: '' },
            lead: (
              <button
                type="button"
                className="tile__icon tile__grip"
                aria-label={tr('移动“{0}”', title)}
                aria-describedby="arrange-hint"
                title={tr('拖动以调整位置')}
                onKeyDown={(e) => {
                  const next = arrange.key(e, t.key);
                  if (next) announce(t.key, next);
                }}
              >
                <IconGrip size={17} />
              </button>
            ),
            edge: spans.length > 1 && (
              <span
                className="tile__resize"
                role="slider"
                tabIndex={0}
                aria-label={tr('“{0}”的宽度', title)}
                aria-valuemin={spans[0]}
                aria-valuemax={spans[spans.length - 1]}
                aria-valuenow={t.span}
                aria-valuetext={tr('宽度 {0}/12', t.span)}
                title={tr('拖动调整宽度')}
                onPointerDown={(e) =>
                  arrange.resize(e, t.key, (span, other) =>
                    setSaid(
                      other
                        ? tr('{0}：宽度 {1}/12；{2}：宽度 {3}/12', title, span, TILES[other.type].title(), other.span)
                        : tr('{0}：宽度 {1}/12', title, span),
                    ),
                  )
                }
                onKeyDown={(e) => arrange.resizeKey(e, t.key, (other) => setSaid(tr('{0}：宽度 {1}/12', TILES[other.type].title(), other.span)))}
              />
            ),
            tools: (
              <div className="arrange-tools">
                {def.settings && (
                  <button type="button" className="icon-btn" onClick={() => setSettings(t.key)} aria-label={tr('设置“{0}”', title)} title={tr('设置')}>
                    <IconSliders size={17} />
                  </button>
                )}
                <button type="button" className="icon-btn" onClick={() => removeTile(t.key, title)} aria-label={tr('移除“{0}”', title)} title={tr('移除')}>
                  <IconClose size={17} />
                </button>
              </div>
            ),
          });
        }
        return (
          <Guard key={t.key} p={p}>
            {avail.ok === false ? (
              <Tile {...p} nohold>
                <p className="tile__note">{reasonText(avail.reason)}</p>
              </Tile>
            ) : (
              <def.Component p={p} tile={t} caps={caps} />
            )}
          </Guard>
        );
      })}
      {editing && (
        <>
          <p id="arrange-hint" className="sr-only">
            {tr('用方向键移动卡片')}
          </p>
          <p className="sr-only" role="status">
            {said}
          </p>
          <ArrangeBar
            onAdd={openLibrary}
            onReset={() => {
              arrange.commit(reset(current.current, state.layout.defaults));
              setSaid(tr('已恢复默认布局'));
            }}
            isDefault={isDefault(layout, state.layout.defaults)}
            onCancel={cancel}
            onDone={() => finish(true)}
            saving={saving}
          />
        </>
      )}
      <Suspense fallback={null}>
        {library && (
          <Library
            layout={layout}
            caps={caps}
            onAdd={addTile}
            onClose={closeLibrary}
          />
        )}
        {editingTile && (
          <TileSettings
            tile={editingTile}
            caps={caps}
            onSave={(opts) => {
              arrange.commit(setOpts(current.current, editingTile.key, opts));
              setSettings(null);
            }}
            onClose={() => setSettings(null)}
          />
        )}
      </Suspense>
    </div>
  );
}
