// Generates the PWA icons (PNG) without dependencies: a pop-up book (wall +
// floor + a little tower) on the desk colour, rasterised with 4× supersampling.
// Usage: npx tsx scripts/icons.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

type Pt = [number, number];
const BG = [0x1f, 0x17, 0x12], PAPER = [0xf2, 0xef, 0xe6], SHADE = [0xd8, 0xd1, 0xc2], ACCENT = [0x2b, 0x4c, 0x8c], WARM = [0xc4, 0x6a, 0x2b];

// shapes in a 0..1 box (y down), painted in order
const wall: Pt[] = [[0.2, 0.22], [0.8, 0.22], [0.8, 0.56], [0.2, 0.56]];
const floor: Pt[] = [[0.2, 0.56], [0.8, 0.56], [0.88, 0.78], [0.12, 0.78]];
const tower: Pt[] = [[0.44, 0.66], [0.44, 0.4], [0.5, 0.33], [0.56, 0.4], [0.56, 0.66]];
const house: Pt[] = [[0.6, 0.7], [0.6, 0.55], [0.67, 0.49], [0.74, 0.55], [0.74, 0.7]];
const sun = { c: [0.32, 0.36] as Pt, r: 0.06 };

const inPoly = (p: Pt, poly: Pt[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

function colorAt(x: number, y: number, inset: number): number[] {
  // maskable icons keep the art inside the central 80%
  const u = 0.5 + (x - 0.5) / inset, v = 0.5 + (y - 0.5) / inset;
  const p: Pt = [u, v];
  if (inPoly(p, tower)) return ACCENT;
  if (inPoly(p, house)) return WARM;
  if ((u - sun.c[0]) ** 2 + (v - sun.c[1]) ** 2 < sun.r ** 2) return [0xd9, 0xa2, 0x3a];
  if (inPoly(p, wall)) return PAPER;
  if (inPoly(p, floor)) return SHADE;
  return BG;
}

function png(size: number, inset: number): Buffer {
  const ss = 4, raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = colorAt((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size, inset);
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(acc[k] / (ss * ss));
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const out = join(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'icon-192.png'), png(192, 1));
writeFileSync(join(out, 'icon-512.png'), png(512, 1));
writeFileSync(join(out, 'maskable-512.png'), png(512, 0.78));
writeFileSync(join(out, 'apple-touch-icon.png'), png(180, 0.9));
console.log('icons written to public/icons');
