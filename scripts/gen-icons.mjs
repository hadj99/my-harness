// Generates the app icons (PNG set + ICO) into src-tauri/icons/ using pngjs.
// Design: deep-navy rounded square, a sky-blue chat bubble with three white
// dots, and a small emerald "pairing link" dot — matching the in-app palette.
import { PNG } from "pngjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "src-tauri", "icons");
mkdirSync(outDir, { recursive: true });

const SIZE = 1024;

function hex(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
const NAVY = hex("#0b1220");
const NAVY2 = hex("#101a2c");
const SKY = hex("#38bdf8");
const WHITE = [255, 255, 255];
const EMERALD = hex("#34d399");

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

function render(size) {
  const scale = size / SIZE;
  const png = new PNG({ width: size, height: size });
  const r = 190 * scale; // corner radius of background
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // transparent outside the rounded square (launcher-friendly)
      if (!inRoundedRect(x, y, 4, 4, size - 5, size - 5, r)) {
        png.data[i + 3] = 0;
        continue;
      }
      // vertical gradient background
      const t = y / size;
      let col = NAVY.map((c, k) => Math.round(c + (NAVY2[k] - c) * t));

      // chat bubble: rounded rect + little tail triangle (approximated)
      const bx0 = 190 * scale, by0 = 250 * scale, bx1 = 834 * scale, by1 = 640 * scale;
      const br = 110 * scale;
      const inTail =
        x > bx0 + 60 * scale && x < bx0 + 230 * scale && y > by1 - 8 && y < by1 + 150 * scale &&
        (y - by1) < (x - (bx0 + 60 * scale)) * 0.9;
      if (inRoundedRect(x, y, bx0, by0, bx1, by1, br) || inTail) col = SKY;

      // three dots inside the bubble
      for (const dx of [360, 512, 664]) {
        const cx = dx * scale;
        const cy = 445 * scale;
        const rad = 46 * scale;
        const ddx = x - cx;
        const ddy = y - cy;
        if (ddx * ddx + ddy * ddy <= rad * rad) col = WHITE;
      }

      // emerald pairing dot, top-right
      const px = 790 * scale;
      const py = 240 * scale;
      const prad = 72 * scale;
      const pdx = x - px;
      const pdy = y - py;
      if (pdx * pdx + pdy * pdy <= prad * prad) col = EMERALD;

      png.data[i] = col[0];
      png.data[i + 1] = col[1];
      png.data[i + 2] = col[2];
      png.data[i + 3] = 255;
    }
  }
  return png;
}

function downscale(src, size) {
  const out = new PNG({ width: size, height: size });
  const ratio = src.width / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const si = (Math.floor(y * ratio) * src.width + Math.floor(x * ratio)) * 4;
      const di = (y * size + x) * 4;
      for (let k = 0; k < 4; k++) out.data[di + k] = src.data[si + k];
    }
  }
  return out;
}

const base = render(SIZE);
const files = new Map();
const pngBySize = new Map();
for (const size of [1024, 512, 256, 128, 64, 48, 32, 16]) {
  const png = size === SIZE ? base : downscale(base, size);
  pngBySize.set(size, png);
  files.set(size, PNG.sync.write(png));
}
writeFileSync(join(outDir, "icon.png"), files.get(1024));
writeFileSync(join(outDir, "128x128.png"), files.get(128));
writeFileSync(join(outDir, "128x128@2x.png"), files.get(256));
writeFileSync(join(outDir, "32x32.png"), files.get(32));

// Windows .ico in the classic BMP/DIB format (ICONDIRENTRY + BITMAPINFOHEADER,
// XOR mask bottom-up BGRA, 1bpp AND mask). rc.exe rejects PNG-compressed ICO
// entries with RC2175 ("not in 3.00 format"), so don't use those for the .exe
// resource / NSIS installer icon.
function dibFor(png) {
  const n = png.width;
  const header = Buffer.alloc(40);
  header.writeInt32LE(40, 0); // BITMAPINFOHEADER size
  header.writeInt32LE(n, 4); // width
  header.writeInt32LE(2 * n, 8); // height: XOR + AND masks
  header.writeUInt16LE(1, 12); // planes
  header.writeUInt16LE(32, 14); // bit count
  const andRowBytes = Math.ceil(n / 32) * 4;
  header.writeUInt32LE(n * n * 4 + andRowBytes * n, 20); // image size

  const xor = Buffer.alloc(n * n * 4);
  const and = Buffer.alloc(andRowBytes * n);
  for (let row = 0; row < n; row++) {
    const srcY = n - 1 - row; // bottom-up
    for (let x = 0; x < n; x++) {
      const si = (srcY * n + x) * 4;
      const di = (row * n + x) * 4;
      xor[di] = png.data[si + 2]; // B
      xor[di + 1] = png.data[si + 1]; // G
      xor[di + 2] = png.data[si]; // R
      xor[di + 3] = png.data[si + 3]; // A
      if (png.data[si + 3] < 128) {
        and[row * andRowBytes + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }
  return Buffer.concat([header, xor, and]);
}

function makeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  const chunks = [];
  let offset = 6 + dir.length;
  entries.forEach((e, idx) => {
    const o = idx * 16;
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, o);
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4); // planes
    dir.writeUInt16LE(32, o + 6); // bit count
    dir.writeUInt32LE(e.data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += e.data.length;
    chunks.push(e.data);
  });
  return Buffer.concat([header, dir, ...chunks]);
}
const ico = makeIco(
  [128, 64, 48, 32, 16].map((size) => ({ size, data: dibFor(pngBySize.get(size)) })),
);
writeFileSync(join(outDir, "icon.ico"), ico);
console.log("icons written to", outDir);
