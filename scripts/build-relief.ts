// Hill shading: Natural Earth's 1:50m shaded relief reprojected to Web Mercator tiles and
// masked to the countries in the world file. Tiles hold the relief tone as a fake elevation,
// the map colors it at runtime, see the color-relief layer in src/lib/map.ts
// Run: bun scripts/build-relief.ts, after build:world, which provides the land mask
import { mkdirSync } from 'node:fs';
import type { Position } from 'geojson';
import sharp from 'sharp';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import cfg from '../src/content/map-style.json';

const SOURCE = 'https://naciscdn.org/naturalearth/50m/raster/SR_50M.zip';
const CACHE = 'node_modules/.cache/nice-maps';
const OUT = `public${cfg.relief.tiles.split('/{z}')[0]}`;
const TILE = 512;
// The tone of flat land and sea in the relief, darker is shadow, lighter is lit
const NEUTRAL = cfg.relief.neutral;
const RAD = Math.PI / 180;

const zip = Bun.file(`${CACHE}/SR_50M.zip`);
if (!(await zip.exists())) {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`${res.status} ${SOURCE}`);
  await Bun.write(zip, await res.arrayBuffer());
}
const tif = `${CACHE}/SR_50M/SR_50M.tif`;
if (!(await Bun.file(tif).exists())) await Bun.$`unzip -o -q ${zip.name} -d ${CACHE}/SR_50M`;
const relief = sharp(tif).extractChannel(0);
const full = await relief.metadata();
let gray: Buffer;
let W = 0;
let H = 0;

// The relief resampled to about the pixel density of a zoom level, so low zooms average the
// texture away instead of aliasing on it
async function loadLevel(z: number) {
  W = Math.min(full.width!, 2 ** z * TILE * 1.5);
  H = Math.round(W / 2);
  gray = await relief.clone().resize(W, H, { kernel: 'lanczos3' }).raw().toBuffer();
}

// Bilinear sample of the equirectangular relief
function sample(lon: number, lat: number) {
  const u = ((lon + 180) / 360) * W - 0.5;
  const v = ((90 - lat) / 180) * H - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.max(0, Math.min(H - 2, Math.floor(v)));
  const fx = u - x0;
  const fy = v - y0;
  const xa = ((x0 % W) + W) % W;
  const xb = (xa + 1) % W;
  const top = gray[y0 * W + xa] * (1 - fx) + gray[y0 * W + xb] * fx;
  const bottom = gray[(y0 + 1) * W + xa] * (1 - fx) + gray[(y0 + 1) * W + xb] * fx;
  return top * (1 - fy) + bottom * fy;
}

const mercX = (lon: number) => (lon + 180) / 360;
const mercY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-89.9, Math.min(89.9, lat)) * RAD) / 2)) / Math.PI) / 2;
const latOf = (y: number) => (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y))) - Math.PI / 2) / RAD;

const topo = (await Bun.file(`public${cfg.data}`).json()) as Topology;
const rings: { ring: Position[]; box: number[] }[] = [];
for (const f of feature(topo, topo.objects.countries as GeometryCollection).features) {
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const poly of polys) {
    for (const ring of poly) {
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of ring) {
        if (x < box[0]) box[0] = x;
        if (y < box[1]) box[1] = y;
        if (x > box[2]) box[2] = x;
        if (y > box[3]) box[3] = y;
      }
      rings.push({ ring, box });
    }
  }
}

// Scanline fill of every ring into the tile, even-odd so holes stay open
function landMask(z: number, tx: number, ty: number) {
  const n = 2 ** z;
  const scale = n * TILE;
  const ox = tx * TILE;
  const oy = ty * TILE;
  const west = (tx / n) * 360 - 180;
  const east = ((tx + 1) / n) * 360 - 180;
  const north = latOf(ty / n);
  const south = latOf((ty + 1) / n);
  const rows: number[][] = Array.from({ length: TILE }, () => []);
  for (const { ring, box } of rings) {
    if (box[2] < west || box[0] > east || box[3] < south || box[1] > north) continue;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = mercX(ring[j][0]) * scale - ox;
      const ay = mercY(ring[j][1]) * scale - oy;
      const bx = mercX(ring[i][0]) * scale - ox;
      const by = mercY(ring[i][1]) * scale - oy;
      if (ay === by) continue;
      const top = Math.min(ay, by);
      const bottom = Math.max(ay, by);
      const first = Math.max(0, Math.ceil(top - 0.5));
      const last = Math.min(TILE - 1, Math.ceil(bottom - 0.5) - 1);
      for (let r = first; r <= last; r++) rows[r].push(ax + ((r + 0.5 - ay) / (by - ay)) * (bx - ax));
    }
  }
  const mask = new Uint8Array(TILE * TILE);
  rows.forEach((xs, r) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(TILE - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let c = from; c <= to; c++) mask[r * TILE + c] = 1;
    }
  });
  return mask;
}

let bytes = 0;
let tiles = 0;
const jobs: Promise<unknown>[] = [];
for (let z = 0; z <= cfg.relief.maxZoom; z++) {
  await loadLevel(z);
  const n = 2 ** z;
  const scale = n * TILE;
  for (let tx = 0; tx < n; tx++) {
    mkdirSync(`${OUT}/${z}/${tx}`, { recursive: true });
    for (let ty = 0; ty < n; ty++) {
      const mask = landMask(z, tx, ty);
      const tone = Buffer.alloc(TILE * TILE);
      for (let py = 0; py < TILE; py++) {
        const lat = latOf((ty * TILE + py + 0.5) / scale);
        for (let px = 0; px < TILE; px++) {
          const i = py * TILE + px;
          const lon = ((tx * TILE + px + 0.5) / scale) * 360 - 180;
          tone[i] = mask[i] ? Math.round(sample(lon, lat)) : NEUTRAL;
        }
      }
      jobs.push(
        sharp(tone, { raw: { width: TILE, height: TILE, channels: 1 } })
          .webp({ quality: 75, effort: 6 })
          .toFile(`${OUT}/${z}/${tx}/${ty}.webp`)
          .then((out) => {
            bytes += out.size;
            tiles++;
          }),
      );
    }
  }
}
await Promise.all(jobs);
console.log(`wrote ${tiles} tiles to ${OUT}, ${(bytes / 1e6).toFixed(2)} MB`);
