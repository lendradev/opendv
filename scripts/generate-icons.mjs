// Generates the PNG icons from the same bar shapes the SVG shows.
//
// The icons are drawn here rather than checked in as binaries so that the
// shapes live in one readable place, and a change to the mark is a change to
// this file rather than to an opaque blob.
//
// Run: node scripts/generate-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'icons');

/** The mark: four bars, the same shapes the SVG uses. */
const BACKGROUND = [0x17, 0x17, 0x17];
const BARS = [
  { x: 104, width: 56, top: 280, colour: [0x33, 0x8c, 0xed] },
  { x: 196, width: 56, top: 184, colour: [0x00, 0xa8, 0x88] },
  { x: 288, width: 56, top: 232, colour: [0xe7, 0x66, 0x24] },
  { x: 380, width: 56, top: 120, colour: [0xd2, 0x8e, 0x05] },
];

/** The padding a maskable icon needs so its safe area survives a crop. */
const MASKABLE_SCALE = 0.8;

function renderIcon(size, maskable) {
  const pixels = Buffer.alloc(size * size * 4);
  const scale = maskable ? MASKABLE_SCALE : 1;
  const offset = (1 - scale) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      let colour = BACKGROUND;
      for (const bar of BARS) {
        const bx = bar.x * scale + offset * 512;
        const bw = bar.width * scale;
        const by = bar.top * scale + offset * 512;
        const bh = (512 - bar.top) * scale;
        if (x >= bx && x < bx + bw && y >= by && y < by + bh) {
          colour = bar.colour;
          break;
        }
      }
      pixels[index] = colour[0];
      pixels[index + 1] = colour[1];
      pixels[index + 2] = colour[2];
      pixels[index + 3] = 255;
    }
  }
  return pixels;
}

/** Encodes raw RGBA pixels as a PNG. */
function encodePng(pixels, size) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const chunks = [];
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  chunks.push(signature);

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  chunks.push(chunk('IHDR', header));
  chunks.push(chunk('IDAT', deflateSync(raw, { level: 9 })));
  chunks.push(chunk('IEND', Buffer.alloc(0)));

  return Buffer.concat(chunks);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

mkdirSync(OUT, { recursive: true });

const outputs = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-maskable-512.png', size: 512, maskable: true },
];

for (const output of outputs) {
  const png = encodePng(renderIcon(output.size, output.maskable), output.size);
  writeFileSync(join(OUT, output.name), png);
  console.log(`${output.name}: ${png.length} bytes`);
}
