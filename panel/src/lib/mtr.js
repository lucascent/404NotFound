import { MessageError } from '../i18n/language.js';
import { ip4addr, ip6addr, statisticsTarget } from './validate.js';

export function mtrTarget(value, family) {
  if (typeof value !== 'string' || !['4', '6'].includes(family)) return false;
  if (value.includes(':')) {
    const [address, zone, ...rest] = value.split('%');
    return family === '6' && ip6addr(address) && rest.length === 0 &&
      (zone === undefined || /^[a-z0-9_][a-z0-9_.-]{0,14}$/i.test(zone));
  }
  if (ip4addr(value)) return family === '4' && value.split('.').every(octet => octet === String(Number(octet)));
  return statisticsTarget(value);
}

export const mtrNumber = (value, max) =>
  /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= max;

// The device sends the job state on its own line. A report belongs to the
// target recorded by mtr, even when the form has since changed.
export function parseMtrStatus(text) {
  const newline = text.indexOf('\n');
  const status = (newline < 0 ? text : text.slice(0, newline)).trim();
  if (['idle', 'running', 'missing'].includes(status)) return { phase: status };
  const match = /^done (\d+)$/.exec(status);
  if (!match) throw new MessageError('无法识别路由器返回的 MTR 状态。');
  const raw = newline < 0 ? '' : text.slice(newline + 1).trim();
  const code = Number(match[1]);
  if (code !== 0) return { phase: code === 143 ? 'stopped' : 'failed', code, raw };

  let report;
  try { report = JSON.parse(raw)?.report; } catch { /* Preserve the native output for inspection. */ }
  if (!Array.isArray(report?.hubs) || typeof report?.mtr?.dst !== 'string' ||
      !report.hubs.every(hub => Number.isInteger(hub?.count) && hub.count > 0 && typeof hub.host === 'string'))
    return { phase: 'invalid', raw };

  const rows = report.hubs.map(hub => {
    const sent = Number.isInteger(hub.Snt) && hub.Snt >= 0 ? hub.Snt : null;
    const loss = sent > 0 && Number.isFinite(hub['Loss%']) ? hub['Loss%'] : null;
    const hasReply = sent > 0 && loss != null && loss < 100 && hub.host !== '???';
    const time = key => hasReply && Number.isFinite(hub[key]) && hub[key] >= 0 ? hub[key] : null;
    return {
      id: hub.count, host: hub.host, loss, sent, last: time('Last'), avg: time('Avg'),
      best: time('Best'), worst: time('Wrst'), stdev: time('StDev'),
    };
  });
  return { phase: 'done', raw, target: report.mtr.dst, rows };
}
