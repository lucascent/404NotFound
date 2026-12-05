// The luminance map of each wallpaper frame (README「壁纸亮暗地图」), fetched the first time the
// frame is shown and kept for the next few. The built-in maps live in assets/wallpaper-luminance/
// and go through the bundler, so a production build carries them as hashed files; a wallpaper of
// the user's own brings its map from generateLuminanceMap(file) (customWallpaper.js).
import { decodeLuminancePng } from '../lib/wallpaperLuminancePng.js';

const files = import.meta.glob('../../assets/wallpaper-luminance/*-luma.png', {
  query: '?url',
  import: 'default',
  eager: true,
});
const URLS = new Map(Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'-luma.png'.length), url]));

const own = new Map();
const cache = new Map();
// Two frames crossfade at most; the rest is for going back and forth between wallpapers.
const KEEP = 4;

export const luminanceMapUrl = id => URLS.get(id) || null;

export function registerLuminanceMap(id, map) {
  if (!map || !(map.data instanceof Uint8Array) || map.data.length !== map.width * map.height) {
    throw new TypeError('Expected { width, height, data: Uint8Array } from generateLuminanceMap()');
  }
  own.set(id, map);
  cache.delete(id);
}
export function forgetLuminanceMap(id) {
  own.delete(id);
  cache.delete(id);
}

// A PNG this module cannot inflate itself (not 8-bit grey, or no DecompressionStream): through a
// canvas, red channel. Grey PNGs carry no colour profile, so the values come through unchanged.
async function viaCanvas(bytes) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = x.getImageData(0, 0, c.width, c.height).data;
  const data = new Uint8Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
  return { width: c.width, height: c.height, data };
}

async function fetchMap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  try {
    return await decodeLuminancePng(bytes);
  } catch {
    return viaCanvas(bytes);
  }
}

export function loadLuminanceMap(id) {
  let loading = cache.get(id);
  if (loading) {
    cache.delete(id);
  } else if (own.has(id)) {
    loading = Promise.resolve(own.get(id));
  } else if (URLS.has(id)) {
    loading = fetchMap(URLS.get(id));
    loading.catch(() => cache.delete(id));
  } else {
    return Promise.reject(new Error(`no luminance map for "${id}"`));
  }
  cache.set(id, loading);
  while (cache.size > KEEP) cache.delete(cache.keys().next().value);
  return loading;
}
