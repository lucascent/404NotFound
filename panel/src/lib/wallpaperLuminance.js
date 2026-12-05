import { LINEAR } from '../scene/color.js';
export { luminanceMapToPng } from './wallpaperLuminancePng.js';

// Match the backdrop's --page in tokens.css when a wallpaper has transparent pixels.
const DEFAULT_BACKGROUND = '#16181d';
const DEFAULT_MAX_SIDE = 1920;
const STRIP_PIXELS = 262144;
const CANVAS_EDGE = 4096;

function pixelLight(rgba, index, background) {
  const alpha = rgba[index + 3];
  let r = rgba[index], g = rgba[index + 1], b = rgba[index + 2];
  if (alpha !== 255) {
    // Canvas stores premultiplied bytes. Round to that same precision in both decoders
    // before compositing over the opaque backdrop in sRGB.
    const a = alpha / 255, rest = 1 - a;
    r = Math.round(r * a) + Math.round(background[0] * rest);
    g = Math.round(g * a) + Math.round(background[1] * rest);
    b = Math.round(b * a) + Math.round(background[2] * rest);
  }
  return 0.2126 * LINEAR[r] + 0.7152 * LINEAR[g] + 0.0722 * LINEAR[b];
}

// Both adapters supply top-down, EXIF-oriented rows of 8-bit, straight-alpha sRGB pixels.
// A cell on a reduced map averages the light of all source pixels assigned to it.
export function mapLuminanceRows(sourceWidth, sourceHeight, readRows, {
  maxSide = DEFAULT_MAX_SIDE, background = DEFAULT_BACKGROUND,
} = {}) {
  if (!Number.isSafeInteger(maxSide) || maxSide < 1) throw new RangeError('maxSide must be a positive integer');
  if (typeof background !== 'string' || !/^#[0-9a-f]{6}$/i.test(background)) {
    throw new TypeError('background must be a #RRGGBB colour');
  }
  const matte = [1, 3, 5].map(offset => parseInt(background.slice(offset, offset + 2), 16));
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const data = new Uint8Array(width * height);
  const nativeSize = width === sourceWidth && height === sourceHeight;
  const xEdge = Array.from({ length: width + 1 }, (_, x) => Math.floor(x * sourceWidth / width));
  const sums = new Float64Array(width);
  let mapY = 0, firstY = 0, nextY = Math.floor(sourceHeight / height);

  // Read at most about 1 MiB of RGBA per strip, even when reducing a photo to a single cell.
  // Keep an unfinished map row's sums across strips.
  const rowsPerStrip = Math.max(1, Math.min(CANVAS_EDGE, Math.floor(STRIP_PIXELS / sourceWidth)));
  for (let top = 0; top < sourceHeight; top += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, sourceHeight - top);
    const rgba = readRows(top, rows);
    if (nativeSize) {
      for (let pixel = top * width, i = 0; pixel < (top + rows) * width; pixel++, i += 4) {
        data[pixel] = Math.round(255 * pixelLight(rgba, i, matte));
      }
      continue;
    }
    for (let row = 0; row < rows; row++) {
      let i = row * sourceWidth * 4;
      for (let x = 0; x < width; x++) {
        const stop = (row * sourceWidth + xEdge[x + 1]) * 4;
        for (; i < stop; i += 4) sums[x] += pixelLight(rgba, i, matte);
      }
      if (top + row + 1 !== nextY) continue;
      for (let x = 0; x < width; x++) {
        const pixels = (xEdge[x + 1] - xEdge[x]) * (nextY - firstY);
        data[mapY * width + x] = Math.round(255 * sums[x] / pixels);
      }
      sums.fill(0);
      mapY++;
      firstY = nextY;
      nextY = Math.floor((mapY + 1) * sourceHeight / height);
    }
  }
  return { width, height, data };
}

/** Generate a top-left, row-major 8-bit luminance map from a browser File or Blob. */
export async function generateLuminanceMap(file, options) {
  // Decode straight alpha first. In particular WebP can round differently when the decoder
  // premultiplies its channels before Canvas has a chance to convert them.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image', premultiplyAlpha: 'none' });
  try {
    const tileWidth = Math.min(CANVAS_EDGE, bitmap.width);
    const canvas = typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(tileWidth, 1) : document.createElement('canvas');
    canvas.width = tileWidth;
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
    if (!ctx) throw new Error('Cannot read wallpaper pixels with a 2D canvas');
    return mapLuminanceRows(bitmap.width, bitmap.height, (top, rows) => {
      if (canvas.height !== rows) canvas.height = rows;
      ctx.globalCompositeOperation = 'copy';
      // Panoramas can be wider than a browser's maximum Canvas dimension.
      const strip = bitmap.width > tileWidth ? new Uint8ClampedArray(bitmap.width * rows * 4) : null;
      for (let left = 0; left < bitmap.width; left += tileWidth) {
        const width = Math.min(tileWidth, bitmap.width - left);
        ctx.drawImage(bitmap, left, top, width, rows, 0, 0, width, rows);
        const tile = ctx.getImageData(0, 0, width, rows).data;
        if (!strip) return tile;
        for (let row = 0; row < rows; row++) {
          strip.set(tile.subarray(row * width * 4, (row + 1) * width * 4), (row * bitmap.width + left) * 4);
        }
      }
      return strip;
    }, options);
  } finally {
    bitmap.close();
  }
}
