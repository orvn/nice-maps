// Palette index per country: bordering countries never match, nearby ones avoid it
// Run: bun scripts/greedy-colors.ts
import cfg from '../src/content/map-style.json';

type Pos = [number, number];
interface Feature {
  properties: { name: string };
  geometry: { type: string; coordinates: any };
}

const IN = 'public/countries.json';
const OUT = 'src/content/greedy-colors.json';
const PRECISION = 3; // ~100 m
const K = cfg.palette.length;
const NEAR = cfg.nearDegrees;

const data = JSON.parse(await Bun.file(IN).text()) as { features: Feature[] };
const features = data.features;
const n = features.length;
const names = features.map((f) => f.properties.name);
if (new Set(names).size !== n) throw new Error('country names must be unique');

const rings = (g: Feature['geometry']): Pos[][] =>
  g.type === 'Polygon' ? g.coordinates : g.coordinates.flat();
const vertices = features.map((f) => rings(f.geometry).flat() as Pos[]);

// Borders: shared vertices
const owners = new Map<string, Set<number>>();
vertices.forEach((vs, i) => {
  for (const [x, y] of vs) {
    const k = `${x.toFixed(PRECISION)},${y.toFixed(PRECISION)}`;
    let set = owners.get(k);
    if (!set) owners.set(k, (set = new Set()));
    set.add(i);
  }
});
const borders = Array.from({ length: n }, () => new Set<number>());
for (const set of owners.values()) {
  if (set.size < 2) continue;
  for (const a of set) for (const b of set) if (a !== b) borders[a].add(b);
}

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
for (const i of [...names.keys()].sort((a, b) => names[a].localeCompare(names[b]))) {
  out[names[i]] = color[i];
}
await Bun.write(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${OUT}`);
