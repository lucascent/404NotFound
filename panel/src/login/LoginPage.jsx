import { panelDate } from '../lib/format.js';
import { getLanguage, tr } from '../i18n/language.js';
import { PanelSignature } from '../components/PanelSignature.jsx';
import { Glass } from '../components/Glass.jsx';
import { LangSwitch } from '../components/LangSwitch.jsx';
import { Mark } from '../components/Mark.jsx';
import { IconImage, IconMoon, IconSun } from '../components/icons.jsx';
import { Swatches } from '../components/Wallpapers.jsx';
import { Ticker } from '../components/Ticker.jsx';
import { Glyphs } from '../components/Glyphs.jsx';
import { LoginCard } from './LoginCard.jsx';

const PHASES = { night: '夜晚', dawn: '日出', morning: '上午', day: '白天', evening: '午后', dusk: '日落' };

// By the clock, except that the sun going down makes it evening.
function greetingAt(now, phase) {
  const h = now.getHours();
  if (h < 5 || h >= 23) return tr('夜深了');
  if (h < 11) return tr('早上好');
  if (h < 13) return tr('中午好');
  if (h < 18) return phase === 'dusk' || phase === 'night' ? tr('傍晚好') : tr('下午好');
  return tr('晚上好');
}

// The clock uses the frosted plate from the bare tier. In Chinese, the greeting and panel name
// run vertically beside the date and time. Text colours come from the plate's material.
function Hero({ now, phase }) {
  const language = getLanguage();
  const date = panelDate(now, 'long');
  const pad = n => String(n).padStart(2, '0');
  return (
    <Glass tier="bare" set="clock" className={language === 'zh-CN' ? 'hero hero--vertical' : 'hero'}>
      <p className="hero__date"><Glyphs text={date} /></p>
      <p className="hero__time">
        <Ticker className="hero__h" text={pad(now.getHours())} after={2} />
        <span className="hero__colon bare-char">:</span>
        <Ticker className="hero__m" text={pad(now.getMinutes())} />
      </p>
      <p className="hero__greeting"><Glyphs text={greetingAt(now, phase)} /></p>
      <p className="hero__tagline"><Glyphs text={tr('路由器管理')} /></p>
    </Glass>
  );
}

function WallpaperPicker({ wallpaper, onChoose }) {
  return (
    <Glass tier="float" className="picker">
      <div className="picker__row"><Swatches wallpaper={wallpaper} onChoose={onChoose} /></div>
    </Glass>
  );
}

// The sign-in page: the time on the picture to the left, the sign-in card to the right, the
// wallpaper picker, its credit and the build signature below.
export function LoginPage({ now, phase, wallpaper, onWallpaper, onSignedIn, expired }) {
  const night = phase === 'night' || phase === 'dusk';
  const dynamic = new Set(wallpaper.solar.map(f => f.i)).size > 1;
  return (
    <div className="page">
      <header className="topbar">
        <Glass tier="bare" className="brand"><Mark size={30} /><span>OpenWrt</span></Glass>
        <div className="topbar__end">
          <Glass tier="float" className="seg">
            <div className="seg__row"><LangSwitch /></div>
          </Glass>
        </div>
      </header>
      <main className="stage">
        <Hero now={now} phase={phase} />
        <LoginCard onSignedIn={onSignedIn} expired={expired} />
      </main>
      {/* The credit sits on the signature's line; the picker floats above the signature. */}
      <footer className="footer">
        {/* A wallpaper of one frame does not change with the hour, so it says nothing about the
            hour: a picture and its credit. One that follows the sun says where the sun is. */}
        <Glass tier="bare" as="p" glyphs data-quiet="" className="credit">
          <span className="bare-char credit__icon">
            {!dynamic ? <IconImage size={13} /> : night ? <IconMoon size={13} /> : <IconSun size={13} />}
          </span>
          <span><Glyphs text={dynamic
            ? tr('{0} · {1} · 随时间变化', tr(wallpaper.credit), tr(PHASES[phase]))
            : tr(wallpaper.credit)} /></span>
        </Glass>
        <WallpaperPicker wallpaper={wallpaper} onChoose={onWallpaper} />
        <PanelSignature />
      </footer>
    </div>
  );
}
