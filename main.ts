// news-image-20261129 entry: a program that draws one image summing up the
// world news of Sunday 29 November 2026, as a newspaper front page, and writes
// it to /output/entry.png (or $MAKEFUN_OUTPUT_DIR). Node 22, standard library
// only, no network, fully deterministic: two runs write identical bytes.
// Every story below was reported on 29 November 2026 (Anadolu, SCMP, Dow
// Jones, BBC, Moneycontrol): Spain's election, the Saudi-Houthi missile
// exchange, UN rapporteur Albanese barred by Costa Rica, Iran's reported
// Starlink use against US forces, the magnitude 5.0 Los Angeles earthquake,
// SpaceX-Tesla merger talks, plus Qatar GP qualifying, Mike Love's death and
// Black Friday online sales in the footer.

import { deflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------- PNG encoding (stdlib only) ----------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width: number, height: number, rgb: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0; // filter: none
    rgb.copy(raw, y * (1 + width * 3) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------- Canvas ----------------

const W = 1024;
const H = 1024;
const px = Buffer.alloc(W * H * 3);

type RGB = [number, number, number];
const PAPER: RGB = [250, 246, 236];
const INK: RGB = [20, 25, 38];
const NAVY: RGB = [20, 33, 61];
const WHITE: RGB = [255, 255, 255];
const GREY: RGB = [110, 116, 128];
const LIGHT_GREY: RGB = [226, 222, 210];

function fill(c: RGB): void {
  for (let i = 0; i < W * H; i++) {
    px[i * 3] = c[0];
    px[i * 3 + 1] = c[1];
    px[i * 3 + 2] = c[2];
  }
}

function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w);
  const y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * W + xx) * 3;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    fillRect(cx - dx, cy + dy, dx * 2 + 1, 1, c);
  }
}

function drawLine(x0: number, y0: number, x1: number, y1: number, c: RGB, thick = 1): void {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  for (let step = 0; step < 4096; step++) {
    if (thick <= 1) setPixel(x, y, c);
    else fillCircle(x, y, Math.floor(thick / 2), c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
}

function fillTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minY = Math.max(0, Math.min(y0, y1, y2));
  const maxY = Math.min(H - 1, Math.max(y0, y1, y2));
  const edge = (ax: number, ay: number, bx: number, by: number, y: number): number =>
    ax + ((y - ay) * (bx - ax)) / (by - ay);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    if ((y0 <= y && y < y1) || (y1 <= y && y < y0)) xs.push(edge(x0, y0, x1, y1, y));
    if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) xs.push(edge(x1, y1, x2, y2, y));
    if ((y2 <= y && y < y0) || (y0 <= y && y < y2)) xs.push(edge(x2, y2, x0, y0, y));
    if (xs.length >= 2) {
      const a = Math.max(0, Math.floor(Math.min(...xs)));
      const b = Math.min(W - 1, Math.ceil(Math.max(...xs)));
      fillRect(a, y, b - a + 1, 1, c);
    }
  }
}

// ---------------- 5x7 bitmap font ----------------
// Each glyph: 7 rows, 5 bits each (bit 4 = leftmost pixel).

const GLYPHS: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 12, 4, 8],
  ':': [0, 12, 12, 0, 12, 12, 0],
  ';': [0, 12, 12, 0, 12, 4, 8],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '-': [0, 0, 0, 14, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '&': [12, 18, 20, 8, 21, 18, 13],
  '%': [25, 26, 2, 4, 8, 11, 19],
  $: [4, 15, 20, 14, 5, 30, 4],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '?': [14, 17, 1, 6, 4, 0, 4],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '=': [0, 0, 31, 0, 31, 0, 0],
};

function textWidth(s: string, scale: number): number {
  return s.length === 0 ? 0 : s.length * 6 * scale - scale;
}

function drawText(s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = GLYPHS[ch] ?? GLYPHS['?']!;
    for (let row = 0; row < 7; row++) {
      const bits = g[row]!;
      for (let col = 0; col < 5; col++) {
        if (bits & (1 << (4 - col))) {
          fillRect(cx + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentered(s: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(s, cx - Math.floor(textWidth(s, scale) / 2), y, scale, c);
}

function wrapText(s: string, maxWidth: number, scale: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line === '' ? w : line + ' ' + w;
    if (textWidth(test, scale) <= maxWidth) {
      line = test;
    } else {
      if (line !== '') lines.push(line);
      line = w;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

// ---------------- Pictograms (110 x 110, drawn in a coloured square) ----------------

const CRIMSON: RGB = [178, 34, 52];
const TEAL: RGB = [13, 110, 110];
const GOLD: RGB = [176, 124, 20];
const SLATE: RGB = [70, 84, 110];
const GREEN: RGB = [34, 120, 66];
const PURPLE: RGB = [96, 62, 150];

function iconBallot(x: number, y: number): void {
  fillRect(x + 28, y + 48, 54, 44, NAVY);
  fillRect(x + 28, y + 40, 54, 8, INK);
  fillRect(x + 48, y + 42, 14, 4, PAPER);
  fillRect(x + 38, y + 14, 34, 28, WHITE);
  drawLine(x + 42, y + 28, x + 48, y + 36, GREEN, 4);
  drawLine(x + 48, y + 36, x + 66, y + 18, GREEN, 4);
}

function iconMissile(x: number, y: number): void {
  drawLine(x + 18, y + 84, x + 62, y + 40, SLATE, 10);
  fillTriangle(x + 62, y + 40, x + 84, y + 18, x + 74, y + 46, SLATE);
  fillTriangle(x + 30, y + 72, x + 18, y + 92, x + 42, y + 80, CRIMSON);
  fillTriangle(x + 52, y + 50, x + 72, y + 62, x + 60, y + 42, CRIMSON);
  fillTriangle(x + 18, y + 84, x + 4, y + 98, x + 26, y + 96, GOLD);
  drawLine(x + 14, y + 66, x + 2, y + 54, GREY, 3);
  drawLine(x + 26, y + 60, x + 14, y + 48, GREY, 3);
}

function iconGlobe(x: number, y: number): void {
  fillCircle(x + 55, y + 55, 42, [58, 122, 178]);
  fillCircle(x + 42, y + 40, 12, GREEN);
  fillCircle(x + 68, y + 66, 14, GREEN);
  fillCircle(x + 70, y + 36, 8, GREEN);
  drawLine(x + 55, y + 13, x + 55, y + 97, WHITE, 2);
  drawLine(x + 13, y + 55, x + 97, y + 55, WHITE, 2);
  // white outline ring, drawn as dots
  for (let a = 0; a < 360; a += 6) {
    const r = (a * Math.PI) / 180;
    setPixel(Math.round(x + 55 + 42 * Math.cos(r)), Math.round(y + 55 + 42 * Math.sin(r)), WHITE);
  }
}

function iconSatellite(x: number, y: number): void {
  fillRect(x + 44, y + 44, 22, 22, GOLD);
  fillRect(x + 14, y + 48, 26, 14, [58, 122, 178]);
  fillRect(x + 70, y + 48, 26, 14, [58, 122, 178]);
  drawLine(x + 55, y + 44, x + 78, y + 20, GREY, 3);
  fillTriangle(x + 78, y + 20, x + 92, y + 20, x + 85, y + 34, WHITE);
  drawLine(x + 30, y + 22, x + 40, y + 32, GOLD, 3);
  drawLine(x + 18, y + 30, x + 28, y + 40, GOLD, 3);
}

function iconQuake(x: number, y: number): void {
  fillRect(x + 14, y + 84, 82, 6, [120, 84, 50]);
  drawLine(x + 40, y + 84, x + 48, y + 66, INK, 3);
  drawLine(x + 48, y + 66, x + 40, y + 52, INK, 3);
  drawLine(x + 40, y + 52, x + 52, y + 40, INK, 3);
  fillRect(x + 58, y + 44, 26, 40, SLATE);
  drawLine(x + 58, y + 44, x + 84, y + 52, WHITE, 2);
  drawLine(x + 58, y + 58, x + 84, y + 66, WHITE, 2);
  fillRect(x + 24, y + 60, 5, 5, CRIMSON);
  fillRect(x + 88, y + 62, 5, 5, CRIMSON);
  fillRect(x + 34, y + 44, 5, 5, CRIMSON);
}

function iconRocket(x: number, y: number): void {
  fillRect(x + 46, y + 30, 18, 44, WHITE);
  fillTriangle(x + 46, y + 30, x + 64, y + 30, x + 55, y + 10, CRIMSON);
  fillTriangle(x + 46, y + 66, x + 34, y + 88, x + 46, y + 78, CRIMSON);
  fillTriangle(x + 64, y + 66, x + 76, y + 88, x + 64, y + 78, CRIMSON);
  fillTriangle(x + 48, y + 74, x + 62, y + 74, x + 55, y + 98, GOLD);
  fillCircle(x + 55, y + 46, 5, [58, 122, 178]);
  setPixel(x + 22, y + 24, GOLD);
  setPixel(x + 88, y + 30, GOLD);
  setPixel(x + 80, y + 66, GOLD);
}

// ---------------- Layout ----------------

interface Story {
  tag: string;
  accent: RGB;
  icon: (x: number, y: number) => void;
  headline: string;
  summary: string;
}

const STORIES: Story[] = [
  {
    tag: 'EUROPE',
    accent: NAVY,
    icon: iconBallot,
    headline: 'SPAIN VOTES',
    summary: 'CONSERVATIVES WIN; FAR RIGHT SET FOR POWER',
  },
  {
    tag: 'MIDDLE EAST',
    accent: CRIMSON,
    icon: iconMissile,
    headline: 'MISSILES OVER RIYADH',
    summary: 'SAUDI STOPS HOUTHI MISSILES; PAKISTAN SENDS TROOPS',
  },
  {
    tag: 'AMERICAS',
    accent: TEAL,
    icon: iconGlobe,
    headline: 'ENVOY TURNED AWAY',
    summary: 'UN ENVOY BARRED BY COSTA RICA; LANDS IN MEXICO',
  },
  {
    tag: 'TECH',
    accent: PURPLE,
    icon: iconSatellite,
    headline: 'STARLINK IN ATTACKS',
    summary: 'IRAN USED STARLINK ON US FORCES, REPORT SAYS',
  },
  {
    tag: 'DISASTER',
    accent: GOLD,
    icon: iconQuake,
    headline: 'LA SHAKEN',
    summary: 'MAGNITUDE 5.0 QUAKE HITS LOS ANGELES',
  },
  {
    tag: 'BUSINESS',
    accent: GREEN,
    icon: iconRocket,
    headline: 'SPACEX + TESLA',
    summary: 'SPACEX AND TESLA CLOSE IN ON MERGER',
  },
];

function drawMasthead(): void {
  fillRect(0, 0, W, 168, NAVY);
  drawTextCentered('THE WORLD IN ONE DAY', W / 2, 26, 3, [180, 196, 220]);
  drawTextCentered('29 NOVEMBER 2026', W / 2, 58, 8, WHITE);
  drawLine(60, 140, 330, 140, [120, 140, 175], 2);
  drawLine(W - 330, 140, W - 60, 140, [120, 140, 175], 2);
  drawTextCentered('SUNDAY', W / 2, 134, 3, [180, 196, 220]);
}

function drawPanel(s: Story, x: number, y: number): void {
  const PW = 502;
  const PH = 240;
  fillRect(x, y, PW, PH, WHITE);
  // border
  drawLine(x, y, x + PW - 1, y, INK, 2);
  drawLine(x, y + PH - 1, x + PW - 1, y + PH - 1, INK, 2);
  drawLine(x, y, x, y + PH - 1, INK, 2);
  drawLine(x + PW - 1, y, x + PW - 1, y + PH - 1, INK, 2);
  // tag
  fillRect(x + 14, y + 14, textWidth(s.tag, 2) + 16, 26, s.accent);
  drawText(s.tag, x + 22, y + 19, 2, WHITE);
  // icon square (right side)
  const ix = x + PW - 132;
  const iy = y + 58;
  fillRect(ix, iy, 118, 118, LIGHT_GREY);
  drawLine(ix, iy, ix + 117, iy, s.accent, 3);
  s.icon(ix + 4, iy + 4);
  // headline (up to 2 lines) and summary (up to 3 lines), left column
  const tx = x + 16;
  const tw = PW - 132 - 16 - 14;
  const headLines = wrapText(s.headline, tw, 4);
  let ty = y + 56;
  for (const ln of headLines.slice(0, 2)) {
    drawText(ln, tx, ty, 4, INK);
    ty += 32;
  }
  ty += 6;
  const sumLines = wrapText(s.summary, tw, 3);
  for (const ln of sumLines.slice(0, 3)) {
    drawText(ln, tx, ty, 3, [52, 58, 72]);
    ty += 25;
  }
}

function drawFooter(): void {
  fillRect(0, 934, W, 90, NAVY);
  drawTextCentered('ALSO TODAY: RUSSELL TAKES POLE IN QATAR', W / 2, 950, 3, WHITE);
  drawTextCentered('MIKE LOVE DIES AT 85 - BLACK FRIDAY SALES $13.1BN', W / 2, 984, 3, [180, 196, 220]);
}

// ---------------- Build the image ----------------

fill(PAPER);
drawMasthead();
for (let i = 0; i < STORIES.length; i++) {
  const col = i % 2;
  const row = Math.floor(i / 2);
  drawPanel(STORIES[i]!, 10 + col * 512, 178 + row * 250);
}
drawFooter();

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, 'entry.png');
writeFileSync(outPath, encodePNG(W, H, px));

// Gate check, same limits as the starter: at most 1 MiB, 1024x1024.
const bytes = statSync(outPath).size;
const head = readFileSync(outPath).subarray(0, 24);
const width = head.readUInt32BE(16);
const height = head.readUInt32BE(20);
if (bytes > 1048576) console.error(`picture cap: entry.png is ${bytes.toLocaleString('en-US')} bytes (max 1,048,576)`);
if (width > 1024 || height > 1024) console.error(`picture cap: entry.png is ${width}x${height} pixels (max 1024x1024)`);
console.log(`wrote ${outPath}: ${bytes} bytes, ${width}x${height}`);
