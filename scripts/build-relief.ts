// Hill shading as vectors: Natural Earth's 1:10m shaded relief, masked to the countries in
// the world file, traced into nested shade bands and simplified, so the map draws hills as
// translucent fills at any zoom instead of a bitmap
// Run: bun scripts/build-relief.ts, after build:world, which provides the land mask
import type { Feature, Position } from 'geojson';
import sharp from 'sharp';
import { feature } from 'topojson-client';
import { topology } from 'topojson-server';
import type { GeometryCollection, Topology } from 'topojson-specification';
import cfg from '../src/content/map-style.json';

const SOURCE = 'https://naciscdn.org/naturalearth/10m/raster/SR_HR.zip';
const CACHE = 'node_modules/.cache/nice-maps';
const OUT = `public${cfg.relief.data}`;
const NEUTRAL = cfg.relief.neutral;
const QUANTIZATION = 1e5;
// Blur before tracing, in source pixels, takes the grain out of the relief
const BLUR = 2.5;
// Douglas-Peucker tolerance and the smallest ring kept, in source pixels and square pixels
const TOLERANCE = 1.2;
const MIN_AREA = 80;

const zip = Bun.file(`${CACHE}/SR_HR.zip`);
if (!(await zip.exists())) {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`${res.status} ${SOURCE}`);
  await Bun.write(zip, await res.arrayBuffer());
}
const tif = `${CACHE}/SR_HR/SR_HR.tif`;
if (!(await Bun.file(tif).exists())) await Bun.$`unzip -o -q ${zip.name} -d ${CACHE}/SR_HR`;
const { data: tone, info } = await sharp(tif).extractChannel(0).blur(BLUR).raw().toBuffer({ resolveWithObject: true });
const W = info.width;
const H = info.height;
const values = new Uint8Array(tone.buffer, tone.byteOffset, W * H);
console.log(`relief ${W}x${H}`);

// Everything outside the countries is flattened to the neutral tone, scanline by scanline,
// even-odd so holes stay open
const rows: number[][] = Array.from({ length: H }, () => []);
const topo = (await Bun.file(`public${cfg.data}`).json()) as Topology;
for (const f of feature(topo, topo.objects.countries as GeometryCollection).features) {
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const poly of polys) {
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = ((ring[j][0] + 180) / 360) * W;
        const ay = ((90 - ring[j][1]) / 180) * H;
        const bx = ((ring[i][0] + 180) / 360) * W;
        const by = ((90 - ring[i][1]) / 180) * H;
        if (ay === by) continue;
        const first = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5));
        const last = Math.min(H - 1, Math.ceil(Math.max(ay, by) - 0.5) - 1);
        for (let r = first; r <= last; r++) rows[r].push(ax + ((r + 0.5 - ay) / (by - ay)) * (bx - ax));
      }
    }
  }
}
rows.forEach((xs, r) => {
  xs.sort((a, b) => a - b);
  let cursor = 0;
  const flatten = (to: number) => {
    for (let c = cursor; c < to; c++) values[r * W + c] = NEUTRAL;
  };
  for (let k = 0; k + 1 < xs.length; k += 2) {
    flatten(Math.max(cursor, Math.ceil(xs[k] - 0.5)));
    cursor = Math.max(cursor, Math.ceil(xs[k + 1] - 0.5));
  }
  flatten(W);
});
rows.length = 0;

const area = (ring: Position[]) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
};

const segDist2 = (p: Position, a: Position, b: Position) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  const ex = a[0] + t * dx - p[0];
  const ey = a[1] + t * dy - p[1];
  return ex * ex + ey * ey;
};

// Douglas-Peucker on a closed ring, split first at the point farthest from the start
function simplify(ring: Position[]): Position[] {
  const n = ring.length;
  if (n < 5) return ring;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  let far = 1;
  let farD = -1;
  for (let i = 1; i < n - 1; i++) {
    const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2;
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  keep[far] = 1;
  const stack: [number, number][] = [[0, far], [far, n - 1]];
  const tol = TOLERANCE * TOLERANCE;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    let idx = -1;
    let max = tol;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(ring[i], ring[a], ring[b]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx >= 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out: Position[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[i]);
  return out;
}

const toLonLat = ([x, y]: Position): Position => [(x / W) * 360 - 180, 90 - (y / H) * 180];

// Bitsets over cells: which cells a region fill has reached, and which top edges a trace
// has walked, so every boundary loop is traced once
const filled = new Uint8Array(Math.ceil((W * H) / 8));
const walked = new Uint8Array(Math.ceil((W * H) / 8));
const get = (bits: Uint8Array, i: number) => (bits[i >> 3] >> (i & 7)) & 1;
const set = (bits: Uint8Array, i: number) => {
  bits[i >> 3] |= 1 << (i & 7);
};
let stack = new Int32Array(1 << 20);

// Regions are cells at or above the threshold, 4-connected. The tracer walks the cracks
// between cells with the region on its right, placing each point where the threshold
// crosses between the two cell centers, which is marching squares without the bookkeeping
function trace(level: number, sx: number, sy: number): Position[] {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && values[y * W + x] >= level;
  const ring: Position[] = [];
  let cx = sx;
  let cy = sy;
  let d = 0;
  do {
    // Cells either side of the edge about to be walked, then the corner it ends at
    let ix = cx;
    let iy = cy;
    let ox = cx;
    let oy = cy - 1;
    if (d === 1) [ix, iy, ox, oy] = [cx - 1, cy, cx, cy];
    else if (d === 2) [ix, iy, ox, oy] = [cx - 1, cy - 1, cx - 1, cy];
    else if (d === 3) [ix, iy, ox, oy] = [cx, cy - 1, cx - 1, cy - 1];
    const vi = values[iy * W + ix];
    const f = inside(ox, oy) ? 0.5 : ox < 0 || oy < 0 || ox >= W || oy >= H ? 0.5 : (vi - level + 0.5) / (vi - values[oy * W + ox] + 1);
    ring.push([ix + 0.5 + (ox - ix) * f, iy + 0.5 + (oy - iy) * f]);
    if (d === 0) set(walked, iy * W + ix);
    if (d === 0) cx++;
    else if (d === 1) cy++;
    else if (d === 2) cx--;
    else cy--;
    const right = d === 0 ? inside(cx, cy) : d === 1 ? inside(cx - 1, cy) : d === 2 ? inside(cx - 1, cy - 1) : inside(cx, cy - 1);
    const left = d === 0 ? inside(cx, cy - 1) : d === 1 ? inside(cx, cy) : d === 2 ? inside(cx - 1, cy) : inside(cx - 1, cy - 1);
    if (!right) d = (d + 1) & 3;
    else if (left) d = (d + 3) & 3;
  } while (cx !== sx || cy !== sy || d !== 0);
  ring.push(ring[0]);
  return ring;
}

// Scanline fill of one region, tracing every loop it borders on the way
function region(level: number, seed: number): Position[][] {
  const loops: Position[][] = [];
  let top = 0;
  stack[top++] = seed;
  while (top) {
    const i = stack[--top];
    if (get(filled, i)) continue;
    const y = (i / W) | 0;
    let a = i;
    let b = i;
    while (a % W > 0 && values[a - 1] >= level && !get(filled, a - 1)) a--;
    while ((b + 1) % W > 0 && values[b + 1] >= level && !get(filled, b + 1)) b++;
    for (let c = a; c <= b; c++) {
      set(filled, c);
      if ((y === 0 || values[c - W] < level) && !get(walked, c)) loops.push(trace(level, c - y * W, y));
    }
    for (const n of [a - W, a + W]) {
      if (n < 0 || n >= W * H) continue;
      let run = false;
      for (let c = n; c <= n + (b - a); c++) {
        const ok = values[c] >= level && !get(filled, c);
        if (ok && !run) {
          if (top === stack.length) {
            const bigger = new Int32Array(stack.length * 2);
            bigger.set(stack);
            stack = bigger;
          }
          stack[top++] = c;
        }
        run = ok;
      }
    }
  }
  return loops;
}

// One band per threshold, every region as a polygon with its holes
function band(level: number, index: number): Feature {
  const started = performance.now();
  filled.fill(0);
  walked.fill(0);
  const polys: Position[][][] = [];
  let vertices = 0;
  let regions = 0;
  for (let i = 0; i < W * H; i++) {
    if (values[i] < level || get(filled, i)) continue;
    regions++;
    const loops = region(level, i);
    let outer: Position[] | null = null;
    const holes: Position[][] = [];
    for (const loop of loops) {
      const r = simplify(loop);
      if (r.length < 4) continue;
      const a = area(r);
      if (Math.abs(a) < MIN_AREA) continue;
      if (a > 0) outer = r;
      else holes.push(r);
    }
    if (!outer) continue;
    const rings = [outer, ...holes];
    for (const r of rings) vertices += r.length;
    polys.push(rings.map((r) => r.map(toLonLat)));
  }
  console.log(`band ${index}: ${regions} regions, ${polys.length} kept, ${vertices} vertices, ${((performance.now() - started) / 1000).toFixed(0)}s`);
  return { type: 'Feature', properties: { b: index }, geometry: { type: 'MultiPolygon', coordinates: polys } };
}

const features = cfg.relief.highlightSteps.map((t, k) => band(t, k + 1));
// Shadows are traced on the inverted tone, so the same "at or above" rule applies
for (let i = 0; i < values.length; i++) values[i] = 255 - values[i];
features.push(...cfg.relief.shadowSteps.map((t, k) => band(255 - t, -(k + 1))));

const world = topology({ relief: { type: 'FeatureCollection', features } }, QUANTIZATION);
const json = JSON.stringify(world);
await Bun.write(OUT, json);
console.log(`wrote ${OUT}: ${(json.length / 1e6).toFixed(2)} MB, ${(Bun.gzipSync(Buffer.from(json)).length / 1e6).toFixed(2)} MB gzipped`);
