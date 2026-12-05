import english from './en.json' with { type: 'json' };

const preference = 'openwrt-panel.lang';
const supported = value => value === 'en' || value === 'zh-CN';

export function preferredLanguage(stored, languages = []) {
  for (const tag of [stored, ...languages]) {
    if (/^en(?:-|$)/i.test(tag)) return 'en';
    if (/^zh(?:-|$)/i.test(tag)) return 'zh-CN';
  }
  return 'zh-CN';
}

function readLanguage() {
  if (typeof window === 'undefined') return 'zh-CN';
  let stored;
  try { stored = window.localStorage.getItem(preference); } catch { /* Storage may be unavailable. */ }
  return preferredLanguage(stored, window.navigator.languages ?? [window.navigator.language]);
}

let current = readLanguage();
const listeners = new Set();
export const getLanguage = () => current;

function applyLanguage(value) {
  if (current === value) return;
  current = value;
  for (const notify of listeners) notify();
}

export function setLanguage(value) {
  if (!supported(value)) return;
  try { globalThis.window?.localStorage.setItem(preference, value); } catch { /* Still applies to this tab. */ }
  applyLanguage(value);
}

function storageChanged(event) {
  if (event.key === preference || event.key === null) applyLanguage(readLanguage());
}

export function subscribeLanguage(notify) {
  if (!listeners.size) globalThis.window?.addEventListener('storage', storageChanged);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) globalThis.window?.removeEventListener('storage', storageChanged);
  };
}

// Only application messages enter the catalogue. Substitutions may contain user or device data.
export function formatMessage(language, key, ...values) {
  if (typeof key !== 'string') return key;
  let message = language === 'en' && Object.hasOwn(english, key) ? english[key] : key;
  if (typeof message === 'object' && message !== null) message = Number(values[0]) === 1 ? message.one : message.other;
  if (!values.length || typeof message !== 'string') return message;
  return message.replace(/\{(\d+)\}/g, (_, index) => String(values[index]));
}

export const tr = (key, ...values) => formatMessage(current, key, ...values);

export class MessageError extends Error {
  constructor(key, ...values) {
    super();
    this.key = key;
    this.values = values;
  }
  get message() { return tr(this.key, ...this.values); }
}

// Feedback and errors can outlive a language change. Keep their arguments until display.
export const resolveMessage = value => typeof value === 'function' ? value() : value;
export const msg = (key, ...values) => () => tr(key, ...values.map(resolveMessage));
