// Base map data: world-atlas 1:10m countries plus Natural Earth lakes, rivers and populated
// places, each simplified to its own tolerance, then merged into one quantized TopoJSON
// Run: bun scripts/build-world.ts
import type { Feature, FeatureCollection, GeoJsonProperties } from 'geojson';
import { feature, quantize } from 'topojson-client';
import { topology } from 'topojson-server';
import { presimplify, simplify } from 'topojson-simplify';
import type { GeometryCollection, Topology } from 'topojson-specification';
import cfg from '../src/content/map-style.json';

const ATLAS = 'https://unpkg.com/world-atlas@2.0.2/countries-10m.json';
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';
const CACHE = 'node_modules/.cache/nice-maps';
const OUT = `public${cfg.data}`;
const QUANTIZATION = 1e5;
// Visvalingam thresholds in square degrees. Borders keep sub-pixel detail at the max zoom,
// rivers are decoration and lose their smallest meanders
const WEIGHTS = { countries: 2e-5, lakes: 4e-5, rivers: 8e-5 };

type Props = NonNullable<GeoJsonProperties>;
type Pick = (p: Props) => GeoJsonProperties | false;

async function fetchJson(url: string) {
  const file = Bun.file(`${CACHE}/${url.split('/').pop()}`);
  if (!(await file.exists())) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    await Bun.write(file, await res.arrayBuffer());
  }
  return file.json();
}

// Keeps the features `pick` accepts, with only the properties it returns
function collect(fc: FeatureCollection, pick: Pick): FeatureCollection {
  const features: Feature[] = [];
  for (const f of fc.features) {
    const properties = pick(f.properties ?? {});
    if (properties) features.push({ type: 'Feature', id: f.id, properties, geometry: f.geometry });
  }
  return { type: 'FeatureCollection', features };
}

// Rings that simplification collapsed are dropped rather than left degenerate
function prune(fc: FeatureCollection) {
  for (const f of fc.features) {
    const g = f.geometry as any;
    if (g?.type === 'Polygon') g.coordinates = g.coordinates.filter((r: unknown[]) => r.length >= 4);
    else if (g?.type === 'MultiPolygon') {
      g.coordinates = g.coordinates.map((p: unknown[][]) => p.filter((r) => r.length >= 4)).filter((p: unknown[]) => p.length);
    }
  }
  fc.features = fc.features.filter((f) => (f.geometry as any)?.coordinates?.length);
  return fc;
}

// Simplified through its own topology so shared borders stay shared, then back to GeoJSON
// without the weights presimplify appends to every point
function simplified(fc: FeatureCollection, weight: number): FeatureCollection {
  const topo = simplify(presimplify(topology({ layer: fc })), weight);
  const out = feature(topo, topo.objects.layer as GeometryCollection);
  const strip = (c: any): any => (typeof c[0] === 'number' ? [c[0], c[1]] : c.map(strip));
  for (const f of out.features) (f.geometry as any).coordinates = strip((f.geometry as any).coordinates);
  return prune(out);
}

const atlas = (await fetchJson(ATLAS)) as Topology;
const countries = simplified(feature(atlas, atlas.objects.countries as GeometryCollection), WEIGHTS.countries);
const lakes = simplified(
  collect(await fetchJson(`${NE}/ne_10m_lakes.geojson`), (p) => ({ z: p.min_zoom })),
  WEIGHTS.lakes,
);
const rivers = simplified(
  collect(await fetchJson(`${NE}/ne_10m_rivers_lake_centerlines.geojson`), (p) =>
    p.featurecla === 'River' ? { z: p.min_zoom, r: p.scalerank } : false,
  ),
  WEIGHTS.rivers,
);
// n name, z the zoom Natural Earth suggests it appears at, c set on national capitals
const places = collect(await fetchJson(`${NE}/ne_10m_populated_places_simple.geojson`), (p) =>
  /station|historic/i.test(p.featurecla) ? false : { n: p.name.replace(/\s+/g, ' '), z: p.min_zoom, ...(p.adm0cap ? { c: 1 } : {}) },
);

const world = quantize(topology({ countries, lakes, rivers, places }), QUANTIZATION);
const json = JSON.stringify(world);
await Bun.write(OUT, json);

const vertices = (name: string) => {
  const used = new Set<number>();
  const walk = (a: any) => (typeof a === 'number' ? used.add(a < 0 ? ~a : a) : a.forEach(walk));
  for (const g of (world.objects[name] as GeometryCollection).geometries) if ('arcs' in g) walk(g.arcs);
  let n = 0;
  for (const i of used) n += world.arcs[i].length;
  return n;
};
for (const [name, fc] of Object.entries({ countries, lakes, rivers, places })) {
  console.log(`${name.padEnd(10)} ${String(fc.features.length).padStart(5)} features ${String(vertices(name)).padStart(7)} vertices`);
}
console.log(`wrote ${OUT}: ${(json.length / 1e6).toFixed(2)} MB, ${(Bun.gzipSync(Buffer.from(json)).length / 1e6).toFixed(2)} MB gzipped`);
