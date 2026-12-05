import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// One figure of a clock. When it changes, the old figure drifts up and out of focus while the new
// one rises into place, and the cell eases between the two widths (Didot's figures are not all
// one width, so a plain swap would jolt the digits beside it).
function Digit({ value, delay }) {
  const [s, setS] = useState({ cur: value, prev: null, n: 0 });
  if (s.cur !== value) setS({ cur: value, prev: s.cur, n: s.n + 1 });
  const cell = useRef(null);
  const glyph = useRef(null);
  const [width, setWidth] = useState(null);

  // Kept in em so the cell still fits when the clock's size follows the window.
  useLayoutEffect(() => {
    const measure = () => {
      if (!cell.current || !glyph.current) return;
      const size = parseFloat(getComputedStyle(cell.current).fontSize);
      setWidth(glyph.current.getBoundingClientRect().width / size);
    };
    measure();
    document.fonts?.ready.then(measure);
  }, [s.cur]);

  const done = n => setS(x => (x.n === n ? { ...x, prev: null } : x));
  // animationend never comes in a background tab or with reduced motion, so a timer backs it up.
  useEffect(() => {
    if (s.prev === null) return;
    const timer = setTimeout(() => done(s.n), 1200 + delay);
    return () => clearTimeout(timer);
  }, [s.n, s.prev, delay]);
  return (
    <span
      ref={cell}
      className="digit bare-char"
      style={{ width: width ? `${width}em` : undefined, '--d': `${delay}ms` }}
    >
      {s.prev !== null && (
        <span key={`o${s.n}`} className="digit__out" aria-hidden="true" onAnimationEnd={() => done(s.n)}>
          {s.prev}
        </span>
      )}
      <span key={`i${s.n}`} ref={glyph} className={s.n ? 'digit__in' : 'digit__still'}>{s.cur}</span>
    </span>
  );
}

// A run of figures, each turning on its own. When several change at once (09:59 → 10:00) they
// turn right to left, like a carry; `after` is how many figures to the right of this run turn first.
export function Ticker({ text, className, after = 0 }) {
  const chars = [...text];
  return (
    <span className={className}>
      {chars.map((c, i) => <Digit key={i} value={c} delay={(chars.length - 1 - i + after) * 70} />)}
    </span>
  );
}
