import { gzipSync } from 'node:zlib';

// Produce ordinary ustar members so downloads exercise the same file format as the device.
export function tarGzip(members, seconds = Math.floor(Date.now() / 1000)) {
  const blocks = [];
  for (const { path, data, mode = 0o600 } of members) {
    const body = Buffer.from(data), header = Buffer.alloc(512);
    const name = path.replace(/^\//, '');
    if (Buffer.byteLength(name) <= 100) header.write(name, 0, 100);
    else {
      const cut = name.lastIndexOf('/');
      if (cut < 0 || Buffer.byteLength(name.slice(0, cut)) > 155 || Buffer.byteLength(name.slice(cut + 1)) > 100)
        throw Error('Archive path is too long');
      header.write(name.slice(0, cut), 345, 155);
      header.write(name.slice(cut + 1), 0, 100);
    }
    const octal = (offset, width, n) => header.write(n.toString(8).padStart(width - 1, '0') + '\0', offset, width, 'ascii');
    octal(100, 8, mode);
    octal(108, 8, 0);
    octal(116, 8, 0);
    octal(124, 12, body.length);
    octal(136, 12, Math.max(0, seconds));
    header.fill(32, 148, 156);
    header.write('0', 156);
    header.write('ustar\0', 257);
    header.write('00', 263);
    header.write(header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0') + '\0 ', 148, 8);
    blocks.push(header, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
