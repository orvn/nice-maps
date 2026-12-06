import { blend } from './colors';
import type { Country, CountryData, Energy } from './dataset';
import { fmtB, fmtPop, fmtUsd } from './format';

export type LensId = 'political' | 'pop' | 'gdp' | 'gdppc' | 'exports' | 'energy';

export interface Lens {
  id: LensId;
  kind: 'political' | 'seq' | 'cat';
  dom: [number, number];
  fmt: (v: number) => string;
  get: (c: CountryData, year: number) => number | null;
  fixed?: boolean;
}

export interface Filters {
  lens: LensId;
  year: number;
  regions: string[];
  popI: number;
  gdpI: number;
  energy: string[];
  partner: string[];
}

export interface Swatches {
  palette: string[];
  scale: string[];
  energy: Record<Energy, string>;
  muted: string;
  antarctica: string;
  hatch: string;
}

export interface Paint {
  fill: string;
  nodata: boolean;
}

export const YEAR0 = 2000;
export const YEAR1 = 2024;
export const YEARS = Array.from({ length: YEAR1 - YEAR0 + 1 }, (_, i) => YEAR0 + i);

const span = (year: number) => (year - YEAR0) / (YEAR1 - YEAR0);

// Benchmark years are interpolated geometrically
export const popAt = (c: CountryData, year: number) => c.pop_2000 * (c.pop_2024 / c.pop_2000) ** span(year);
export const gdpAt = (c: CountryData, year: number) =>
  c.gdp_2000 == null || c.gdp_2024 == null ? null : c.gdp_2000 * (c.gdp_2024 / c.gdp_2000) ** span(year);

const none = { dom: [1, 1] as [number, number], fmt: String, get: () => null };

export const LENSES: Lens[] = [
  { id: 'political', kind: 'political', ...none },
  { id: 'pop', kind: 'seq', dom: [0.5, 1500], fmt: fmtPop, get: popAt },
  { id: 'gdp', kind: 'seq', dom: [5, 30000], fmt: fmtB, get: gdpAt },
  {
    id: 'gdppc',
    kind: 'seq',
    dom: [500, 110000],
    fmt: fmtUsd,
    get: (c, year) => {
      const g = gdpAt(c, year);
      return g == null ? null : (g / popAt(c, year)) * 1000;
    },
  },
  { id: 'exports', kind: 'seq', dom: [5, 3500], fmt: fmtB, get: (c) => c.exports, fixed: true },
  { id: 'energy', kind: 'cat', ...none },
];

export const lensById = (id: string) => LENSES.find((l) => l.id === id) ?? LENSES[0];

export const POP_STEPS = [0, 1, 5, 10, 25, 50, 100, 250, 500, 1000];
export const GDP_STEPS = [0, 10, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

// Position of v in the lens domain on a log scale, 0 to 1
export function logT(L: Lens, v: number) {
  const [a, b] = L.dom;
  const t = (Math.log(v) - Math.log(a)) / (Math.log(b) - Math.log(a));
  return Math.min(1, Math.max(0, t));
}

export const dataFilterOn = (f: Filters) => !!(f.popI || f.gdpI || f.energy.length || f.partner.length);

export function passes(c: Country, f: Filters) {
  if (c.ant) return true;
  if (f.regions.length && !(c.region && f.regions.includes(c.region))) return false;
  if (!dataFilterOn(f)) return true;
  const d = c.data;
  if (!d) return false;
  if (f.popI && popAt(d, f.year) < POP_STEPS[f.popI]) return false;
  if (f.gdpI) {
    const g = gdpAt(d, f.year);
    if (g == null || g < GDP_STEPS[f.gdpI]) return false;
  }
  if (f.energy.length && !f.energy.includes(d.energy)) return false;
  if (f.partner.length && !f.partner.includes(d.partner)) return false;
  return true;
}

export function paintOf(c: Country, f: Filters, sw: Swatches): Paint {
  if (c.ant) return { fill: sw.antarctica, nodata: false };
  if (!passes(c, f)) return { fill: sw.muted, nodata: false };
  if (f.lens === 'political') return { fill: sw.palette[c.ci], nodata: false };
  const d = c.data;
  if (!d) return { fill: sw.hatch, nodata: true };
  if (f.lens === 'energy') return { fill: sw.energy[d.energy], nodata: false };
  const L = lensById(f.lens);
  const v = L.get(d, f.year);
  return v == null ? { fill: sw.hatch, nodata: true } : { fill: blend(sw.scale, logT(L, v)), nodata: false };
}

// 1-based rank of c among countries with a value for the lens
export function rankOf(c: CountryData, L: Lens, all: CountryData[], year: number): [number, number] | null {
  const v = L.get(c, year);
  if (v == null) return null;
  const vals = all.map((x) => L.get(x, year)).filter((x): x is number => x != null).sort((a, b) => b - a);
  return [vals.indexOf(v) + 1, vals.length];
}
