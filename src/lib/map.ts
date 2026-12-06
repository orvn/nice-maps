import * as maplibregl from 'maplibre-gl';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  ProjectionSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import cfg from '../content/map-style.json';
import colors from '../content/greedy-colors.json';

export interface MapSettings {
  globe: boolean;
}

export type PoliticalMap = ReturnType<typeof createPoliticalMap>;

const SOURCE = 'countries';
const OCEAN = 'ocean';
const FILL = 'countries-fill';
const LINE = 'countries-line';
const COAST = 'coast';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

// MapLibre resolves its worker next to its own module URL, which breaks once bundled,
// so copy:maplibre puts the worker in public/vendor
maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs');

// Colours in map-style.json are CSS variables from styles/variables.css or plain CSS colours
function cssColor(name: string) {
  if (!name.startsWith('--')) return name;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Palette index per country comes from scripts/greedy-colors.ts
function fillColor(): ExpressionSpecification {
  return ['to-color', ['at', ['get', 'ci'], ['literal', cfg.palette.map(cssColor)]]];
}

function projection({ globe }: MapSettings): ProjectionSpecification {
  return { type: globe ? 'globe' : 'mercator' };
}

async function loadCountries() {
  const res = await fetch(cfg.data);
  const data = (await res.json()) as FeatureCollection;
  const index = colors as Record<string, number>;
  for (const feature of data.features) {
    feature.properties = { ...feature.properties, ci: index[feature.properties?.name] ?? 0 };
  }
  return data;
}

function buildStyle(settings: MapSettings): StyleSpecification {
  return {
    version: 8,
    projection: projection(settings),
    sources: { [SOURCE]: { type: 'geojson', data: EMPTY } },
    layers: [
      {
        id: OCEAN,
        type: 'background',
        paint: { 'background-color': cssColor(cfg.oceanColor) },
      },
      // Under the fills, so only the outer half shows and reads as a coastline
      {
        id: COAST,
        type: 'line',
        source: SOURCE,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': cssColor(cfg.coastColor), 'line-width': cfg.coastWidth },
      },
      {
        id: FILL,
        type: 'fill',
        source: SOURCE,
        // Antialiased fill edges show as seams at partial opacity
        paint: {
          'fill-color': fillColor(),
          'fill-opacity': cfg.fillOpacity,
          'fill-antialias': false,
        },
      },
      {
        id: LINE,
        type: 'line',
        source: SOURCE,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': cssColor(cfg.borderColor), 'line-width': cfg.borderWidth },
      },
    ],
  };
}

// `settings` is the live Alpine state, read on every call so changes made while the data
// is still loading are applied once it lands
export function createPoliticalMap(container: HTMLElement, settings: MapSettings) {
  const map = new maplibregl.Map({
    container,
    style: buildStyle(settings),
    center: cfg.center as [number, number],
    zoom: cfg.zoom,
    minZoom: cfg.minZoom,
    maxZoom: cfg.maxZoom,
    attributionControl: false,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

  let loaded = false;
  let removed = false;

  const paintGlobe = () => map.setProjection(projection(settings));

  const ready = Promise.all([loadCountries(), map.once('load')]).then(([data]) => {
    if (removed) return;
    (map.getSource(SOURCE) as GeoJSONSource).setData(data);
    loaded = true;
    paintGlobe();
  });

  return {
    map,
    ready,

    setGlobe() {
      if (loaded) paintGlobe();
    },

    remove() {
      removed = true;
      map.remove();
    },
  };
}
