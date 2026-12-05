// A wallpaper of the user's own: the picture is shown from an object URL and its luminance map is
// made in the browser once, so the glass and the type on the picture read it exactly as they read
// the built-in frames. ownWallpaper.js keeps the picture the user chose and calls this with it;
// the id it gets back goes to scene.setBackground(id).
import { generateLuminanceMap } from '../lib/wallpaperLuminance.js';
import { forgetBackground, registerBackground } from './backgrounds.js';
import { forgetLuminanceMap, registerLuminanceMap } from './maps.js';

let count = 0;

// file: a File or Blob. map: a map saved earlier for this file (generateLuminanceMap's result),
// to skip making it again. thumb: a small copy of the picture (256px), for the scene to read its
// pixels from and for the picker; without one the picture itself is read.
export async function prepareCustomBackground(file, { id = `custom-${++count}`, map, thumb } = {}) {
  const luma = map || (await generateLuminanceMap(file));
  const url = URL.createObjectURL(file);
  const small = thumb ? URL.createObjectURL(thumb) : url;
  registerBackground(id, { large: url, thumb: small });
  registerLuminanceMap(id, luma);
  return {
    id,
    map: luma,
    // Once the picture is off the screen for good: its id is not to be shown again.
    release: () => {
      URL.revokeObjectURL(url);
      if (small !== url) URL.revokeObjectURL(small);
      forgetBackground(id);
      forgetLuminanceMap(id);
    },
  };
}
