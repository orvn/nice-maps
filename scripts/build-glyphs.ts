// SDF glyph ranges for MapLibre's symbol layers, cut from the Geist TTFs the way fontnik
// does it: 24px glyphs in a 3px buffer, distances over 8px, 191 on the outline
// Run: bun scripts/build-glyphs.ts, after build:world, whose place names decide the ranges
import { parse } from 'opentype.js';
import cfg from '../src/content/map-style.json';

const GEIST = 'https://raw.githubusercontent.com/vercel/geist-font/ef2597cfc42f4797676df105517ccc0a1cfa6569/fonts/Geist/ttf';
const FONTS: Record<string, string> = { [cfg.placeFont]: 'Geist-Regular.ttf', [cfg.capitalFont]: 'Geist-Medium.ttf' };
const CACHE = 'node_modules/.cache/nice-maps';
const OUT = 'public/fonts/glyphs';
const SIZE = 24;
const BUFFER = 3;
const RADIUS = 8;
const CUTOFF = 0.25;
const STEPS = 8;
// MapLibre hangs glyphs 17px above the anchor, this puts the middle of a capital on it
const ANCHOR = 17;

type Pt = [number, number];
type Seg = [number, number, number, number];

async function fetchFile(url: string) {
  const file = Bun.file(`${CACHE}/${url.split('/').pop()}`);
  if (!(await file.exists())) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    await Bun.write(file, await res.arrayBuffer());
  }
  return file.arrayBuffer();
}

// Minimal protobuf writer, enough for glyphs.proto
class Pbf {
  private bytes: number[] = [];

  varint(n: number) {
    while (n > 127) {
      this.bytes.push((n & 127) | 128);
      n >>>= 7;
    }
    this.bytes.push(n);
    return this;
  }

  uint(tag: number, n: number) {
    return this.varint((tag << 3) | 0).varint(n);
  }

  sint(tag: number, n: number) {
    return this.uint(tag, n < 0 ? -2 * n - 1 : 2 * n);
  }

  blob(tag: number, data: ArrayLike<number>) {
    this.varint((tag << 3) | 2).varint(data.length);
    for (let i = 0; i < data.length; i++) this.bytes.push(data[i]);
    return this;
  }

  string(tag: number, s: string) {
    return this.blob(tag, new TextEncoder().encode(s));
  }

  message(tag: number, m: Pbf) {
    return this.blob(tag, m.bytes);
  }

  finish() {
    return Uint8Array.from(this.bytes);
  }
}

// Outline contours as polylines, curves flattened
function flatten(commands: any[]): Pt[][] {
  const rings: Pt[][] = [];
  let ring: Pt[] = [];
  let last: Pt = [0, 0];
  const close = () => {
    if (ring.length > 1) rings.push(ring);
    ring = [];
  };
  for (const c of commands) {
    if (c.type === 'M') {
      close();
      ring.push((last = [c.x, c.y]));
    } else if (c.type === 'L') {
      ring.push((last = [c.x, c.y]));
    } else if (c.type === 'Q' || c.type === 'C') {
      const [x0, y0] = last;
      for (let i = 1; i <= STEPS; i++) {
        const t = i / STEPS;
        const u = 1 - t;
        ring.push(
          c.type === 'Q'
            ? [u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y]
            : [
                u ** 3 * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x,
                u ** 3 * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y,
              ],
        );
      }
      last = [c.x, c.y];
    } else if (c.type === 'Z') {
      close();
    }
  }
  close();
  return rings;
}

// Exact signed distance per pixel center, inside by the nonzero winding rule
function rasterize(rings: Pt[][], left: number, ascent: number, width: number, height: number) {
  const segs: Seg[] = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) segs.push([ring[j][0], ring[j][1], ring[i][0], ring[i][1]]);
  }
  const w = width + 2 * BUFFER;
  const h = height + 2 * BUFFER;
  const bitmap = new Uint8Array(w * h);
  for (let py = 0; py < h; py++) {
    const y = py - BUFFER - ascent + 0.5;
    for (let px = 0; px < w; px++) {
      const x = px - BUFFER + left + 0.5;
      let best = Infinity;
      let winding = 0;
      for (const [ax, ay, bx, by] of segs) {
        const dx = bx - ax;
        const dy = by - ay;
        const len = dx * dx + dy * dy;
        const t = len ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
        const ex = ax + t * dx - x;
        const ey = ay + t * dy - y;
        const d = ex * ex + ey * ey;
        if (d < best) best = d;
        if (ay <= y ? by > y : by <= y) {
          if (ax + ((y - ay) / dy) * dx > x) winding += ay <= y ? 1 : -1;
        }
      }
      const dist = (winding ? -1 : 1) * Math.sqrt(best);
      bitmap[py * w + px] = Math.max(0, Math.min(255, Math.round(255 - 255 * (dist / RADIUS + CUTOFF))));
    }
  }
  return bitmap;
}

function cut(font: any, cp: number, scale: number, baseline: number) {
  const glyph = font.charToGlyph(String.fromCodePoint(cp));
  if (!glyph || glyph.index === 0) return null;
  const advance = Math.round((glyph.advanceWidth ?? 0) * scale);
  const path = glyph.getPath(0, 0, SIZE);
  const rings = flatten(path.commands);
  if (!rings.length) return { id: cp, width: 0, height: 0, left: 0, top: 0, advance, bitmap: null };
  const box = path.getBoundingBox();
  const left = Math.floor(box.x1);
  const ascent = Math.ceil(-box.y1);
  const width = Math.ceil(box.x2) - left;
  const height = ascent + Math.ceil(box.y2);
  return { id: cp, width, height, left, top: Math.round(ascent - baseline), advance, bitmap: rasterize(rings, left, ascent, width, height) };
}

// Every 256-codepoint block a place name uses, Latin-1 always
const world = await Bun.file(`public${cfg.data}`).json();
const blocks = new Set([0]);
for (const g of world.objects.places.geometries) for (const ch of g.properties.n as string) blocks.add(Math.floor(ch.codePointAt(0)! / 256));

for (const [stack, file] of Object.entries(FONTS)) {
  const font = parse(await fetchFile(`${GEIST}/${file}`));
  const scale = SIZE / font.unitsPerEm;
  const baseline = ANCHOR + (font.tables.os2.sCapHeight * scale) / 2;
  const sizes: string[] = [];
  for (const block of [...blocks].sort((a, b) => a - b)) {
    const start = block * 256;
    const end = start + 255;
    const fontstack = new Pbf().string(1, stack).string(2, `${start}-${end}`);
    let count = 0;
    for (let cp = start; cp <= end; cp++) {
      const g = cut(font, cp, scale, baseline);
      if (!g) continue;
      const m = new Pbf().uint(1, g.id);
      if (g.bitmap) m.blob(2, g.bitmap);
      fontstack.message(3, m.uint(3, g.width).uint(4, g.height).sint(5, g.left).sint(6, g.top).uint(7, g.advance));
      count++;
    }
    const out = new Pbf().message(1, fontstack).finish();
    await Bun.write(`${OUT}/${stack}/${start}-${end}.pbf`, out);
    sizes.push(`${start}-${end} ${count} glyphs ${(out.length / 1024).toFixed(0)} KB`);
  }
  console.log(`${stack}: ${sizes.join(', ')}`);
}
