import { tr } from '../i18n/language.js';
import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { IconAlert, IconCaps, IconEye, IconEyeOff, IconLock } from './icons.jsx';

// What is typed, drawn again over the real input so each character can arrive on its own: a
// letter rises into place, a password dot pops up, a deleted dot shrinks away. The input stays
// the real one (focus, selection, autofill, password managers) with its own text made
// transparent. Letters are drawn in the input's own font, so its caret still lands between
// them; dots are not the browser's bullets, so a masked field draws its own caret.
// Characters that arrive together (a paste, a chosen suggestion, an input method's committed
// word) come in one after another rather than as a block.
let glyphId = 0;

function useGlyphs(value) {
  const [glyphs, setGlyphs] = useState(() => Array.from(value).map(ch => ({ id: ++glyphId, ch, state: 'still' })));
  const prev = useRef(value);
  useLayoutEffect(() => {
    const before = Array.from(prev.current);
    const after = Array.from(value);
    prev.current = value;
    if (before.join('') === after.join('')) return;
    setGlyphs(list => {
      const live = list.filter(g => g.state !== 'out');
      let head = 0;
      while (head < before.length && head < after.length && before[head] === after[head]) head++;
      let tail = 0;
      while (tail < before.length - head && tail < after.length - head
        && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
      const gone = live.slice(head, live.length - tail).map(g => ({ ...g, state: 'out' }));
      const added = after.slice(head, after.length - tail).map((ch, order) => ({ id: ++glyphId, ch, state: 'in', order }));
      return [...live.slice(0, head), ...gone, ...added, ...live.slice(live.length - tail)];
    });
  }, [value]);
  // A glyph on its way out is dropped once its motion is over.
  useEffect(() => {
    if (!glyphs.some(g => g.state === 'out')) return undefined;
    const timer = setTimeout(() => setGlyphs(list => list.filter(g => g.state !== 'out')), 180);
    return () => clearTimeout(timer);
  }, [glyphs]);
  return glyphs;
}

// `marked`: [from, to) of the characters an input method is still composing, underlined as the
// input itself would (its own text is transparent).
export function Mirror({ value, masked, caret, scroll, marked }) {
  const glyphs = useGlyphs(value);
  const box = useRef(null);
  const caretRef = useRef(null);
  // Letters follow the input's own scroll; dots, of another width, keep the caret in view.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!masked) { el.scrollLeft = scroll; return; }
    const c = caretRef.current;
    if (!c) return;
    const x = c.offsetLeft;
    if (x - el.scrollLeft > el.clientWidth - 4) el.scrollLeft = x - el.clientWidth + 4;
    else if (x < el.scrollLeft) el.scrollLeft = x;
  });
  let shown = 0;
  let placed = false;
  const out = [];
  for (const g of glyphs) {
    // The caret goes ahead of a dot on its way out, so it moves the moment the key is pressed.
    if (masked && !placed && caret === shown) {
      out.push(<i key="caret" ref={caretRef} className="glyph-caret" />);
      placed = true;
    }
    const live = g.state !== 'out';
    out.push(
      <span
        key={g.id}
        className="glyph"
        data-state={g.state}
        data-dot={masked ? '' : undefined}
        data-marked={live && marked && shown >= marked[0] && shown < marked[1] ? '' : undefined}
        style={g.order ? { '--i': g.order } : undefined}
      >
        {masked ? null : g.ch}
      </span>,
    );
    if (live) shown++;
  }
  if (masked && !placed && caret === shown) out.push(<i key="caret" ref={caretRef} className="glyph-caret" />);
  return <span ref={box} className="field__mirror" aria-hidden="true">{out}</span>;
}

// The input a Mirror is drawn over: its ref, and where its caret and scroll are, for the
// dots' own caret (null while text is selected or the input is not focused).
export function useMirrorInput(ref, value, masked) {
  const own = useRef(null);
  const [caret, setCaret] = useState(null);
  const [scroll, setScroll] = useState(0);
  const setRef = node => {
    own.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const track = () => {
    const el = own.current;
    if (!el) return;
    setScroll(el.scrollLeft);
    const focused = document.activeElement === el;
    setCaret(focused && el.selectionStart === el.selectionEnd ? el.selectionStart : null);
  };
  useLayoutEffect(track, [value, masked]);
  return { setRef, caret, scroll, track, untrack: () => setCaret(null) };
}

// A capsule of glass with its label inside: the label rests in the middle while the field is
// empty and lifts to the top edge once there is something to label.
export const Field = forwardRef(function Field({ icon, label, action, hint, id, ...input }, ref) {
  const auto = useId();
  const fieldId = id || auto;
  const masked = input.type === 'password';
  const value = String(input.value ?? '');
  const { setRef, caret, scroll, track, untrack } = useMirrorInput(ref, value, masked);
  return (
    <div className="field-wrap">
      <div className="field" data-icon={icon ? '' : undefined} data-action={action ? '' : undefined} data-masked={masked ? '' : undefined}>
        {icon && <span className="field__icon">{icon}</span>}
        <input
          ref={setRef}
          id={fieldId}
          className="field__input"
          {...input}
          onSelect={e => { track(); input.onSelect?.(e); }}
          onFocus={e => { track(); input.onFocus?.(e); }}
          onBlur={e => { untrack(); input.onBlur?.(e); }}
          onScroll={track}
          placeholder=" "
        />
        <label className="field__label" htmlFor={fieldId}>{label}</label>
        <Mirror value={value} masked={masked} caret={caret} scroll={scroll} />
        {action}
      </div>
      {hint}
    </div>
  );
});

export const PasswordField = forwardRef(function PasswordField({ label, ...input }, ref) {
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const readCaps = e => setCaps(Boolean(e.getModifierState?.('CapsLock')));
  return (
    <Field
      ref={ref}
      type={shown ? 'text' : 'password'}
      icon={<IconLock />}
      label={label}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      onKeyDown={readCaps}
      onKeyUp={readCaps}
      onBlur={() => setCaps(false)}
      action={(
        <button
          type="button"
          className="field__action"
          onClick={() => setShown(s => !s)}
          aria-label={shown ? tr('隐藏密码') : tr('显示密码')}
          aria-pressed={shown}
        >
          {shown ? <IconEyeOff /> : <IconEye />}
        </button>
      )}
      hint={caps ? <p className="field-hint" role="status"><IconCaps size={15} />{tr('大写锁定已打开')}</p> : null}
      {...input}
    />
  );
});

export function Button({ variant = 'primary', busy = false, block = true, className = '', children, ...rest }) {
  return (
    <button className={`btn btn--${variant}${block ? ' btn--block' : ''} ${className}`} aria-busy={busy || undefined} {...rest}>
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" className="switch__input" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Alert({ children }) {
  return (
    <div className="alert" role="alert">
      <IconAlert size={17} />
      <span>{children}</span>
    </div>
  );
}
