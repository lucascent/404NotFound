// A data PNG: one sample per pixel, no palette or colour profile to transform its values.
// CompressionStream is available in both the browser and the panel's Node runtime.
const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  return crc;
});

function pngChunk(type, payload) {
  const chunk = new Uint8Array(12 + payload.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length);
  chunk.set(new TextEncoder().encode(type), 4);
  chunk.set(payload, 8);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, 8 + payload.length)) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  view.setUint32(8 + payload.length, (crc ^ 0xffffffff) >>> 0);
  return chunk;
}

const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/**
 * Read an 8-bit grayscale PNG back into a map, byte for byte. Decoding through an <img> and a
 * canvas would let the browser colour-manage the values, so the map is inflated here instead.
 * Other PNG formats are rejected; the caller can fall back to a canvas for those.
 */
export async function decodeLuminancePng(bytes) {
  const png = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (png.length < 8 || signature.some((b, i) => png[i] !== b)) throw new TypeError('Not a PNG');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let width = 0, height = 0;
  const idat = [];
  for (let at = 8; at + 8 <= png.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const [depth, colour, , , interlace] = body.subarray(8, 13);
      if (depth !== 8 || colour !== 0 || interlace !== 0) throw new TypeError('Not an 8-bit grayscale PNG');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  if (!width || !height || !idat.length) throw new TypeError('PNG has no image data');
  const inflated = new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate')));
  const raw = new Uint8Array(await inflated.arrayBuffer());
  if (raw.length < (width + 1) * height) throw new TypeError('PNG image data is truncated');
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (width + 1)];
    const line = raw.subarray(y * (width + 1) + 1, (y + 1) * (width + 1));
    const row = y * width, up = row - width;
    for (let x = 0; x < width; x++) {
      const a = x ? data[row + x - 1] : 0, b = y ? data[up + x] : 0, c = x && y ? data[up + x - 1] : 0;
      const predicted = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b
        : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth(a, b, c) : NaN;
      if (Number.isNaN(predicted)) throw new TypeError('Unknown PNG filter ' + filter);
      data[row + x] = (line[x] + predicted) & 255;
    }
  }
  return { width, height, data };
}

/** Encode a generated map as a lossless, 8-bit grayscale PNG Blob. */
export async function luminanceMapToPng({ width, height, data }) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1
      || !(data instanceof Uint8Array) || data.length !== width * height) {
    throw new TypeError('Expected an 8-bit luminance map with matching width and height');
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8; // Bit depth 8, colour type 0 (grayscale).

  const scanlines = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    const offset = y * (width + 1);
    scanlines[offset] = 1; // PNG Sub filter: store the difference from the left neighbour.
    let previous = 0;
    for (let x = 0; x < width; x++) {
      const sample = data[y * width + x];
      scanlines[offset + x + 1] = sample - previous;
      previous = sample;
    }
  }
  const compressed = new Blob([scanlines]).stream().pipeThrough(new CompressionStream('deflate'));
  const idat = new Uint8Array(await new Response(compressed).arrayBuffer());
  return new Blob([signature, pngChunk('IHDR', header), pngChunk('IDAT', idat), pngChunk('IEND', new Uint8Array())],
    { type: 'image/png' });
}
