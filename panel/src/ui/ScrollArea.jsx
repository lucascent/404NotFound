import { forwardRef, useEffect, useRef } from 'react';

// A scroll box with a scrollbar drawn on the glass instead of the system's. The system's bar is
// an opaque white trough with a grey block wherever scrollbars are set to always show (a mouse on
// macOS, Windows), and it takes its width out of the list. This one floats over the box's right
// edge and takes no room: a thin rounded thumb in the ink colour that shows while the list
// scrolls or the pointer is over it, widens under the pointer, can be dragged, and fades out a
// moment after. It is not drawn when everything fits.
//
// `ref` reaches the scrolling box, so callers can read and set scrollTop as before. `className`
// goes on the outer frame (size it there), `boxClassName` on the scrolling box (padding, and
// position: relative if children are placed against it). The frame and box carry no opacity,
// filter or mask, so glass inside keeps its backdrop.
const MIN = 28; // the thumb never gets shorter than this, however long the list
const LINGER = 900; // ms the thumb stays after the last scroll

export const ScrollArea = forwardRef(function ScrollArea({ className = '', boxClassName = '', children, ...rest }, ref) {
  const box = useRef(null);
  const thumb = useRef(null);
  const setBox = el => {
    box.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };

  useEffect(() => {
    const el = box.current, th = thumb.current;
    const area = el?.parentElement;
    if (!el || !th || !area) return undefined;
    const rail = th.parentElement;
    let frame = 0, idle = 0, drag = null;

    const draw = () => {
      frame = 0;
      const total = el.scrollHeight, view = el.clientHeight;
      if (total <= view + 1) { area.setAttribute('data-fits', ''); return; }
      area.removeAttribute('data-fits');
      const track = rail.clientHeight;
      const size = Math.max(MIN, Math.round((track * view) / total));
      const y = ((track - size) * el.scrollTop) / (total - view);
      th.style.height = `${size}px`;
      th.style.transform = `translateY(${Math.round(y * 2) / 2}px)`;
    };
    const redraw = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const scrolled = () => {
      redraw();
      area.setAttribute('data-scrolling', '');
      clearTimeout(idle);
      idle = setTimeout(() => area.removeAttribute('data-scrolling'), LINGER);
    };

    // The list grows and shrinks without scrolling (groups folding, rows arriving): watch the box
    // and each child, and take on children added later.
    const sized = new ResizeObserver(redraw);
    const watch = () => { sized.observe(el); for (const c of el.children) sized.observe(c); };
    const added = new MutationObserver(() => { watch(); redraw(); });
    watch();
    added.observe(el, { childList: true });

    // Dragging the thumb moves the list by the same share of its length.
    const down = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      const range = el.scrollHeight - el.clientHeight;
      const travel = rail.clientHeight - th.offsetHeight;
      drag = { id: e.pointerId, y: e.clientY, top: el.scrollTop, ratio: travel > 0 ? range / travel : 0 };
      th.setPointerCapture(e.pointerId);
      area.setAttribute('data-dragging', '');
    };
    const move = e => {
      if (drag?.id === e.pointerId) el.scrollTop = drag.top + (e.clientY - drag.y) * drag.ratio;
    };
    const up = e => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      area.removeAttribute('data-dragging');
      if (th.hasPointerCapture(e.pointerId)) th.releasePointerCapture(e.pointerId);
    };
    // The thumb sits over the box, not in it, so a wheel turned over the thumb is handed on.
    const wheel = e => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      el.scrollTop += e.deltaY * unit;
    };

    el.addEventListener('scroll', scrolled, { passive: true });
    th.addEventListener('pointerdown', down);
    th.addEventListener('pointermove', move);
    th.addEventListener('pointerup', up);
    th.addEventListener('pointercancel', up);
    th.addEventListener('wheel', wheel, { passive: false });
    draw();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      sized.disconnect();
      added.disconnect();
      el.removeEventListener('scroll', scrolled);
      th.removeEventListener('pointerdown', down);
      th.removeEventListener('pointermove', move);
      th.removeEventListener('pointerup', up);
      th.removeEventListener('pointercancel', up);
      th.removeEventListener('wheel', wheel);
    };
  }, []);

  return (
    <div className={`scrollarea ${className}`.trim()}>
      <div ref={setBox} className={`scrollarea__box ${boxClassName}`.trim()} {...rest}>{children}</div>
      <div className="scrollarea__rail" aria-hidden="true">
        <div ref={thumb} className="scrollarea__thumb" />
      </div>
    </div>
  );
});
