import { tr } from '../i18n/language.js';
import { bytes, rate } from '../lib/format.js';

// Pieces both chart kinds share: value and time wording, and the line sample used in legends.

export function format(n, unit) {
  if (unit === 'rate') {
    const r = rate(n);
    return r.value + ' ' + r.unit;
  }
  return unit === 'bytes' ? bytes(n) : Number(n.toFixed(2)) + (unit ? ' ' + unit : '');
}

export function ago(seconds) {
  if (seconds < 1) return tr('现在');
  if (seconds < 60) return tr('{0} 秒前', Math.round(seconds));
  return tr('{0} 分钟前', Number((seconds / 60).toFixed(1)));
}

export const Swatch = ({ look }) => (
  <svg className="chart__swatch" width="16" height="6" aria-hidden="true">
    <line className={'chart__line line-' + look} x1="1" x2="15" y1="3" y2="3" />
  </svg>
);
