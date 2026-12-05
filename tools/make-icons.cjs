// Draws the app icon as PNG (192 and 512 px), matching icons/icon.svg. Run: node tools/make-icons.cjs
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crc32(buf) {
  let crc = 0xffffffff;
  for (const b of buf) {
    let c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encode(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Shapes in a 512-unit space, drawn back to front: [x, y, w, h, radius, [r, g, b], alpha]
const SHAPES = [
  [0, 0, 512, 512, 112, [0x2b, 0x3b, 0xd9], 1],
  [112, 112, 128, 128, 28, [255, 255, 255], 1],
  [272, 112, 128, 128, 28, [0xff, 0xb3, 0x8a], 1],
  [112, 272, 128, 128, 28, [255, 255, 255], 0.72],
  [272, 272, 128, 128, 28, [255, 255, 255], 1]
];
const inside = (x, y, [x0, y0, w, h, r]) => {
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

function draw(size) {
  const out = Buffer.alloc(size * size * 4);
  const S = 4; // 4x4 supersampling for smooth edges
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let R = 0, G = 0, B = 0, A = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const x = (px + (sx + 0.5) / S) * 512 / size, y = (py + (sy + 0.5) / S) * 512 / size;
      let r = 0, g = 0, b = 0, a = 0;
      for (const sh of SHAPES) if (inside(x, y, sh)) {
        const al = sh[6], [cr, cg, cb] = sh[5];
        r = cr * al + r * (1 - al); g = cg * al + g * (1 - al); b = cb * al + b * (1 - al); a = al + a * (1 - al);
      }
      R += r; G += g; B += b; A += a;
    }
    const n = S * S, i = (py * size + px) * 4, alpha = A / n;
    out[i] = alpha ? Math.round(R / n / alpha) : 0;
    out[i + 1] = alpha ? Math.round(G / n / alpha) : 0;
    out[i + 2] = alpha ? Math.round(B / n / alpha) : 0;
    out[i + 3] = Math.round(alpha * 255);
  }
  return encode(size, out);
}

const dir = path.join(__dirname, '..', 'icons');
for (const size of [192, 512]) fs.writeFileSync(path.join(dir, `icon-${size}.png`), draw(size));
console.log('icons written');
