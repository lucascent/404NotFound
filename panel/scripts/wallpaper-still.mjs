#!/usr/bin/env node
// Cuts a still picture into a wallpaper frame for public/wallpapers: <id>-0.jpg, 1920px on the long
// side, and <id>-0-thumb.jpg, the 256px thumbnail the glass engine reads.
//   node scripts/wallpaper-still.mjs <picture> <id> [out directory]
// The picture is shrunk at 16 bits and dithered on the way back to 8, so soft out-of-focus
// backgrounds do not band. A photograph's own grain carries the dither through quality 90; a drawn
// gradient has no grain and needs 95 or more (wallpaper-render/gradients.mjs).
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const [input, id, out = fileURLToPath(new URL('../public/wallpapers/', import.meta.url))] = process.argv.slice(2);
if (!input || !id) throw new Error('Usage: node scripts/wallpaper-still.mjs <picture> <id> [out directory]');

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function cut(longSide, seed) {
  const image = sharp(resolve(input)).autoOrient().toColourspace('rgb16').removeAlpha();
  const { width, height } = await sharp(resolve(input)).autoOrient().metadata();
  const fit = width >= height ? { width: longSide } : { height: longSide };
  const { data, info } = await image.resize({ ...fit, kernel: 'lanczos3' }).raw({ depth: 'ushort' })
    .toBuffer({ resolveWithObject: true });
  const wide = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
  const rand = mulberry32(seed);
  const narrow = Buffer.alloc(wide.length);
  for (let i = 0; i < wide.length; i++) {
    const v = (wide[i] / 65535) * 255 + rand() - rand();
    narrow[i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
  }
  return sharp(narrow, { raw: { width: info.width, height: info.height, channels: info.channels } });
}

(await cut(1920, 1)).jpeg({ quality: 90 }).toFile(join(out, `${id}-0.jpg`))
  .then(() => cut(256, 2))
  .then(thumb => thumb.jpeg({ quality: 84 }).toFile(join(out, `${id}-0-thumb.jpg`)))
  .then(() => console.log(`${id}: ${join(out, id + '-0.jpg')} (+ thumb)`));
