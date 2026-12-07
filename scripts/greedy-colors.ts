// Palette index per country: bordering countries never match, nearby ones avoid it
// Run: bun scripts/greedy-colors.ts
import { decode } from '@toon-format/toon';
import { feature, neighbors } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import cfg from '../src/content/map-style.json';
import { keyFeatures, type Dataset } from '../src/lib/dataset';

type Pos = [number, number];

const IN = `public${cfg.data}`;
const OUT = 'src/content/greedy-colors.json';
const K = cfg.palette.length;
const NEAR = cfg.nearDegrees;

const topo = JSON.parse(await Bun.file(IN).text()) as Topology;
const dataset = decode(await Bun.file('src/content/dataset.toon').text()) as unknown as Dataset;
const countries = topo.objects.countries as GeometryCollection;
const features = keyFeatures(feature(topo, countries), dataset).features;
const n = features.length;
const keys = features.map((f) => String(f.properties?.key));
if (new Set(keys).size !== n) throw new Error('country keys must be unique');

// Borders come straight from the topology's shared arcs
const borders = neighbors(countries.geometries).map((list) => new Set(list));

const rings = (g: any): Pos[][] => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat());
const vertices = features.map((f) => rings(f.geometry).flat() as Pos[]);

// Near: any vertex within NEAR degrees, grid hashed, longitude scaled by latitude
const near = Array.from({ length: n }, () => new Set<number>());
const grid = new Map<string, [number, Pos][]>();
const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
vertices.forEach((vs, i) => {
  for (const p of vs) {
    const k = cellKey(Math.floor(p[0] / NEAR), Math.floor(p[1] / NEAR));
    let bucket = grid.get(k);
    if (!bucket) grid.set(k, (bucket = []));
    bucket.push([i, p]);
  }
});
const close = ([x1, y1]: Pos, [x2, y2]: Pos) => {
  const dx = (x1 - x2) * Math.cos(((y1 + y2) / 2) * (Math.PI / 180));
  const dy = y1 - y2;
  return dx * dx + dy * dy < NEAR * NEAR;
};
vertices.forEach((vs, i) => {
  for (const p of vs) {
    const cx = Math.floor(p[0] / NEAR);
    const cy = Math.floor(p[1] / NEAR);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        for (const [j, q] of grid.get(cellKey(cx + ox, cy + oy)) ?? []) {
          if (j === i || borders[i].has(j) || near[i].has(j)) continue;
          if (close(p, q)) {
            near[i].add(j);
            near[j].add(i);
          }
        }
      }
    }
  }
});

// Second ring: neighbours of neighbours
const second = borders.map((set, i) => {
  const out = new Set<number>();
  for (const j of set) for (const k of borders[j]) if (k !== i && !set.has(k)) out.add(k);
  return out;
});

// DSatur order, lowest penalty colour wins
function greedyColors(borders: Set<number>[], near: Set<number>[], second: Set<number>[], k: number) {
  const n = borders.length;
  const color = new Array<number>(n).fill(-1);
  const usage = new Array<number>(k).fill(0);

  const saturation = (i: number) => {
    const seen = new Set<number>();
    for (const j of borders[i]) if (color[j] >= 0) seen.add(color[j]);
    for (const j of near[i]) if (color[j] >= 0) seen.add(color[j]);
    return seen.size;
  };
  const degree = (i: number) => borders[i].size + near[i].size;

  for (let step = 0; step < n; step++) {
    let pick = -1;
    for (let i = 0; i < n; i++) {
      if (color[i] >= 0) continue;
      if (
        pick < 0 ||
        saturation(i) > saturation(pick) ||
        (saturation(i) === saturation(pick) && degree(i) > degree(pick))
      ) {
        pick = i;
      }
    }

    let best = 0;
    let bestScore = Infinity;
    for (let c = 0; c < k; c++) {
      let score = usage[c] / n;
      for (const j of borders[pick]) if (color[j] === c) score += 1000;
      for (const j of near[pick]) if (color[j] === c) score += 10;
      for (const j of second[pick]) if (color[j] === c) score += 1;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    color[pick] = best;
    usage[best]++;
  }

  return { color, usage };
}

const { color, usage } = greedyColors(borders, near, second, K);

const count = (sets: Set<number>[]) => {
  let same = 0;
  let edges = 0;
  sets.forEach((set, i) => {
    for (const j of set) {
      if (j > i) {
        edges++;
        if (color[i] === color[j]) same++;
      }
    }
  });
  return `${same} same-colour of ${edges}`;
};
console.log(`${n} countries, ${K} colours, near threshold ${NEAR}°`);
console.log(`land borders: ${count(borders)}`);
console.log(`near pairs:   ${count(near)}`);
console.log(`second ring:  ${count(second)}`);
console.log(`usage:        ${usage.join(' ')}`);

const out: Record<string, number> = {};
for (const i of [...keys.keys()].sort((a, b) => keys[a].localeCompare(keys[b]))) {
  out[keys[i]] = color[i];
}
await Bun.write(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${OUT}`);
