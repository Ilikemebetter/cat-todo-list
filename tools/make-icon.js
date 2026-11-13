// Draws icon.png (256x256): the pixel cat's face on a rounded square. No dependencies.
// Edit CAT below to redraw it, then run `npm run icon`.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Left half of a 16-column face; the right half is its mirror image.
// o = outline, f = fur, d = shaded fur, p = pink, e = eye, . = empty (background shows through)
const LEFT = [
  '..oo....',
  '..opo...',
  '..oppooo',
  '..offfff',
  '..offfff',
  '..ofefff',
  '..ofefff',
  '..offffp',
  '..offfdo',
  '..offfff',
  '...offff',
  '....oooo',
];
const COLORS = { o: '#3a3350', f: '#fff6ea', d: '#e6d2b5', p: '#f4a6b8', e: '#3a3350' };
const BACKGROUND = '#9ec8ee';

const SIZE = 256;
const PIXEL = 12; // one art pixel = 12 screen pixels, so the face is 192 wide
const RADIUS = 56; // corner radius of the rounded square

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mirror = row => row + [...row].reverse().join('');
const CAT = LEFT.map(mirror);
const left = Math.round((SIZE - CAT[0].length * PIXEL) / 2);
const top = Math.round((SIZE - CAT.length * PIXEL) / 2);

// how much of the pixel (x, y) lies inside the rounded square, 0..1 (4x4 samples smooth the corners)
function coverage(x, y) {
  let hit = 0;
  for (let sy = 0; sy < 4; sy++) {
    for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4;
      const py = y + (sy + 0.5) / 4;
      const cx = Math.min(Math.max(px, RADIUS), SIZE - RADIUS);
      const cy = Math.min(Math.max(py, RADIUS), SIZE - RADIUS);
      if ((px - cx) ** 2 + (py - cy) ** 2 <= RADIUS ** 2) hit++;
    }
  }
  return hit / 16;
}

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1)); // each row starts with filter byte 0
const bg = rgb(BACKGROUND);
for (let y = 0; y < SIZE; y++) {
  const row = y * (SIZE * 4 + 1);
  for (let x = 0; x < SIZE; x++) {
    const col = CAT[Math.floor((y - top) / PIXEL)]?.[Math.floor((x - left) / PIXEL)];
    const art = y >= top && x >= left ? COLORS[col] : undefined;
    const o = row + 1 + x * 4;
    if (art) raw.set([...rgb(art), 255], o);
    else raw.set([...bg, Math.round(coverage(x, y) * 255)], o);
  }
}

// minimal PNG writer
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = buf => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'icon.png');
fs.writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');
