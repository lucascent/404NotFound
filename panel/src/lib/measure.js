import { useLayoutEffect, useState } from 'react';

// Width of a line of text in CSS pixels, for laying out chart labels before they are drawn.
let pen;
export function textWidth(text, font) {
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = font;
  return pen.measureText(text).width;
}

// Follows an element's content box. Charts draw at real pixel size, so type and strokes stay the
// same at any width instead of being scaled with a viewBox.
export function useBox(ref) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => {
      const width = Math.round(el.clientWidth),
        height = Math.round(el.clientHeight);
      setBox((b) => (b.width === width && b.height === height ? b : { width, height }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return box;
}
