import { useEffect, useState } from 'react';

export function parseHash(hash) {
  const [path, search] = hash.replace(/^#\/?/, '').split('?');
  const [page, tab] = path.split('/');
  const route = { page: page || 'overview', tab: tab || null };
  if (page === 'software' && search) route.query = new URLSearchParams(search).get('q') || '';
  return route;
}
const guards = new Set();
export function blockNavigation(fn) {
  guards.add(fn);
  return () => guards.delete(fn);
}
export async function mayLeave() {
  for (const check of [...guards]) if (!(await check())) return false;
  return true;
}
export function navigate(page, tab, replace = false) {
  const hash = '#/' + page + (tab ? '/' + tab : '');
  if (hash === location.hash) return;
  if (replace) {
    history.replaceState(history.state, '', hash);
    dispatchEvent(new Event('panel-route'));
  } else location.hash = hash;
}
// Keep the rendered route until a dirty form accepts navigation, including Back and Forward.
export function useHashRoute() {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    let current = location.hash,
      pos = history.state?.panelPos ?? 0,
      pending = false,
      active = true;
    history.replaceState({ ...history.state, panelPos: pos }, '', location.href);
    const accept = (hash, index) => {
      // The old page is still on screen here; the page zoom (ui/pageZoom.js) copies it now.
      dispatchEvent(
        new CustomEvent('panel-leave', { detail: { from: parseHash(current).page, to: parseHash(hash).page } }),
      );
      current = hash;
      pos = index;
      history.replaceState(
        { ...history.state, panelPos: pos },
        '',
        hash || location.pathname + location.search,
      );
      setRoute(parseHash(hash));
    };
    const changed = async () => {
      if (location.hash === current || pending) return;
      const index = history.state?.panelPos,
        target = location.hash;
      pending = true;
      const allowed = await mayLeave();
      pending = false;
      if (!active) return;
      if (allowed) accept(location.hash, history.state?.panelPos ?? pos + 1);
      else if (location.hash === target && index != null && index !== pos) history.go(pos - index);
      else
        history.replaceState(
          { ...history.state, panelPos: pos },
          '',
          current || location.pathname + location.search,
        );
    };
    const clicked = async (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.('a[href^="#/"]');
      if (!a || a.target || a.hash === current) return;
      e.preventDefault();
      if (pending) return;
      pending = true;
      const allowed = await mayLeave();
      pending = false;
      if (!allowed || !active) return;
      history.pushState({ panelPos: pos + 1 }, '', a.hash);
      accept(a.hash, pos + 1);
    };
    const replaced = () => accept(location.hash, pos);
    document.addEventListener('click', clicked);
    window.addEventListener('hashchange', changed);
    window.addEventListener('panel-route', replaced);
    return () => {
      active = false;
      document.removeEventListener('click', clicked);
      window.removeEventListener('hashchange', changed);
      window.removeEventListener('panel-route', replaced);
    };
  }, []);
  return route;
}
