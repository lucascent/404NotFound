import { tr } from '../i18n/language.js';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Glass } from '../components/Glass.jsx';
import { Alert, Button, Field, PasswordField } from '../components/controls.jsx';
import { IconArrow, IconUser } from '../components/icons.jsx';
import { login, describeError } from '../lib/ubus.js';

const SHAKE = [
  { translate: '0 0' }, { translate: '-11px 0' }, { translate: '9px 0' },
  { translate: '-6px 0' }, { translate: '3px 0' }, { translate: '0 0' },
];

function Head({ title, desc }) {
  return (
    <header className="head">
      <p className="head__eyebrow" aria-hidden="true">OpenWrt</p>
      <h1 className="head__title">{title}</h1>
      {desc && <p className="head__desc">{desc}</p>}
    </header>
  );
}

// OpenWrt's administrator is root; the name can still be changed for routers set up otherwise.
function SignIn({ onDone, shake, expired }) {
  const [username, setUsername] = useState('root');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const passwordRef = useRef(null);
  const ready = username.trim() !== '' && password !== '';

  const submit = async e => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await login(username.trim(), password));
    } catch (err) {
      setError(err);
      if (err.code === 6) shake();
      setPassword('');
      passwordRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Head title={tr('登录')} desc={tr('输入管理密码，进入路由器管理面板')} />
      {expired && <Alert>{tr('登录已过期，重新登录后会回到刚才的页面。')}</Alert>}
      <form className="form" onSubmit={submit} noValidate>
        <Field
          icon={<IconUser />}
          label={tr('用户名')}
          name="username"
          value={username}
          onChange={e => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <PasswordField
          ref={passwordRef}
          label={tr('密码')}
          name="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
        />
        {error && <Alert>{describeError(error)}</Alert>}
        <Button type="submit" busy={busy} disabled={!ready}>
          {busy ? tr('正在登录') : tr('登录')}
          {!busy && <IconArrow size={18} />}
        </Button>
      </form>
    </>
  );
}

// The sign-in card: one slab of glass whose height follows what is in it, with a glare that
// follows the pointer. After sign-in, it passes the session to App.
export function LoginCard({ onSignedIn, expired }) {
  const slab = useRef(null);
  const inner = useRef(null);
  const [height, setHeight] = useState(null);

  useEffect(() => {
    const el = slab.current;
    if (!el || !matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined;
    let frame = 0;
    const move = e => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--gx', `${(e.clientX - r.left).toFixed(0)}px`);
        el.style.setProperty('--gy', `${(e.clientY - r.top).toFixed(0)}px`);
        el.dataset.glare = '';
      });
    };
    const leave = () => { cancelAnimationFrame(frame); delete el.dataset.glare; };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, []);

  useLayoutEffect(() => {
    const el = inner.current;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const shake = useCallback(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    slab.current?.animate(SHAKE, { duration: 440, easing: 'cubic-bezier(.36, .07, .19, .97)' });
  }, []);

  return (
    <Glass ref={slab} as="section" tier="slab" className="slab" style={height == null ? undefined : { height }}>
      <div ref={inner} className="slab__inner">
        <div className="step">
          <SignIn onDone={onSignedIn} shake={shake} expired={expired} />
        </div>
      </div>
    </Glass>
  );
}
