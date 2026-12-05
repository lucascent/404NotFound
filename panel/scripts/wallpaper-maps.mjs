import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { WALLPAPERS } from '../src/scene/backgrounds.js';
import { luminanceMapToPng, mapLuminanceRows } from '../src/lib/wallpaperLuminance.js';

const sources = fileURLToPath(new URL('../public/wallpapers/', import.meta.url));
const assets = fileURLToPath(new URL('../assets/wallpaper-luminance/', import.meta.url));
const usage = 'Usage: npm run wallpaper:maps -- [image] [--out directory] [--max-side pixels] [--background "#RRGGBB"]';

async function generateFile(input, directory, options) {
  const { data, info } = await sharp(input).autoOrient().toColourspace('srgb').ensureAlpha()
    .raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  const stride = info.width * 4;
  const map = mapLuminanceRows(info.width, info.height,
    (top, rows) => data.subarray(top * stride, (top + rows) * stride), options);
  const png = await luminanceMapToPng(map);
  const name = basename(input, extname(input)) + '-luma.png';
  const destination = join(directory, name);
  const temporary = join(directory, '.' + name + '.' + randomUUID() + '.tmp');
  try {
    await writeFile(temporary, new Uint8Array(await png.arrayBuffer()), { flag: 'wx' });
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(name + '  ' + map.width + ' × ' + map.height);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' }, 'max-side': { type: 'string' }, background: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length > 1) throw new Error(usage);
  const single = positionals[0];
  const defaultDirectory = single ? dirname(resolve(single)) : assets;
  const directory = values.out ? resolve(values.out) : defaultDirectory;
  const files = single ? [resolve(single)] : WALLPAPERS.flatMap(({ id, solar }) =>
    Array.from(new Set(solar.map(frame => frame.i)), i => join(sources, id + '-' + i + '.jpg')));
  const options = {
    background: values.background,
    maxSide: values['max-side'] === undefined ? undefined : Number(values['max-side']),
  };
  await mkdir(directory, { recursive: true });
  for (const input of files) await generateFile(input, directory, options);
  console.log(files.length + ' map(s) in ' + directory);
}

main().catch(error => {
  console.error('wallpaper:maps: ' + error.message);
  process.exitCode = 1;
});
