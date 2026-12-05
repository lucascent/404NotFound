import { tr } from '../i18n/language.js';
import { useLayoutEffect, useRef } from 'react';
import { Glass } from '../components/Glass.jsx';
import { NavPill } from '../components/NavPill.jsx';
import { IconChevron } from '../components/icons.jsx';
import { useMedia, useScrollEdges } from '../lib/hooks.js';

export function Tabs({ page, tabs, current, open, onOpen }) {
  const small = useMedia('(max-width: 560px)');
  if (tabs.length < 2) return null;
  if (small && tabs.length > 5) {
    const index = tabs.findIndex(t => t.id === current);
    return <Glass tier="float" set="pane" as="button" type="button" className="tab-picker"
      aria-haspopup="dialog" aria-expanded={open} aria-label={tr('{0}子页', page.title)} onClick={onOpen}>
      <span className="tab-picker__name">{tabs[index]?.title}</span>
      <span className="tab-picker__index">{index + 1}/{tabs.length}</span><IconChevron size={16} />
    </Glass>;
  }
  return <TabRow {...{ page, tabs, current }} />;
}
function TabRow({ page, tabs, current }) {
  const row = useRef(null);
  useScrollEdges(row);
  // A row wider than the screen scrolls; keep the current tab in view without moving the page.
  useLayoutEffect(() => {
    const box = row.current;
    const el = box?.querySelector('[aria-current]');
    if (!el || box.scrollWidth <= box.clientWidth) return;
    const left = el.offsetLeft - 12;
    const right = el.offsetLeft + el.offsetWidth + 12 - box.clientWidth;
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (box.scrollLeft > left) box.scrollTo({ left, behavior });
    else if (box.scrollLeft < right) box.scrollTo({ left: right, behavior });
  }, [current, page]);
  return (
    <Glass as="nav" tier="float" set="pane" className="seg tabs" aria-label={tr('{0}子页', page.title)}>
      <div ref={row} className="seg__row">
        {/* Keyed by page: another page's tabs start in place instead of gliding in from the old row. */}
        <NavPill key={page.id} at={current} item=".chip" className="seg__pill" stretch lens />
        {tabs.map((t) => (
          <a
            key={t.id}
            href={'#/' + page.id + '/' + t.id}
            className="chip"
            aria-current={t.id === current ? 'page' : undefined}
          >
            {t.title}
          </a>
        ))}
      </div>
    </Glass>
  );
}
