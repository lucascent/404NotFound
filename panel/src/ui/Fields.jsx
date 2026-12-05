import { tr } from '../i18n/language.js';
import { createContext, forwardRef, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Mirror, useMirrorInput } from '../components/controls.jsx';
import { Glass } from '../components/Glass.jsx';
import { NavPill } from '../components/NavPill.jsx';
import { IconChevron, IconEye, IconEyeOff, IconList, IconPlus, IconClose } from '../components/icons.jsx';
import { describeError } from '../lib/ubus.js';
import { indentKeyDown } from './tabIndent.js';
import { rippleSwap } from './switchMotion.js';
import { columnTops, columnsGlide, entryCopy, entryIn, entryOut } from './listMotion.js';

const RowContext = createContext({});
const RowLabelContext = createContext(null);
export function FormRow({ label, hint, error, changed, children, field, stack }) {
  const id = useId(),
    hintId = id + '-hint',
    errorId = id + '-error';
  return (
    <div
      className={stack ? 'frow frow--stack' : 'frow'}
      data-field={field}
      data-invalid={error ? '' : undefined}
      data-changed={changed ? '' : undefined}
    >
      <div>
        <label className="frow__label" htmlFor={id} id={id + '-label'}>
          {label}
        </label>
        {hint && (
          <span className="frow__hint" id={hintId}>
            {hint}
          </span>
        )}
      </div>
      <div className="frow__control">
        <RowContext.Provider
          value={{
            id,
            'aria-invalid': Boolean(error) || undefined,
            'aria-describedby': [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined,
          }}
        >
          <RowLabelContext.Provider value={label}>{children}</RowLabelContext.Provider>
        </RowContext.Provider>
        {error && (
          <span className="frow__error" id={errorId}>
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
export const Input = forwardRef(function Input({ onChange, numeric, mono, wide, className = '', ...props }, ref) {
  const row = useContext(RowContext);
  return (
    <input
      ref={ref}
      {...row}
      className={[
        'input',
        numeric && 'input--short',
        mono && 'input--mono',
        wide && 'input--wide',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      inputMode={numeric ? 'numeric' : undefined}
      enterKeyHint={props.type === 'search' ? 'search' : undefined}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      onChange={(e) => onChange?.(e.target.value)}
      {...props}
    />
  );
});
export function Select({ options, value, onChange, ...props }) {
  const row = useContext(RowContext);
  return (
    <span className="select">
      <select
        {...row}
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...props}
      >
        {options.map((o) => {
          const [v, label] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={v} value={v}>
              {label}
            </option>
          );
        })}
      </select>
    </span>
  );
}
// `code` textareas (and `indent` ones, e.g. raw config fields) take Tab as indentation.
export function TextArea({ onChange, code, indent = code, onKeyDown, ...props }) {
  return (
    <textarea
      {...useContext(RowContext)}
      className={'input' + (code ? ' input--code' : '')}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      data-tab-indent={indent ? '' : undefined}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (indent && !e.defaultPrevented) indentKeyDown(e);
      }}
      {...props}
    />
  );
}
// Typed characters arrive one by one as on the sign-in card (controls.jsx Mirror): letters rise
// into place, password dots pop up and shrink away.
export function Password({ onChange, onSelect, onFocus, onBlur, ...props }) {
  const [visible, setVisible] = useState(false);
  const masked = !visible;
  const value = String(props.value ?? '');
  const { setRef, caret, scroll, track, untrack } = useMirrorInput(null, value, masked);
  return (
    <span className="input-action input-mirrored" data-masked={masked ? '' : undefined}>
      <Input
        ref={setRef}
        type={visible ? 'text' : 'password'}
        autoComplete="off"
        onChange={onChange}
        onSelect={(e) => { track(); onSelect?.(e); }}
        onFocus={(e) => { track(); onFocus?.(e); }}
        onBlur={(e) => { untrack(); onBlur?.(e); }}
        onScroll={track}
        {...props}
      />
      <Mirror value={value} masked={masked} caret={caret} scroll={scroll} />
      <button
        type="button"
        className="icon-btn"
        aria-label={visible ? tr('隐藏密码') : tr('显示密码')}
        title={visible ? tr('隐藏密码') : tr('显示密码')}
        aria-pressed={visible}
        onClick={() => setVisible(!visible)}
      >
        {visible ? <IconEyeOff size={16} /> : <IconEye size={16} />}
      </button>
    </span>
  );
}
export function Toggle({ checked, onChange, label = tr('启用'), ...props }) {
  const rowLabel = useContext(RowLabelContext);
  const showLabel = label != null && label !== rowLabel;
  const Wrapper = showLabel ? 'label' : 'span';
  return (
    <Wrapper className="switch">
      <input
        {...useContext(RowContext)}
        {...props}
        role="switch"
        type="checkbox"
        className="switch__input"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {showLabel && <span>{label}</span>}
    </Wrapper>
  );
}
export function DynamicList({ values, onChange, label, list, suggestions, inputMode, type, autoCapitalize = 'none' }) {
  const row = useContext(RowContext);
  const box = useRef(null);
  // Each entry keeps its key while the ones around it come and go, so 移除 takes out that entry's
  // row (and its copy can fold where it stood) instead of shifting every value up a row.
  const keys = useRef({ n: 0, list: [] }).current;
  while (keys.list.length < values.length) keys.list.push(keys.n++);
  if (keys.list.length > values.length) keys.list.length = values.length;
  const pending = useRef(null);
  const rowAt = (k) => box.current?.querySelector(`:scope > [data-key="${k}"]`);
  const add = () => {
    pending.current = { added: values.length, tops: columnTops(box.current) };
    onChange([...values, '']);
  };
  const remove = (i) => {
    const el = rowAt(keys.list[i]);
    pending.current = { ghost: entryCopy(el), next: el?.nextElementSibling, at: i, tops: columnTops(box.current) };
    keys.list.splice(i, 1);
    onChange(values.filter((_, j) => j !== i));
  };
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    if (p.added != null) {
      const el = rowAt(keys.list[p.added]);
      entryIn(el);
      columnsGlide(box.current, p.tops);
      el?.querySelector('input')?.focus({ preventScroll: true });
    } else {
      entryOut(p.ghost, p.next);
      columnsGlide(box.current, p.tops);
      // Focus stays in the list: on the entry that moved up into its place, else the one above,
      // else the add button.
      const k = keys.list[Math.min(p.at, keys.list.length - 1)];
      const to = k != null ? rowAt(k)?.querySelector('button') : box.current?.querySelector(':scope > .sbtn');
      to?.focus({ preventScroll: true });
    }
  });
  return (
    <div className="dynamic-list" ref={box}>
      {values.map((v, i) => (
        <div className="dynamic-list__row" key={keys.list[i]} data-key={keys.list[i]}>
          <Input
            id={i ? row.id + '-' + i : row.id}
            aria-label={label + ' ' + (i + 1)}
            value={v}
            inputMode={inputMode}
            autoCapitalize={autoCapitalize}
            type={type}
            list={list}
            onChange={(s) => onChange(values.map((x, j) => (i === j ? s : x)))}
          />
          <IconButton
            label={tr('移除第 {0} 项', i + 1)}
            icon={IconClose}
            onClick={() => remove(i)}
          />
        </div>
      ))}
      <Button aria-label={tr('添加{0}', label)} id={!values.length ? row.id : undefined} onClick={add}>
        <IconPlus size={15} />
        {tr('添加')}
      </Button>
      {list && (
        <datalist id={list}>
          {suggestions?.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </datalist>
      )}
    </div>
  );
}
export function Button({ variant, busy, disabled, children, ...props }) {
  return (
    <button
      type="button"
      className={'sbtn' + (variant ? ' sbtn--' + variant : '')}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      {children}
    </button>
  );
}
// A busy icon turns; when the work ends it doesn't snap back but finishes its turn and slows to
// a stop, always at least one whole turn, so even a quick reply reads as done.
const TURN = 760;
function useSpin(ref, busy) {
  const spin = useRef(null);
  useLayoutEffect(() => {
    const svg = ref.current?.querySelector('svg');
    if (!svg?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cur = spin.current;
    if (busy) {
      if (cur?.id === 'spin') return;
      cur?.cancel();
      const a = svg.animate([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: TURN, iterations: Infinity });
      a.id = 'spin';
      spin.current = a;
    } else if (cur?.id === 'spin') {
      const t = Number(cur.currentTime) || 0;
      const angle = ((t % TURN) / TURN) * 360;
      const to = t < TURN * 0.6 ? 720 : 360;
      cur.cancel();
      spin.current = svg.animate([{ rotate: angle + 'deg' }, { rotate: to + 'deg' }], {
        duration: 260 + ((to - angle) / 360) * 420,
        easing: 'cubic-bezier(.15, .7, .3, 1)',
      });
    }
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
}
export function IconButton({ icon: Icon, label, danger, busy, ...props }) {
  const ref = useRef(null);
  useSpin(ref, busy);
  return (
    <button
      ref={ref}
      type="button"
      className="icon-btn"
      aria-label={label}
      title={label}
      data-danger={danger ? '' : undefined}
      disabled={busy}
      data-busy={busy ? '' : undefined}
      aria-busy={busy || undefined}
      {...props}
    >
      <Icon size={16} />
    </button>
  );
}
// `float` is for a Segmented placed straight on the wallpaper (outside any tile): it gets the
// glass capsule the page tabs use, since a well tint alone disappears into the picture, and acts
// as they do: the drop leaves its wake on the options it passes, and the cards below change with
// the same ripple (ui/switchMotion.js).
export function Segmented({ options, value, onChange, label, float, ...props }) {
  const row = useContext(RowContext);
  const group = (
    <div
      className="segmented"
      role="group"
      aria-label={label}
      aria-labelledby={!label && row.id ? row.id + '-label' : undefined}
      {...props}
    >
      <NavPill at={value} item="button" mark='[aria-pressed="true"]' className="seg__pill" stretch lens={float} />
      {options.map((o, i) => {
        const [v, name] = Array.isArray(o) ? o : [o, o];
        return (
          <button
            type="button"
            key={v}
            id={i === 0 ? row.id : undefined}
            aria-pressed={v === value}
            onClick={(e) => (float && v !== value ? rippleSwap(e.currentTarget, () => onChange(v)) : onChange(v))}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
  return float ? (
    <Glass tier="float" set="pane" className="seg segmented--float">
      {group}
    </Glass>
  ) : (
    group
  );
}
export const Toolbar = ({ children }) => <div className="toolbar">{children}</div>;
export function Badge({ kind, children }) {
  return <span className={'badge' + (kind ? ' badge--' + kind : '')}>{children}</span>;
}
export function ZoneBadge({ name }) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 0);
  return (
    <Badge>
      <i className="zone-dot" style={{ backgroundColor: 'oklch(72% .13 ' + hue + ')' }} />
      {name}
    </Badge>
  );
}
export function More({ title = tr('高级设置'), children }) {
  return (
    <details className="more">
      <summary>
        <IconChevron size={14} />
        {title}
      </summary>
      {children}
    </details>
  );
}
export function Empty({ icon: Icon = IconList, children, onAdd, actions }) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon size={22} />
      </span>
      <p>{children}</p>
      {actions}
      {onAdd && <Button onClick={onAdd}>{tr('添加')}</Button>}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <span className="loading__dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {tr('正在读取…')}
    </div>
  );
}
export function ReadError({ error, retry }) {
  return (
    <div className="read-error">
      <Alert>
        <span title={error?.detail}>{describeError(error)}</span>
      </Alert>
      <Button onClick={retry}>{tr('重试')}</Button>
    </div>
  );
}
