import { tr, msg, resolveMessage } from '../i18n/language.js';
import {
  Children, Fragment, createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Glass } from '../components/Glass.jsx';
import { IconAlert, IconCheck, IconClose } from '../components/icons.jsx';
import { captureLayer, playExit } from './dissolve.js';
import { useMedia } from '../lib/hooks.js';
import { trapTab, useSheetSwipe } from './sheet.js';
import { watchRows } from './rowMotion.js';
import { guardIssueText, guardLink } from '../lib/serviceGuard.js';
import { openPanelSettings } from '../lib/ubus.js';

const Feedback = createContext(null);
export const useFeedback = () => useContext(Feedback);
const activeModals = [];
const buttonsIn = (nodes) => Children.toArray(nodes).flatMap((n) => n.type === Fragment ? buttonsIn(n.props.children) : [n]);
const destructive = (b) => ['danger', 'solid-danger'].includes(b.props?.variant) || /\bsbtn--(?:solid-)?danger\b/.test(b.props?.className || '');

export function GuardIssues({ issues, request }) {
  return <ul className="guard-issues">{issues.map((issue, index) => {
    const href = guardLink(issue.page);
    const open = event => {
      if ((event.button === 0 || event.button === 1) && !event.altKey && openPanelSettings(href)) event.preventDefault();
    };
    return <li key={index}>
      <strong>{guardIssueText(issue)}</strong>
      {issue.resource && <p>{tr('涉及资源')} · <span className="mono">{String(issue.resource)}</span></p>}
      {issue.owner && <p>{tr('当前使用者')} · {String(issue.owner)}</p>}
      {issue.level === 'switch' && request && <p>{request.action === 'enable'
        ? tr('关闭 {0} 的开机启动，启用 {1} 的开机启动。两者当前的运行状态会保留。', issue.owner, request.service)
        : tr('停止 {0} 并启动 {1}。两者的开机设置会保留。', issue.owner, request.service)}</p>}
      {href && <a className="sbtn" href={href} target="_blank" rel="noreferrer" onClick={open} onAuxClick={open}>{tr('打开相关设置')}</a>}
    </li>;
  })}</ul>;
}

export function Dialog({ title, wide, compact, actionSheet, tier = 'slab', children, footer, onClose, dirty = false }) {
  const dialog = useRef(null),
    titleId = useId(),
    handlers = useRef(null),
    dismissed = useRef(false);
  const feedback = useFeedback();
  const small = useMedia('(max-width: 560px)');
  const buttons = small ? buttonsIn(footer) : [];
  const danger = buttons.filter(destructive);
  const foot = small ? buttons.filter((b) => !destructive(b)) : footer;
  handlers.current = { onClose, dirty, feedback };
  const close = useCallback(async (slide) => {
    const h = handlers.current;
    if (!h.onClose) return false;
    if (
      !h.dirty ||
      (await h.feedback.confirm({
        title: msg('放弃这些修改？'),
        body: msg('关闭后，刚才填写的内容会丢失。'),
        action: msg('放弃修改'),
        danger: true,
      }))
    ) {
      // Swiped away on a phone: the sheet has already slid out, so it leaves without dust.
      if (typeof slide === 'function') {
        if (!await slide() || !dialog.current || !handlers.current.onClose) return false;
        dismissed.current = 'swipe';
      }
      h.onClose();
      return true;
    }
    return false;
  }, []);
  const swipe = useSheetSwipe(dialog, small && !!onClose, close);
  // Rows a field reveals or hides open and close in place (rowMotion.js).
  useLayoutEffect(() => watchRows(dialog.current?.querySelector(':scope > .dialog__body')), []);
  useLayoutEffect(() => {
    const node = dialog.current,
      previous = document.activeElement,
      root = document.getElementById('root');
    const previousModal = activeModals.at(-1);
    if (previousModal) previousModal.inert = true;
    root.inert = true;
    activeModals.push(node);
    const coarse = matchMedia('(pointer: coarse)').matches;
    const first = !coarse && (node.querySelector(
        '.dialog__body input:not(:disabled), .dialog__body textarea:not(:disabled), .dialog__body select:not(:disabled)',
      ) ||
      node.querySelector('.dialog__foot button:enabled'));
    (first || node).focus({ preventScroll: true });
    const key = (e) => {
      if (activeModals.at(-1) !== node) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
      }
      trapTab(e, node);
    };
    document.addEventListener('keydown', key, true);
    return () => {
      // The layer is still on the page here; React removes it right after this commit.
      // Every dialog leaves as dust, however it closed; only a swiped-away sheet does not.
      const mode = dismissed.current || 'dissolve';
      const shot = mode !== 'swipe' && captureLayer(node.parentElement);
      dismissed.current = false;
      queueMicrotask(() => playExit(shot, mode));
      document.removeEventListener('keydown', key, true);
      activeModals.splice(activeModals.indexOf(node), 1);
      root.inert = Boolean(activeModals.length);
      if (activeModals.at(-1)) activeModals.at(-1).inert = false;
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
    };
  }, [close]);
  return createPortal(
    <div className="dialog-layer">
      <div className="dialog-scrim" onClick={close} aria-hidden="true" />
      <Glass
        ref={dialog}
        tier={tier}
        set="pane"
        className={'dialog' + (wide ? ' dialog--wide' : compact ? ' dialog--compact' : '')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {small && onClose && <div className="grip-area" {...swipe} aria-hidden="true"><i className="dialog__grip" /></div>}
        {actionSheet ? <p className="action-list__name" id={titleId} {...swipe}>{title}</p> : <header className="dialog__head" {...swipe}>
          <h2 className="dialog__title" id={titleId}>
            {title}
          </h2>
          {onClose && (
            <button type="button" className="icon-btn" onClick={close} aria-label={tr('关闭')} title={tr('关闭')}>
              <IconClose size={16} />
            </button>
          )}
        </header>}
        <div className="dialog__body">{children}
          {danger.length > 0 && <div className="dialog__danger">{danger}</div>}
        </div>
        {(small ? foot.length > 0 : !!footer) && <footer className="dialog__foot">
          {small && onClose && buttons.length === 1 && buttons[0].props?.variant === 'primary' &&
            <button type="button" className="sbtn" onClick={() => close()}>{tr('取消')}</button>}
          {foot}
        </footer>}
      </Glass>
    </div>,
    document.body,
  );
}
export function FeedbackProvider({ children }) {
  const [feedbackMessage, setMessage] = useState(null),
    [historyWarning, setHistoryWarning] = useState(null),
    [question, setQuestion] = useState(null);
  const pending = useRef(null);
  const message = feedbackMessage?.kind === 'error' ? feedbackMessage : historyWarning || feedbackMessage;
  useEffect(() => {
    const report = (event) => setHistoryWarning({
      text: event.detail === 'quota' ? msg('配置记录空间不足，未能保存完整版本。') : msg('设置已保存，但这次操作未能写入配置记录。'),
      kind: 'error',
    });
    window.addEventListener('panel-history-warning', report);
    return () => window.removeEventListener('panel-history-warning', report);
  }, []);
  const toast = useCallback((text, kind = 'success') => setMessage({ text, kind }), []);
  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        pending.current?.(false);
        pending.current = resolve;
        setQuestion(options);
      }),
    [],
  );
  const answer = (ok) => {
    const resolve = pending.current;
    pending.current = null;
    setQuestion(null);
    resolve?.(ok);
  };
  useEffect(() => {
    if (message?.kind !== 'success') return;
    const timer = setTimeout(() => setMessage(null), 3000);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => () => pending.current?.(false), []);
  return (
    <Feedback.Provider value={{ toast, confirm }}>
      {children}
      {question && (
        <Dialog
          title={resolveMessage(question.title)}
          compact
          onClose={() => answer(false)}
          footer={
            <>
              <button className="sbtn" onClick={() => answer(false)}>
                {tr(question.dismissOnly ? '关闭' : '取消')}
              </button>
              {!question.dismissOnly && <button
                className={'sbtn sbtn--' + (question.danger ? 'solid-danger' : 'primary')}
                onClick={() => answer(true)}
              >
                {resolveMessage(question.action)}
              </button>}
            </>
          }
        >
          {resolveMessage(question.body)}
          {question.guardIssues && <GuardIssues issues={question.guardIssues} request={question.guardRequest} />}
        </Dialog>
      )}
      {message &&
        createPortal(
          <Glass
            tier="float"
            set="pane"
            className="toast"
            data-kind={message.kind}
            role={message.kind === 'error' ? 'alert' : 'status'}
          >
            <div className="toast__row">
              <span className="toast__icon">
                {message.kind === 'error' ? <IconAlert size={18} /> : <IconCheck size={18} />}
              </span>
              {resolveMessage(message.text)}
              <button
                className="icon-btn"
                title={tr('关闭提示')}
                aria-label={tr('关闭提示')}
                onClick={() => message === historyWarning ? setHistoryWarning(null) : setMessage(null)}
              >
                <IconClose size={15} />
              </button>
            </div>
          </Glass>,
          document.body,
        )}
    </Feedback.Provider>
  );
}
