import type { FeatureCollection } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { largestRing, ringBounds, ringCentroid, unwrapAntimeridian, type Bounds, type LngLat } from './geo';

export type Energy = 'exporter' | 'balanced' | 'importer';

export interface CountryData {
  iso3: string;
  name: string;
  capital: string;
  lon: number;
  lat: number;
  pop_2000: number;
  pop_2024: number;
  gdp_2000: number | null;
  gdp_2024: number | null;
  exports: number;
  partner: string;
  energy: Energy;
  source: string;
}

export interface Dataset {
  regions: { code: string; label: string }[];
  countries: CountryData[];
  codes: { id: string; iso3: string }[];
  blocs: Record<string, string[]>;
  region_members: Record<string, string[]>;
}

export interface Country {
  key: string;
  iso3: string | null;
  name: string;
  region: string | null;
  data: CountryData | null;
  ant: boolean;
  ci: number;
  bounds: Bounds;
  anchor: LngLat;
}

const ANTARCTICA = 'ATA';

export interface World {
  countries: FeatureCollection;
  lakes: FeatureCollection;
  rivers: FeatureCollection;
  places: FeatureCollection;
}

// One TopoJSON carries every base layer, see scripts/build-world.ts
export async function fetchWorld(url: string): Promise<World> {
  const topo = (await (await fetch(url)).json()) as Topology;
  const layer = (name: string) => feature(topo, topo.objects[name] as GeometryCollection);
  return {
    countries: unwrapAntimeridian(layer('countries')),
    lakes: unwrapAntimeridian(layer('lakes')),
    rivers: unwrapAntimeridian(layer('rivers')),
    places: layer('places'),
  };
}

// Shade bands for the hills, loaded after the world so the map shows first
export async function fetchRelief(url: string): Promise<FeatureCollection> {
  const topo = (await (await fetch(url)).json()) as Topology;
  return feature(topo, topo.objects.relief as GeometryCollection);
}

// Keys are ISO3 from the code table. A feature without a numeric id, or sharing one with an
// earlier feature, is keyed by name
export function keyFeatures(fc: FeatureCollection, dataset: Dataset) {
  const iso = new Map(dataset.codes.map((c) => [c.id, c.iso3]));
  const seen = new Set<string>();
  for (const f of fc.features) {
    const name = String(f.properties?.name);
    const code = f.id == null ? undefined : iso.get(String(f.id));
    const key = code && !seen.has(code) ? code : name;
    seen.add(key);
    f.properties = { ...f.properties, key };
  }
  return fc;
}

// Adds the keys and palette indexes the map layers read
export function decorate(fc: FeatureCollection, dataset: Dataset, colors: Record<string, number>) {
  keyFeatures(fc, dataset);
  for (const f of fc.features) f.properties = { ...f.properties, ci: colors[String(f.properties?.key)] ?? 0 };
  return fc;
}

export function buildCountries(fc: FeatureCollection, dataset: Dataset): Country[] {
  const byIso = new Map(dataset.countries.map((c) => [c.iso3, c]));
  const regionOf = new Map<string, string>();
  for (const [code, keys] of Object.entries(dataset.region_members)) {
    for (const k of keys) regionOf.set(k, code);
  }
  return fc.features.map((f) => {
    const key = String(f.properties?.key);
    const mapName = String(f.properties?.name ?? key);
    const data = byIso.get(key) ?? null;
    const ring = largestRing(f.geometry);
    return {
      key,
      iso3: key === mapName ? null : key,
      name: data?.name ?? mapName,
      region: regionOf.get(key) ?? null,
      data,
      ant: key === ANTARCTICA,
      ci: Number(f.properties?.ci ?? 0),
      bounds: ring ? ringBounds(ring) : [[0, 0], [0, 0]],
      anchor: ring ? ringCentroid(ring) : [0, 0],
    };
  });
}

export const capitalOf = (c: Country): LngLat => (c.data ? [c.data.lon, c.data.lat] : c.anchor);
