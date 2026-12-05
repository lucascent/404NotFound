import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

export function useMedia(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

// Observe the contents too: data, translated labels and fonts can change the scroll range.
export function useScrollEdges(ref) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const update = () => {
      box.toggleAttribute('data-more-start', box.scrollLeft > 1);
      box.toggleAttribute('data-more-end', box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
    };
    const size = new ResizeObserver(update);
    const observe = () => {
      size.disconnect();
      size.observe(box);
      for (const child of box.children) size.observe(child);
      update();
    };
    observe();
    const content = new MutationObserver(observe);
    content.observe(box, { childList: true });
    box.addEventListener('scroll', update, { passive: true });
    return () => {
      box.removeEventListener('scroll', update);
      size.disconnect();
      content.disconnect();
    };
  }, [ref]);
}

// A preference kept in this browser. Storage can be missing or refuse (private windows, blocked
// site data), and the page works the same without it.
export function useStored(key, initial, valid) {
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null && valid(saved)) return saved;
    } catch { /* not available: use the default */ }
    return initial();
  });
  const set = useCallback(next => {
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* not kept, still applied */ }
  }, [key]);
  return [value, set];
}

// For trying the page at another hour: ?t=18:30 shows that time of today, still ticking.
function pinnedOffset() {
  const m = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get('t') || '');
  if (!m) return 0;
  const want = new Date();
  want.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return want.getTime() - Date.now();
}

// The time, to the minute, updated as each minute turns.
export function useMinute() {
  const [offset] = useState(pinnedOffset);
  const [now, setNow] = useState(() => new Date(Date.now() + offset));
  useEffect(() => {
    let timer;
    const schedule = () => {
      const t = Date.now() + offset;
      timer = setTimeout(() => { setNow(new Date(Date.now() + offset)); schedule(); }, 60000 - (t % 60000) + 20);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [offset]);
  return now;
}
