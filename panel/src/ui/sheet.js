import { useEffect, useRef } from 'react';
import { takesTab } from './tabIndent.js';

export function trapTab(e, node) {
  if (e.key !== 'Tab' || takesTab(e)) return;
  const controls = [...node.querySelectorAll('button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], [tabindex="0"], summary')]
    .filter((el) => el.getClientRects().length && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden');
  const edge = e.shiftKey ? controls[0] : controls.at(-1);
  if (!controls.includes(document.activeElement) || document.activeElement === edge) {
    e.preventDefault();
    (e.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
}

// Only attach these handlers to a grip or heading. Native scrolling owns the sheet body.
export function useSheetSwipe(ref, enabled, dismiss, panelId) {
  const gesture = useRef(null);
  const motion = useRef(null);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    const node = ref.current;
    return () => {
      gesture.current = null;
      motion.current?.cancel();
      node?.style.removeProperty('transform');
    };
  }, [enabled, panelId, ref]);
  if (!enabled) return {};
  function settle(node, dy, leaving) {
    node.style.removeProperty('transform');
    if (!node.isConnected) return Promise.resolve(false);
    if (reduced() || !dy) return Promise.resolve(true);
    const end = leaving ? Math.max(innerHeight - node.getBoundingClientRect().top, node.offsetHeight) : 0;
    motion.current = node.animate(
      [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'translateY(' + end + 'px)' }],
      { duration: leaving ? 240 : 300, easing: leaving ? 'ease-in' : getComputedStyle(node).getPropertyValue('--settle').trim(), fill: leaving ? 'forwards' : 'none' },
    );
    return motion.current.finished.then(() => true, () => false);
  }
  return {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0 || e.target.closest('button,a,input,select')) return;
      motion.current?.cancel();
      e.currentTarget.setPointerCapture(e.pointerId);
      gesture.current = { id: e.pointerId, start: e.clientY, y: e.clientY, time: e.timeStamp, speed: 0 };
    },
    onPointerMove(e) {
      const g = gesture.current;
      if (g?.id !== e.pointerId) return;
      const dt = e.timeStamp - g.time;
      if (e.clientY === g.y) return;
      if (dt > 0) g.speed = (e.clientY - g.y) / dt;
      g.y = e.clientY;
      g.time = e.timeStamp;
      if (!reduced()) ref.current.style.transform = 'translateY(' + Math.max(0, g.y - g.start) + 'px)';
    },
    async onPointerUp(e) {
      const g = gesture.current, node = ref.current;
      if (g?.id !== e.pointerId || !node) return;
      gesture.current = null;
      const dy = Math.max(0, e.clientY - g.start);
      const dt = e.timeStamp - g.time;
      const speed = e.clientY === g.y ? (dt < 100 ? g.speed : 0) : (e.clientY - g.y) / Math.max(1, dt);
      if (dy > node.offsetHeight * .25 || (dy > 6 && speed > .5)) {
        if (await dismiss(() => settle(node, dy, true))) return;
      }
      if (node.isConnected && ref.current === node && !gesture.current) settle(node, dy, false);
    },
    onPointerCancel(e) {
      const g = gesture.current;
      if (g?.id !== e.pointerId) return;
      gesture.current = null;
      settle(ref.current, Math.max(0, g.y - g.start), false);
    },
  };
}
