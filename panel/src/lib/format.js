import { getLanguage, tr } from '../i18n/language.js';

export function panelDate(now, weekday) {
  const language = getLanguage();
  const monthDay = new Intl.DateTimeFormat(language, {
    month: language === 'en' ? 'short' : 'long', day: 'numeric',
  }).format(now);
  const day = new Intl.DateTimeFormat(language, { weekday }).format(now);
  return language === 'en' ? day + ', ' + monthDay : monthDay + (weekday === 'long' ? ' · ' : ' ') + day;
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

export function bytes(n, digits = 1) {
  let i = 0;
  let v = n;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 || v >= 100 ? 0 : digits)} ${UNITS[i]}`;
}

// A rate, split so the number can be set larger than its unit.
export function rate(bps) {
  const [value, unit] = bytes(bps).split(' ');
  return { value, unit: `${unit}/s` };
}

export function duration(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return tr('{0} 天 {1} 小时', d, h);
  if (h) return tr('{0} 小时 {1} 分', h, m);
  return tr('{0} 分钟', m);
}

export const percent = x => `${Math.round(x * 100)}%`;
