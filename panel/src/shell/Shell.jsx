import { tr } from '../i18n/language.js';
import { panelDate } from '../lib/format.js';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { PanelSignature } from '../components/PanelSignature.jsx';
import { Glass } from '../components/Glass.jsx';
import { Glyphs } from '../components/Glyphs.jsx';
import { IconGrip, IconPen, IconSidebar } from '../components/icons.jsx';
import { navigate, useHashRoute } from '../lib/route.js';
import { detectFeatures, FeaturesContext } from '../lib/features.js';
import { Loading, ReadError } from '../ui/Fields.jsx';
import { Tile } from '../ui/Tile.jsx';
import { Tabs } from '../ui/Tabs.jsx';
import { ConfirmAddress } from '../pages/ConfirmAddress.jsx';
import { DEFAULT_PAGE, pageById, available } from '../pages/pages.js';
import { Overview } from '../pages/Overview.jsx';
import { Sidebar } from './Sidebar.jsx';
import { MobileNav } from './MobileNav.jsx';
import { SettingsSearch } from './SettingsSearch.jsx';
import { usePower } from './Power.jsx';
import { useMedia } from '../lib/hooks.js';
import { usePageZoom } from '../ui/pageZoom.js';
import { useSwitchMotion } from '../ui/switchMotion.js';

const System = lazy(() => import('../pages/system/System.jsx').then((m) => ({ default: m.System })));
const StatusPages = lazy(() => import('../pages/status/StatusPages.jsx'));
const NetworkSettings = lazy(() => import('../pages/network/Settings.jsx'));
const Diagnostics = lazy(() =>
  import('../pages/network/Settings.jsx').then((m) => ({ default: m.Diagnostics })),
);
const Mtr = lazy(() => import('../pages/network/Mtr.jsx'));
const Interfaces = lazy(() => import('../pages/network/Interfaces.jsx'));
const Wireless = lazy(() => import('../pages/network/Wireless.jsx'));
const Admin = lazy(() => import('../pages/system/Admin.jsx'));
const Software = lazy(() => import('../pages/system/Software.jsx'));
const Maintenance = lazy(() => import('../pages/system/Maintenance.jsx'));
const Flash = lazy(() => import('../pages/system/Flash.jsx'));
const Changes = lazy(() => import('../pages/system/Changes.jsx'));
const Services = lazy(() => import('../pages/services/Services.jsx'));
const Docker = lazy(() => import('../pages/docker/Docker.jsx'));
const DiskMan = lazy(() => import('../pages/system/diskman/DiskMan.jsx'));

// The panel once signed in: the sidebar slab on the left, and the page on the right, its title
// set straight on the picture and its blocks each a slab of glass of their own.
export function Shell({ session, onSignOut, now, wallpaper, onWallpaper }) {
  const route = useHashRoute();
  const shell = useRef(null);
  const [features, setFeatures] = useState(null),
    [failure, setFailure] = useState(null),
    [attempt, setAttempt] = useState(0);
  const asked = pageById(route.page);
  const page = asked && (!features || available(asked, features)) ? asked : pageById(DEFAULT_PAGE);
  const tabs = page.tabs.filter((t) => available(t, features || {}));
  const tab =
    page.id === 'confirm-address' ? route.tab : tabs.find((t) => t.id === route.tab)?.id || tabs[0]?.id;
  const narrow = useMedia('(max-width: 860px)');
  const small = useMedia('(max-width: 560px)');
  const [panel, setPanel] = useState(null);
  // The arrange mode of the overview (its tiles) and of 服务总览 (the plugins' order), switched on
  // from the header and off by the page itself.
  const [arranging, setArranging] = useState(false);
  const arrangeable = page.id === 'overview' || page.id === 'services';
  useEffect(() => setArranging(false), [page.id]);
  const close = useCallback(() => setPanel(p => p && !p.closing ? { ...p, closing: true } : p), []);
  const finish = useCallback((id) => setPanel(p => !id || p?.id === id ? null : p), []);
  const toggle = (id, opener) => setPanel(p =>
    p?.id === id && !p.closing ? { ...p, closing: true } : { id, opener, closing: false });
  useEffect(() => {
    if (!narrow || (!small && panel?.id === 'tabs')) finish();
  }, [narrow, small, panel?.id, finish]);
  // On a wide screen the sidebar can be put away; the page takes its room. Kept in this browser.
  const [sideHidden, setSideHidden] = useState(() => {
    try {
      return localStorage.getItem('openwrt-panel.side') === 'hidden';
    } catch {
      return false;
    }
  });
  // Focus that was in the sidebar (or on the header button) follows the handoff to the other button.
  const sideFocus = useRef(false);
  const hideSide = useCallback((hide) => {
    const at = document.activeElement;
    sideFocus.current = hide ? Boolean(at?.closest('.pane--side')) : Boolean(at?.closest('.shell__menu'));
    setSideHidden(hide);
    try {
      localStorage.setItem('openwrt-panel.side', hide ? 'hidden' : 'shown');
    } catch {
      /* not remembered */
    }
  }, []);
  useEffect(() => {
    if (!sideFocus.current) return;
    sideFocus.current = false;
    shell.current?.querySelector(sideHidden ? '.shell__menu' : '.side__close')?.focus({ preventScroll: true });
  }, [sideHidden]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '\\' && (e.metaKey || e.ctrlKey) && !e.altKey && !narrow) {
        e.preventDefault();
        hideSide(!sideHidden);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [narrow, sideHidden, hideSide]);
  useEffect(() => {
    let live = true;
    setFailure(null);
    detectFeatures().then(
      (f) => {
        if (live) setFeatures(f);
      },
      (e) => {
        if (live) setFailure(e);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt, session.sid]);
  useEffect(() => {
    if (!features) return;
    if (!location.hash || asked !== page || (route.tab && route.tab !== tab)) navigate(page.id, tab, true);
  }, [features, asked, page, route.tab, tab]);
  useEffect(() => {
    close();
    shell.current?.querySelector('.shell__main')?.scrollTo(0, 0);
  }, [route, close]);
  useEffect(() => {
    document.title = `${page.title} · OpenWrt`;
  }, [page.title]);
  // A card's link grows the card into the page it opens (and back again).
  usePageZoom(page.id);
  // Another page or tab: the content follows the highlight's move (ui/switchMotion.js).
  useSwitchMotion(page.id, tab, tabs);

  const pad = (n) => String(n).padStart(2, '0');
  const date = panelDate(now, 'short');

  const power = usePower();
  const account = { session, onSignOut, wallpaper, onWallpaper, power };
  const header = (
    <header className="shell__head">
      {!narrow && <Glass
        tier="float"
        as="button"
        type="button"
        className="shell__menu"
        onClick={() => hideSide(false)}
        title={tr('显示侧栏（⌘\\ 或 Ctrl+\\）')}
        aria-label={tr('显示侧栏')}
      >
        <IconSidebar size={18} />
      </Glass>}
      <Glass tier="bare" glyphs className="crumb">
        <p className="crumb__group"><Glyphs text={page.group.title} /></p>
        <h1 className="crumb__title">{narrow ? <button type="button" aria-label={tr('{0}，回到顶部', page.title)}
          onClick={() => shell.current.querySelector('.shell__main').scrollTo({ top: 0,
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><Glyphs text={page.title} /></button> : <Glyphs text={page.title} />}</h1>
      </Glass>
      <SettingsSearch features={features} />
      {arrangeable && features && !arranging && (
        <Glass
          tier="float"
          set="pane"
          as="button"
          type="button"
          className="head-action"
          onClick={() => setArranging(true)}
          aria-label={page.id === 'overview' ? tr('编辑概览') : tr('调整插件顺序')}
          title={page.id === 'overview' ? tr('编辑概览') : tr('调整插件顺序')}
        >
          {page.id === 'overview' ? <IconPen size={16} /> : <IconGrip size={16} />}
          <span className="head-action__text">{page.id === 'overview' ? tr('编辑') : tr('调整顺序')}</span>
        </Glass>
      )}
      <Glass tier="bare" as="p" glyphs className="shell__clock">
        <span className="shell__time"><Glyphs text={`${pad(now.getHours())}:${pad(now.getMinutes())}`} /></span>
        <span className="shell__date"><Glyphs text={date} /></span>
      </Glass>
      {narrow && <Glass tier="bare" as="button" type="button" className="account-trigger"
        aria-label={tr('账户')} aria-haspopup="dialog" aria-expanded={panel?.id === 'account' && !panel.closing}
        onClick={e => toggle('account', e.currentTarget)}>
        <span className="me__avatar" aria-hidden="true">{session.username.slice(0, 1).toUpperCase()}</span>
      </Glass>}
    </header>
  );
  return (
    <FeaturesContext.Provider value={features || {}}>
      <div
        ref={shell}
        className="shell"
        data-side-hidden={!narrow && sideHidden ? '' : undefined}
      >
        {narrow ? header : <Sidebar page={page} {...account} onHide={() => hideSide(true)} hidden={sideHidden} />}
        <main className="shell__main">
          {!narrow && header}
          <div key={page.id} className="shell__page">
            {!features ? (
              <Tile icon={page.icon} title={page.title}>
                {failure ? (
                  <ReadError error={failure} retry={() => setAttempt((n) => n + 1)} />
                ) : (
                  <Loading />
                )}
              </Tile>
            ) : (
              <>
                <Tabs page={page} tabs={tabs} current={tab} open={panel?.id === 'tabs' && !panel.closing}
                  onOpen={e => toggle('tabs', e.currentTarget)} />
                {/* Switching tabs keeps the page mounted (drafts and loaded data survive); the stage
                    is what the tab switch copies and plays over. */}
                <div className="shell__stage" data-page={page.id} data-tab={tab || undefined}>
                <Suspense
                  fallback={
                    <Delayed ms={250}>
                      <Tile icon={page.icon} title={page.title}>
                        <Loading />
                      </Tile>
                    </Delayed>
                  }
                >
                  {page.id === 'confirm-address' ? (
                    <ConfirmAddress deadline={tab} />
                  ) : page.id === 'system' ? (
                    <System tab={tab} />
                  ) : page.id === 'overview' ? (
                    <Overview editing={arranging} onEditing={setArranging} />
                  ) : page.plugin || page.id === 'services' ? (
                    <Services page={page} tab={tab} editing={arranging} onEditing={setArranging} />
                  ) : page.group.id === 'status' ? (
                    <StatusPages page={page} tab={tab} />
                  ) : page.id === 'diagnostics' ? (
                    tab === 'mtr' ? <Mtr page={page} /> : <Diagnostics page={page} />
                  ) : ['interfaces', 'switch'].includes(page.id) ? (
                    <Interfaces page={page} tab={tab} />
                  ) : page.id === 'wireless' ? (
                    <Wireless page={page} />
                  ) : page.group.id === 'network' ? (
                    <NetworkSettings page={page} tab={tab} />
                  ) : page.group.id === 'docker' ? (
                    <Docker page={page} />
                  ) : page.id === 'diskman' ? (
                    <DiskMan tab={tab} />
                  ) : page.id === 'admin' ? (
                    <Admin page={page} tab={tab} />
                  ) : page.id === 'software' ? (
                    <Software page={page} tab={tab} initialQuery={route.query} />
                  ) : page.id === 'changes' ? (
                    <Changes page={page} tab={tab} />
                  ) : ['flash', 'reboot'].includes(page.id) ? (
                    <Flash page={page} tab={tab} />
                  ) : (
                    <Maintenance page={page} tab={tab} />
                  )}
                </Suspense>
                </div>
              </>
            )}
          </div>
          <PanelSignature />
        </main>
        {narrow && <MobileNav {...{ page, tabs, tab, panel, toggle, close, finish, account }} />}
        {power.layer}
      </div>
    </FeaturesContext.Provider>
  );
}

// A page's code usually arrives at once; only a slow one shows the placeholder tile. Showing it
// every time would draw a card that the page's own card replaces a moment later.
function Delayed({ ms, children }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return shown ? children : null;
}
