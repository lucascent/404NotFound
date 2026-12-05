import { getLanguage, tr } from '../i18n/language.js';
import { switchLanguage } from '../ui/langWave.js';
import { IconGlobe } from './icons.jsx';

// Each language is named in itself, so the switch reads the same whichever language the panel is
// in, and someone who can't read the current one can still find theirs.
const CHOICES = [
  { id: 'zh-CN', label: '中文', short: '中' },
  { id: 'en', label: 'English', short: 'EN' },
];

// One button that shows the current language and flips to the other. The two names sit on a
// drum, 中 on top and EN below, both in the same cell so the button keeps one width: changing
// turns the drum (to English it rolls up, back to Chinese it rolls down), the button gives under
// the press like a drop, and the new language spreads across the page from it (ui/langWave.js).
export function LangSwitch({ compact }) {
  const language = getLanguage();
  const current = CHOICES.find(c => c.id === language) ?? CHOICES[0];
  const next = CHOICES.find(c => c !== current);
  const label = tr('界面语言：{0}。切换到 {1}', current.label, next.label);
  return (
    <button
      type="button"
      className={compact ? 'chip lang lang--compact' : 'chip lang'}
      aria-label={label}
      title={label}
      onClick={e => switchLanguage(next.id, e.currentTarget)}
    >
      {!compact && <IconGlobe size={15} />}
      <span className="lang__drum" aria-hidden="true">
        {CHOICES.map(c => (
          <span key={c.id} className="lang__face" lang={c.id} data-at={c === current ? 'here' : c === CHOICES[0] ? 'above' : 'below'}>
            {compact ? c.short : c.label}
          </span>
        ))}
      </span>
    </button>
  );
}
