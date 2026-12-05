// The one wallpaper of the user's own. It is kept in this browser (IndexedDB), like the choice of
// wallpaper itself: the sign-in page shows it before anyone has signed in, and a router's flash
// is no place for photographs. What is kept is a copy made here, not the file: turned upright,
// scaled down, and without the file's metadata (a phone's photo carries where it was taken).
import { useSyncExternalStore } from 'react';
import { generateLuminanceMap } from '../lib/wallpaperLuminance.js';
import { prepareCustomBackground } from './customWallpaper.js';

// Listed after the built-in wallpapers. One frame, the same at every hour.
export const OWN_WALLPAPER = {
  id: 'custom',
  name: '自定义壁纸',
  credit: '自定义壁纸',
  swatch: 0,
  solar: [{ i: 0, a: 0, z: 90 }, { i: 0, a: 0, z: 270 }],
};

// The built-in frames are 1920px; a picture of the user's own may fill a larger screen.
const LARGE = 2560;
const THUMB = 256;
// Safari on a phone draws nothing into a canvas of more than about 16.7 million pixels.
const CANVAS_AREA = 16e6;
// Transparent pixels show the backdrop's --page (tokens.css), as the luminance map assumes.
const MATTE = '#16181d';
// The picture leaving the screen is still drawn while the new one fades in over it.
const RELEASE_AFTER = 30000;

const DB = 'openwrt-panel.wallpaper';
const STORE = 'own';
const KEY = 'picture';

function withStore(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error || request.error); };
    };
  });
}

function canvasOf(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = MATTE;
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

// Scaled to `side` on its longer edge, never up. Halved on the way down: one large step skips
// source pixels, and a photograph comes out gritty.
function scaled(source, sourceWidth, sourceHeight, side) {
  const fit = Math.min(1, side / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * fit));
  const height = Math.max(1, Math.round(sourceHeight * fit));
  let from = source, w = sourceWidth, h = sourceHeight;
  while (w > width * 2) {
    // Smaller than a half at first for a picture so large that half of it is more than a canvas holds.
    const step = Math.min(0.5, Math.sqrt(CANVAS_AREA / (w * h)));
    w = Math.max(width, Math.round(w * step));
    h = Math.max(height, Math.round(h * step));
    from = canvasOf(from, w, h);
  }
  return canvasOf(from, width, height);
}

const jpeg = canvas => new Promise((resolve, reject) => {
  canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The picture could not be encoded'))), 'image/jpeg', 0.9);
});

// undefined until this browser's copy has been read, then null (none) or { id }: the id goes to
// scene.setBackground(id) and srcOf(id, 'thumb').
let own;
let reading = null;
const listeners = new Set();

function replace(prepared) {
  const before = own;
  own = prepared;
  listeners.forEach(notify => notify());
  if (before) setTimeout(before.release, RELEASE_AFTER);
}

function readOnce() {
  reading ||= withStore('readonly', store => store.get(KEY))
    .then(kept => (kept ? prepareCustomBackground(kept.image, { thumb: kept.thumb, map: kept.map }) : null))
    .catch(() => null)
    // A picture chosen while this was being read is the newer one.
    .then(prepared => {
      if (own === undefined) replace(prepared);
      else prepared?.release();
    });
}

function subscribe(notify) {
  listeners.add(notify);
  readOnce();
  return () => listeners.delete(notify);
}

export const useOwnWallpaper = () => useSyncExternalStore(subscribe, () => own);

// file: an image the browser can decode (it throws otherwise). The picture is ready to show when
// this resolves; `kept` is false when the browser would not store it, and it then lasts until
// the page is reloaded.
export async function setOwnWallpaper(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  let image, thumb;
  try {
    const large = scaled(bitmap, bitmap.width, bitmap.height, LARGE);
    [image, thumb] = await Promise.all([jpeg(large), jpeg(scaled(large, large.width, large.height, THUMB))]);
  } finally {
    bitmap.close();
  }
  // Made from the copy, so the map is of the very pixels on screen.
  const map = await generateLuminanceMap(image);
  replace(await prepareCustomBackground(image, { thumb, map }));
  try {
    await withStore('readwrite', store => store.put({ image, thumb, map }, KEY));
    return { kept: true };
  } catch {
    return { kept: false };
  }
}
