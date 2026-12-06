import type { Feature, FeatureCollection } from 'geojson';
import { largestRing, ringBounds, ringCentroid, type Bounds, type LngLat } from './geo';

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

// Features without a code are keyed by name
export function featureKey(f: Feature) {
  const id = String(f.id ?? '-99');
  return id === '-99' ? String(f.properties?.name) : id;
}

// Adds the key and palette index the map layers read
export function decorate(fc: FeatureCollection, colors: Record<string, number>) {
  for (const f of fc.features) {
    f.properties = { ...f.properties, key: featureKey(f), ci: colors[String(f.properties?.name)] ?? 0 };
  }
  return fc;
}

export function buildCountries(fc: FeatureCollection, dataset: Dataset, colors: Record<string, number>): Country[] {
  const byIso = new Map(dataset.countries.map((c) => [c.iso3, c]));
  const regionOf = new Map<string, string>();
  for (const [code, keys] of Object.entries(dataset.region_members)) {
    for (const k of keys) regionOf.set(k, code);
  }
  return fc.features.map((f) => {
    const key = featureKey(f);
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
      ci: colors[mapName] ?? 0,
      bounds: ring ? ringBounds(ring) : [[0, 0], [0, 0]],
      anchor: ring ? ringCentroid(ring) : [0, 0],
    };
  });
}

export const capitalOf = (c: Country): LngLat => (c.data ? [c.data.lon, c.data.lat] : c.anchor);
