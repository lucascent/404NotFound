import { tr } from '../i18n/language.js';
import { useEffect, useRef, useState } from 'react';
import { Glass } from '../components/Glass.jsx';
import { Mark } from '../components/Mark.jsx';
import { NavPill } from '../components/NavPill.jsx';
import { Swatches } from '../components/Wallpapers.jsx';
import { IconChevron, IconPower, IconRefresh, IconSidebar, IconSignOut, IconSliders } from '../components/icons.jsx';
import { GlassTuner } from '../components/GlassTuner.jsx';
import { ScrollArea } from '../ui/ScrollArea.jsx';
import { LangSwitch } from '../components/LangSwitch.jsx';
import { pageGroups, available } from '../pages/pages.js';
import { useFeatures } from '../lib/features.js';
import { isDefault, kindOf, useServiceOrder } from '../lib/serviceOrder.js';

// Every time the panel is entered (signing in, or a reload) only 状态 is open; the other groups
// start folded. What is folded after that lasts for this sign-in only, so the sidebar coming back
// (the window widened past the phone layout) keeps it; a new session starts over.
const OPEN_ON_ENTRY = ['status'];
let remembered = { sid: null, open: OPEN_ON_ENTRY };
const openFor = sid => (remembered.sid === sid ? remembered.open : OPEN_ON_ENTRY);
const remember = (sid, open) => { remembered = { sid, open }; };
// Folding used to be kept in this browser; drop what an older build left behind.
try { localStorage.removeItem('openwrt-panel.nav.folded'); } catch { /* nothing kept */ }

// Every page of the panel, grouped as LuCI groups them (pages/pages.js). One slab of glass; the
// highlight behind the current page runs between items as a drop of glass, and the items it
// passes lean into its wake (NavPill stretch lens).
// Each group folds away under its heading.
export function Sidebar({ page, onHide, hidden, ...account }) {
  const features = useFeatures();
  const scroll = useRef(null);
  const sid = account.session.sid;
  const [open, setOpen] = useState(() => openFor(sid));
  useEffect(() => remember(sid, open), [sid, open]);
  const toggle = id => setOpen(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id]));
  // The plugins under 服务 move when 服务总览 saves a new order.
  const order = useServiceOrder();
  // In the default order the plugins of one kind sit together, and a coloured rail runs down
  // each kind. Once people rearrange them the kinds no longer hold together, so the rails go.
  const kinds = isDefault(order) ? kindOf : undefined;
  const groups = pageGroups();
  const home = groups.find(g => g.pages.some(p => p.id === page.id))?.id;
  // Arriving at a page (a link, the overview's tiles, signing in again after it expired) opens
  // its group.
  useEffect(() => {
    if (home) setOpen(o => (o.includes(home) ? o : [...o, home]));
  }, [page.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The current page stays in view, opened by a link or a reload as well as by a click here.
  // Only the list scrolls: scrollIntoView would also move the page, or the drawer while it is
  // off screen on a phone.
  useEffect(() => {
    const box = scroll.current;
    const item = box?.querySelector('[aria-current]');
    if (!item) return;
    const top = item.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    if (top < box.scrollTop) box.scrollTop = top - 8;
    else if (top + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + item.offsetHeight - box.clientHeight + 8;
  }, [page.id]);
  return (
    <Glass as="nav" tier="slab" set="pane" className="pane pane--side" aria-label={tr('导航')} inert={hidden ? '' : undefined}>
      <div className="side">
        <div className="side__brand">
          <Mark size={28} />
          <span>OpenWrt</span>
          <button type="button" className="icon-btn only-wide side__close" onClick={onHide} aria-label={tr('隐藏侧栏')} title={tr('隐藏侧栏（⌘\\ 或 Ctrl+\\）')}>
            <IconSidebar size={18} />
          </button>
        </div>

        <ScrollArea ref={scroll} className="side__list" boxClassName="side__scroll">
          <NavPill at={page.id} layout={open.join() + '|' + order.join()} stretch lens />
          {groups.map(g => {
            const shut = !open.includes(g.id);
            return (
            <section
              key={g.id}
              className="nav__group"
              aria-labelledby={`nav-${g.id}`}
              data-collapsed={shut ? '' : undefined}
              data-home={g.id === home ? '' : undefined}
            >
              <h2 className="nav__head">
                <button
                  type="button"
                  id={`nav-${g.id}`}
                  className="nav__fold-btn"
                  aria-expanded={!shut}
                  aria-controls={`nav-${g.id}-list`}
                  onClick={() => toggle(g.id)}
                >
                  <span className="nav__fold-icon" aria-hidden="true">{g.icon && <g.icon size={18} />}</span>
                  <span className="nav__fold-label">{g.title}</span>
                  <IconChevron size={14} />
                </button>
              </h2>
              <div className="nav__fold" id={`nav-${g.id}-list`} inert={shut ? '' : undefined}>
              <NavList pages={g.pages.filter(p => available(p, features))} current={page.id} kinds={g.id === 'services' ? kinds : undefined} />
              </div>
            </section>
            );
          })}
        </ScrollArea>

        <AccountControls {...account} />
      </div>
    </Glass>
  );
}

// kinds: page id → its kind ('dns'…) or null. Each item of a kind gets the kind's rail, joined
// to its neighbours of the same kind (data-run: where in the run it sits).
export function NavList({ pages, current, prefix = '', onSelect, kinds }) {
  const kind = i => (kinds && pages[i] ? kinds(pages[i].id) : null);
  const run = i => {
    const k = kind(i);
    if (!k) return undefined;
    const up = kind(i - 1) === k, down = kind(i + 1) === k;
    return up && down ? 'mid' : up ? 'end' : down ? 'start' : 'solo';
  };
  return <ul className="nav">{pages.map((p, i) => (
    <li key={p.id} data-kind={kind(i) || undefined} data-run={run(i)}><a className="nav__item" href={'#/' + prefix + p.id}
      aria-current={p.id === current ? 'page' : undefined} onClick={onSelect}>
      {p.icon && <p.icon size={18} />}<span className="nav__label">{p.title}</span>
    </a></li>
  ))}</ul>;
}

// The user row. Beside signing out sits the router's own power: 重启 and 关机 fold open under the
// row, the same way the glass tuner does, and only one of the two is open at a time.
export function AccountControls({ session, onSignOut, wallpaper, onWallpaper, power }) {
  const [drawer, setDrawer] = useState(null);
  const flip = id => setDrawer(d => (d === id ? null : id));
  const tuning = drawer === 'tuner', powering = drawer === 'power';
  return (
    <div className="side__foot">
      <div className="side__prefs">
        <Swatches wallpaper={wallpaper} onChoose={onWallpaper} />
        <LangSwitch compact />
      </div>
      <div className="me">
        <span className="me__avatar" aria-hidden="true">{session.username.slice(0, 1).toUpperCase()}</span>
        <span className="me__name">{session.username}</span>
        <button
          type="button"
          className="icon-btn"
          onClick={() => flip('tuner')}
          title={tr('调整磨砂')}
          aria-label={tr('调整磨砂')}
          aria-expanded={tuning}
          aria-controls="glass-tuner"
          data-on={tuning ? '' : undefined}
        >
          <IconSliders size={17} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => flip('power')}
          title={tr('电源')}
          aria-label={tr('电源')}
          aria-expanded={powering}
          aria-controls="power-menu"
          data-on={powering ? '' : undefined}
        >
          <IconPower size={17} />
        </button>
        <button type="button" className="icon-btn" onClick={onSignOut} title={tr('退出登录')} aria-label={tr('退出登录')}>
          <IconSignOut size={17} />
        </button>
      </div>
      <div className="side__drawer" data-open={tuning ? '' : undefined} inert={tuning ? undefined : ''}>
        <div>
          <GlassTuner id="glass-tuner" />
        </div>
      </div>
      <div className="side__drawer" data-open={powering ? '' : undefined} inert={powering ? undefined : ''}>
        <div>
          <div className="power" id="power-menu" role="group" aria-label={tr('电源')}>
            <button type="button" className="sbtn" onClick={() => power.ask('reboot')} disabled={power.busy}>
              <IconRefresh size={16} />{tr('重启')}
            </button>
            <button type="button" className="sbtn" onClick={() => power.ask('poweroff')} disabled={power.busy}>
              <IconPower size={16} />{tr('关机')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
