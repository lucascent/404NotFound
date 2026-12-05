import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { tr } from '../i18n/language.js';
import { Glass } from '../components/Glass.jsx';
import { NavPill } from '../components/NavPill.jsx';
import { IconSearch } from '../components/icons.jsx';
import { Mirror, useMirrorInput } from '../components/controls.jsx';
import { calm, closeInto, openFrom, reachable, reflow, snapshot, stopFlight } from './searchMotion.js';

// The settings search: a field in the page header, and ⌘K / Ctrl+K (or /) from anywhere in the
// panel. It finds pages, tabs and the settings on them (searchIndex.js) and opens the one chosen,
// pointing at the row when it is a setting. How it moves: searchMotion.js.
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const shortcut = mac ? '⌘K' : 'Ctrl K';
// Kept once loaded, so a palette opened later has its list on its first frame and flies to its
// full height rather than growing after landing.
let loaded = null;
const loadIndex = () => import('./searchIndex.js').then((m) => (loaded = m));
const typing = (el) => el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || '');
const kinds = { page: '页面', tab: '标签页', field: '设置项' };
const examples = ['主机名', '端口转发', '时区', 'DNS'];

export function SettingsSearch({ features }) {
  // null: closed. { closing, morph }: drawn, and on its way out once closing; `morph` when it
  // grows out of the pill (or back into it), rather than fading.
  const [layer, setLayer] = useState(null);
  const opener = useRef(null);
  const pill = useRef(null);
  const shown = Boolean(layer && !layer.closing);
  const show = useCallback(() => {
    opener.current = document.activeElement;
    setLayer({ closing: false, morph: reachable(pill.current) });
  }, []);
  const hide = useCallback((leaving) => {
    setLayer((l) => (l && !l.closing ? { closing: true, morph: reachable(pill.current) } : l));
    const back = opener.current;
    opener.current = null;
    if (!leaving && back?.isConnected) requestAnimationFrame(() => back.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      // Another dialog over the page (it makes the page inert) keeps the keys for itself.
      const busy = !shown && document.getElementById('root')?.inert;
      if (e.key.toLowerCase() === 'k' && (mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
        if (busy) return;
        e.preventDefault();
        if (shown) hide();
        else show();
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !shown && !busy && !typing(e.target)) {
        e.preventDefault();
        show();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [shown, show, hide]);
  // The index arrives before it is asked for, while the panel is idle.
  useEffect(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    const cancel = window.cancelIdleCallback || clearTimeout;
    const id = idle(() => loadIndex());
    return () => cancel(id);
  }, []);

  return (
    <>
      <Glass
        ref={pill}
        tier="float"
        set="pane"
        as="button"
        type="button"
        className="head-search"
        onClick={show}
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-label={tr('搜索设置')}
        title={tr('搜索设置（{0}）', shortcut)}
      >
        <IconSearch size={16} />
        <kbd className="head-search__key">{shortcut}</kbd>
      </Glass>
      {layer && (
        <Palette
          features={features}
          pill={pill}
          morph={layer.morph}
          closing={layer.closing}
          onClose={hide}
          onGone={() => setLayer((l) => (l?.closing ? null : l))}
        />
      )}
    </>
  );
}

function Palette({ features, pill, morph, closing, onClose, onGone }) {
  // `query` is what is in the field; `sought` is what is searched for. It waits while an input
  // method is composing, so the list does not churn through the pinyin on the way to 主机.
  const [query, setQuery] = useState('');
  const [sought, setSought] = useState('');
  const [marked, setMarked] = useState(null);
  const [mod, setMod] = useState(loaded);
  const [active, setActive] = useState(0);
  const input = useRef(null),
    glass = useRef(null),
    body = useRef(null),
    list = useRef(null),
    pointer = useRef(null),
    before = useRef(null),
    composing = useRef(null),
    gone = useRef(onGone);
  gone.current = onGone;
  const id = useId();
  const coarse = useMemo(() => matchMedia('(pointer: coarse)').matches, []);
  const { setRef, caret, scroll, track, untrack } = useMirrorInput(input, query, false);
  useEffect(() => {
    if (mod) return undefined;
    let live = true;
    loadIndex().then((m) => {
      if (!live) return;
      before.current = snapshot(glass.current, body.current);
      setMod(m);
    });
    return () => {
      live = false;
    };
  }, [mod]);
  const index = useMemo(() => mod?.buildIndex(features || {}), [mod, features]);
  const typed = sought.trim();
  const results = useMemo(
    () => (!index ? [] : typed ? mod.search(index, typed) : mod.recent(index)),
    [mod, index, typed],
  );
  const terms = useMemo(() => typed.split(/\s+/).filter(Boolean), [typed]);
  useEffect(() => setActive(0), [typed]);
  // A new search: where everything is, so the list can reflow from there once it has changed.
  const seek = (v) => {
    if (v.trim() !== typed) {
      before.current = snapshot(glass.current, body.current);
      setActive(0);
    }
    setSought(v);
  };
  useLayoutEffect(() => {
    const s = before.current;
    before.current = null;
    reflow(s, glass.current, body.current);
  }, [results]);

  // The page behind is out of reach while the search is up, and back the moment it starts to leave.
  useLayoutEffect(() => {
    if (closing) return undefined;
    const root = document.getElementById('root');
    root.inert = true;
    input.current?.focus({ preventScroll: true });
    return () => {
      root.inert = false;
    };
  }, [closing]);
  // In and out: grown from the pill and gathered back into it (searchMotion.js), or a short fade.
  useLayoutEffect(() => {
    if (!closing) {
      if (morph) openFrom(pill.current, glass.current);
      return undefined;
    }
    if (morph) {
      closeInto(pill.current, glass.current, () => gone.current());
      return undefined;
    }
    const t = setTimeout(() => gone.current(), calm() ? 0 : 170);
    return () => clearTimeout(t);
  }, [closing, morph, pill]);
  useEffect(() => stopFlight, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);

  const choose = (e) => {
    if (!e || closing) return;
    // The page is out of reach (inert) until the palette starts to leave, and it must be back
    // before the setting is looked for on it: one on the page already open was never found.
    flushSync(() => onClose(true));
    mod.open(e);
  };
  const onKeyDown = (e) => {
    // Keys an input method is using (Enter to commit, arrows among its candidates) are its own.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + step + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') e.preventDefault();
  };
  const option = (i) => id + '-' + i;
  const hint = tr('搜索页面和设置项');

  return createPortal(
    <div className="search-layer" data-closing={closing ? '' : undefined} data-morph={morph ? '' : undefined}>
      <div className="dialog-scrim search-scrim" onClick={() => onClose()} aria-hidden="true" />
      <Glass ref={glass} tier="slab" set="pane" className="search" role="dialog" aria-modal="true" aria-label={tr('搜索设置')}>
        <div className="search__bar" data-typed={query ? '' : undefined}>
          <IconSearch size={19} />
          {/* What is typed is drawn again over the field (Mirror), so each character rises into
              place; the hint is drawn too, so it can drift off as the first one arrives. */}
          <span className="search__field">
            <input
              ref={setRef}
              className="search__input"
              value={query}
              onChange={(e) => {
                const v = e.target.value;
                setQuery(v);
                if (!e.nativeEvent.isComposing && composing.current == null) seek(v);
              }}
              onCompositionStart={(e) => {
                composing.current = e.target.selectionStart ?? 0;
              }}
              onCompositionUpdate={(e) => {
                const at = composing.current ?? 0;
                setMarked([at, at + Array.from(e.data || '').length]);
              }}
              onCompositionEnd={(e) => {
                composing.current = null;
                setMarked(null);
                seek(e.target.value);
              }}
              onSelect={track}
              onFocus={track}
              onBlur={untrack}
              onScroll={track}
              onKeyDown={onKeyDown}
              aria-label={hint}
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={id + '-list'}
              aria-activedescendant={results.length ? option(active) : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
            />
            <span className="search__hint" data-gone={query ? '' : undefined} aria-hidden="true">{hint}</span>
            <Mirror value={query} caret={caret} scroll={scroll} marked={marked} />
          </span>
          <button type="button" className="search__close" onClick={() => onClose()} aria-label={tr('关闭')}>
            {coarse ? tr('取消') : <kbd>esc</kbd>}
          </button>
        </div>
        <div ref={body} className="search__body">
          {!index ? null : results.length ? (
            <>
              {!typed && <p className="search__head" data-flip="head">{tr('最近打开')}</p>}
              <div
                ref={list}
                className="search__list"
                id={id + '-list'}
                role="listbox"
                aria-label={typed ? tr('搜索结果') : tr('最近打开')}
              >
                <NavPill at={active} layout={results} item=".search__item" mark='[aria-selected="true"]' className="search__pill" />
                {results.map((r, i) => {
                  const Icon = r.icon;
                  return (
                    <div
                      key={r.id}
                      id={option(i)}
                      data-flip={'r:' + r.id}
                      className="search__item"
                      role="option"
                      aria-selected={i === active}
                      onPointerMove={(e) => {
                        // Rows sliding under a still pointer (the list scrolling) choose nothing.
                        if (pointer.current === e.clientX + ',' + e.clientY) return;
                        pointer.current = e.clientX + ',' + e.clientY;
                        setActive(i);
                      }}
                      onClick={() => choose(r)}
                    >
                      <span className="search__icon">{Icon && <Icon size={17} />}</span>
                      <span className="search__text">
                        <span className="search__title">{lit(r.title, terms)}</span>
                        <span className="search__path">{r.path.join(' › ')}</span>
                      </span>
                      <span className="search__kind">{tr(kinds[r.kind])}</span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : typed ? (
            <div className="search__empty" data-flip="none">
              <p className="search__empty-title">{tr('没有找到“{0}”', typed)}</p>
              <p>{tr('换个说法试试，中英文名称和配置项名都能搜。')}</p>
            </div>
          ) : (
            <div className="search__empty" data-flip="hint">
              <p>{tr('输入页面、标签页或设置项的名称')}</p>
              <p className="search__try">
                {examples.map((w) => (
                  <button key={w} type="button" className="search__chip" onClick={() => {
                    setQuery(tr(w));
                    seek(tr(w));
                    input.current?.focus({ preventScroll: true });
                  }}>
                    {tr(w)}
                  </button>
                ))}
              </p>
            </div>
          )}
        </div>
        {!coarse && (
          <footer className="search__foot" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd>{tr('选择')}</span>
            <span><kbd>↵</kbd>{tr('打开')}</span>
            <span><kbd>esc</kbd>{tr('关闭')}</span>
          </footer>
        )}
      </Glass>
    </div>,
    document.body,
  );
}

// The query's words, marked where they appear in a title as typed (case aside).
function lit(text, terms) {
  const lower = text.toLowerCase();
  const spans = [];
  for (const t of terms) {
    const at = lower.indexOf(t.toLowerCase());
    if (at >= 0) spans.push([at, at + t.length]);
  }
  if (!spans.length) return text;
  spans.sort((a, b) => a[0] - b[0]);
  const out = [];
  let pos = 0;
  for (const [from, to] of spans) {
    if (to <= pos) continue;
    const start = Math.max(from, pos);
    if (start > pos) out.push(text.slice(pos, start));
    out.push(<mark key={start}>{text.slice(start, to)}</mark>);
    pos = to;
  }
  out.push(text.slice(pos));
  return out;
}
