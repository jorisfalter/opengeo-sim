// A PNG read without a browser, for the scripts that look at a picture tile
// the page reads through a canvas (the measured canopy, canopy.js).
import zlib from 'node:zlib';

/**
 * A PNG's pixels as RGBA rows: 8 bits a channel, RGB or RGBA, not interlaced.
 *
 * @returns {{pixels: Uint8Array, size: number}} `size` is the width
 */
export function decodePng(buf) {
  let p = 8;
  let w = 0;
  let h = 0;
  let type = 6;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const name = buf.toString('latin1', p + 4, p + 8);
    if (name === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); type = buf[p + 17]; }
    if (name === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const ch = { 2: 3, 6: 4 }[type];
  if (!ch) throw new Error(`PNG colour type ${type}`);
  const data = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const flat = new Uint8Array(stride * h);
  for (let y = 0; y < h; y += 1) {
    const filter = data[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const a = i >= ch ? flat[y * stride + i - ch] : 0;
      const b = y ? flat[(y - 1) * stride + i] : 0;
      const c = i >= ch && y ? flat[(y - 1) * stride + i - ch] : 0;
      let predicted = 0;
      if (filter === 1) predicted = a;
      else if (filter === 2) predicted = b;
      else if (filter === 3) predicted = (a + b) >> 1;
      else if (filter === 4) {
        const q = a + b - c;
        const pa = Math.abs(q - a); const pb = Math.abs(q - b); const pc = Math.abs(q - c);
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      flat[y * stride + i] = (data[y * (stride + 1) + 1 + i] + predicted) & 255;
    }
  }
  const pixels = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    pixels[i * 4] = flat[i * ch]; pixels[i * 4 + 1] = flat[i * ch + 1]; pixels[i * 4 + 2] = flat[i * ch + 2];
    pixels[i * 4 + 3] = ch === 4 ? flat[i * ch + 3] : 255;
  }
  return { pixels, size: w };
}
