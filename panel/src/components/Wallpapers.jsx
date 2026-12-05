import { useRef, useState } from 'react';
import { msg, tr } from '../i18n/language.js';
import { srcOf, WALLPAPERS } from '../scene/backgrounds.js';
import { OWN_WALLPAPER, setOwnWallpaper, useOwnWallpaper } from '../scene/ownWallpaper.js';
import { useFeedback } from '../ui/Feedback.jsx';
import { IconPlus } from './icons.jsx';

// The last swatch is the user's own picture. Empty, it is a plus that asks for one. With a
// picture it is a swatch like the others, and once that picture is the wallpaper the plus comes
// back over it: pressing it again asks for another picture.
function OwnSwatch({ chosen, onChoose }) {
  const own = useOwnWallpaper();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  const replacing = Boolean(own) && chosen;
  const label = !own ? tr('添加自定义壁纸') : replacing ? tr('更换自定义壁纸') : tr(OWN_WALLPAPER.name);

  const picked = async e => {
    const file = e.target.files[0];
    // The same file can be chosen again after it failed.
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const { kept } = await setOwnWallpaper(file);
      onChoose(OWN_WALLPAPER.id);
      if (!kept) toast(msg('壁纸已换上。此浏览器无法保存图片，刷新页面后需要重新选择。'), 'error');
    } catch {
      toast(msg('无法读取这张图片。请换一张 JPG、PNG 或 WebP 图片。'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="swatch swatch--own"
        aria-pressed={own ? chosen : undefined}
        aria-busy={busy || undefined}
        aria-label={label}
        title={label}
        data-empty={own === null ? '' : undefined}
        disabled={busy || own === undefined}
        style={own ? { backgroundImage: `url(${srcOf(own.id, 'thumb')})` } : undefined}
        onClick={() => (own && !chosen ? onChoose(OWN_WALLPAPER.id) : input.current.click())}
      >
        <IconPlus size={15} />
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={picked} />
    </>
  );
}

// The wallpapers on offer, as round swatches. One with several frames follows the sun by itself;
// this only picks the scene. Drawn straight on whatever holds it, so it can sit on a pane as well
// as on its own piece of glass; what holds it may size the swatches (.side__foot in shell.css).
export function Swatches({ wallpaper, onChoose }) {
  return (
    <div className="swatches" role="group" aria-label={tr('壁纸')}>
      {WALLPAPERS.map(w => (
        <button
          key={w.id}
          type="button"
          className="swatch"
          aria-pressed={w.id === wallpaper.id}
          aria-label={tr(w.name)}
          title={tr(w.name)}
          style={{ backgroundImage: `url(${srcOf(`${w.id}-${w.swatch}`, 'thumb')})` }}
          onClick={() => onChoose(w.id)}
        />
      ))}
      <OwnSwatch chosen={wallpaper.id === OWN_WALLPAPER.id} onChoose={onChoose} />
    </div>
  );
}
