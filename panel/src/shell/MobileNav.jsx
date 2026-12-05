import { useEffect, useLayoutEffect, useRef } from 'react';
import { Glass } from '../components/Glass.jsx';
import { NavPill } from '../components/NavPill.jsx';
import { tr } from '../i18n/language.js';
import { available, pageGroups } from '../pages/pages.js';
import { useFeatures } from '../lib/features.js';
import { isDefault, kindOf, useServiceOrder } from '../lib/serviceOrder.js';
import { trapTab, useSheetSwipe } from '../ui/sheet.js';
import { AccountControls, NavList } from './Sidebar.jsx';

export function MobileNav({ page, tabs, tab, panel, toggle, close, finish, account }) {
  const features = useFeatures();
  const order = useServiceOrder();
  const groups = pageGroups().filter(g => g.id !== 'docker' || features.docker)
    .map(g => ({ ...g, pages: g.pages.filter(p => available(p, features)) })).filter(g => g.pages.length);
  const group = groups.find(g => g.id === panel?.id);
  const isTabs = panel?.id === 'tabs', isAccount = panel?.id === 'account';
  const current = isTabs ? tab : page.id;
  const activeGroup = page.group.id || (page.id === 'confirm-address' ? 'system' : undefined);
  return <>
    {panel && (group || isAccount || isTabs) && <MobileSheet panel={panel} close={close} finish={finish}
      title={isTabs ? page.title : isAccount ? tr('账户') : group.title}>
      {isAccount ? <AccountControls {...account} /> : <>
        <NavPill at={current} layout={panel.id} />
        <NavList pages={isTabs ? tabs : group.pages} prefix={isTabs ? page.id + '/' : ''}
          current={current} kinds={panel.id === 'services' && isDefault(order) ? kindOf : undefined} onSelect={e => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) close();
          }} />
      </>}
    </MobileSheet>}
    <Glass as="nav" tier="float" set="pane" className="dock" aria-label={tr('导航')}>
      <div className="dock__row">
        <NavPill at={activeGroup} layout={groups.map(g => g.id).join()} item=".dock__item" className="seg__pill" stretch />
        {groups.map(g => <button key={g.id} type="button" className="dock__item" aria-label={g.title}
          aria-current={g.id === activeGroup ? 'true' : undefined} aria-haspopup="dialog"
          aria-controls={g.id === panel?.id ? 'mobile-sheet' : undefined} aria-expanded={g.id === panel?.id && !panel.closing}
          onClick={e => toggle(g.id, e.currentTarget)}>
          <g.icon size={22} /><span>{g.title}</span>
        </button>)}
      </div>
    </Glass>
  </>;
}

function MobileSheet({ panel, title, close, finish, children }) {
  const sheet = useRef(null);
  const opener = useRef(panel.opener);
  opener.current = panel.opener;
  useLayoutEffect(() => {
    const main = sheet.current.closest('.shell').querySelector('.shell__main');
    main.inert = true;
    return () => {
      main.inert = false;
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    const node = sheet.current;
    const active = node.querySelector('a[aria-current]') || node.querySelector('a[href], button:enabled') || node;
    active.focus({ preventScroll: true });
    active.scrollIntoView({ block: 'nearest' });
  }, [panel.id]);
  useEffect(() => {
    if (!panel.closing) return;
    const timer = setTimeout(() => finish(panel.id), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
    return () => clearTimeout(timer);
  }, [panel.closing, panel.id, finish]);
  useEffect(() => {
    const key = e => {
      if (!sheet.current || sheet.current.closest('[inert]')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else trapTab(e, sheet.current);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [close]);
  const swipe = useSheetSwipe(sheet, !panel.closing, async slide => {
    if (await slide()) finish(panel.id);
    return true;
  }, panel.id);
  return <>
    <div className="sheet-scrim dialog-scrim" onClick={close} aria-hidden="true" data-closing={panel.closing || undefined} />
    <Glass ref={sheet} tier="slab" set="pane" className="sheet" id="mobile-sheet" role="dialog"
      aria-modal="true" aria-labelledby="mobile-sheet-title" tabIndex={-1} data-closing={panel.closing || undefined}>
      <div className="grip-area" {...swipe} aria-hidden="true"><i className="dialog__grip" /></div>
      <h2 className="sheet__head" id="mobile-sheet-title" {...swipe}>{title}</h2>
      <div className="sheet__body">{children}</div>
    </Glass>
  </>;
}
