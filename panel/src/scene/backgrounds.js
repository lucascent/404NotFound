// The wallpapers. Each is a set of frames; `solar` is the sun position each frame stands for, and
// the frame shown is the one drawn for the sun as it is now (sun.js). Frame ids are
// `${wallpaper}-${frame}`. For now every wallpaper is a single picture, the same at every hour.
const STILL = [{ i: 0, a: 0, z: 90 }, { i: 0, a: 0, z: 270 }];

export const WALLPAPERS = [
  // Two Sown renders. scripts/wallpaper-still.mjs resizes the full-resolution
  // exports in design-assets/wallpapers/{bloom,ginkgo}.jpg (npm run wallpapers).
  { id: 'bloom', name: '红叶', credit: '红叶壁纸', swatch: 0, solar: STILL },
  { id: 'ginkgo', name: '银杏', credit: '银杏壁纸', swatch: 0, solar: STILL },
  // Two soft gradients drawn in code by scripts/wallpaper-render/gradients.mjs; their 6K masters
  // are in ../design-assets/wallpapers.
  { id: 'prism', name: '虹彩', credit: '虹彩渐变壁纸', swatch: 0, solar: STILL },
  { id: 'wave', name: '碧波', credit: '碧波渐变壁纸', swatch: 0, solar: STILL },
  // No picture: one warm light grey.
  { id: 'plain', name: '纯色', credit: '纯色背景', swatch: 0, solar: STILL },
];

export const DEFAULT_WALLPAPER = 'prism';
export const wallpaperById = id => WALLPAPERS.find(w => w.id === id) || WALLPAPERS[0];

const BASE = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';

// Pictures that are not built in (a wallpaper of the user's own, customWallpaper.js), by id.
const own = new Map();
export function registerBackground(id, { large, thumb = large }) {
  own.set(id, { large, thumb });
}
export function forgetBackground(id) {
  own.delete(id);
}

// scene.js asks for 'thumb' (pixels it reads) and 'large' (what is shown).
export const srcOf = (frameId, size) => own.get(frameId)?.[size === 'thumb' ? 'thumb' : 'large']
  ?? `${BASE}wallpapers/${frameId}${size === 'thumb' ? '-thumb' : ''}.jpg`;
