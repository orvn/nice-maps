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

export type ColorTheme = 'pastel' | 'monochrome' | 'random' | 'blue';

export interface MapSettings {
  colorTheme: ColorTheme;
  showBorders: boolean;
  borderWidth: number;
  oceanColor: string;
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

const PASTEL: ExpressionSpecification = ['to-color', ['at', ['get', 'ci'], ['literal', cfg.palette]]];
const RANDOM: ExpressionSpecification = ['get', 'random'];

function fillColor(theme: ColorTheme) {
  switch (theme) {
    case 'pastel':
      return PASTEL;
    case 'random':
      return RANDOM;
    default:
      return cfg.themeColors[theme];
  }
}

function lineWidth({ showBorders, borderWidth }: MapSettings) {
  return showBorders ? borderWidth : 0;
}

function projection({ globe }: MapSettings): ProjectionSpecification {
  return { type: globe ? 'globe' : 'mercator' };
}

function randomHex() {
  return '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
}

function rollRandom(data: FeatureCollection) {
  for (const feature of data.features) {
    feature.properties = { ...feature.properties, random: randomHex() };
  }
}

async function loadCountries() {
  const res = await fetch(cfg.data);
  const data = (await res.json()) as FeatureCollection;
  // Palette index from scripts/greedy-colors.ts
  const index = colors as Record<string, number>;
  for (const feature of data.features) {
    feature.properties = { ...feature.properties, ci: index[feature.properties?.name] ?? 0 };
  }
  rollRandom(data);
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
        paint: { 'background-color': settings.oceanColor },
      },
      // Under the fills, so only the outer half shows and reads as a coastline
      {
        id: COAST,
        type: 'line',
        source: SOURCE,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': cfg.coastColor, 'line-width': cfg.coastWidth },
      },
      {
        id: FILL,
        type: 'fill',
        source: SOURCE,
        // Antialiased fill edges show as seams at partial opacity
        paint: {
          'fill-color': fillColor(settings.colorTheme),
          'fill-opacity': cfg.fillOpacity,
          'fill-antialias': false,
        },
      },
      {
        id: LINE,
        type: 'line',
        source: SOURCE,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': cfg.borderColor, 'line-width': lineWidth(settings) },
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

  let data: FeatureCollection | undefined;
  let removed = false;
  const source = () => map.getSource(SOURCE) as GeoJSONSource | undefined;

  const paintTheme = () => map.setPaintProperty(FILL, 'fill-color', fillColor(settings.colorTheme));
  const paintBorders = () => map.setPaintProperty(LINE, 'line-width', lineWidth(settings));
  const paintOcean = () => map.setPaintProperty(OCEAN, 'background-color', settings.oceanColor);
  const paintGlobe = () => map.setProjection(projection(settings));

  const ready = Promise.all([loadCountries(), map.once('load')]).then(([countries]) => {
    if (removed) return;
    data = countries;
    source()?.setData(data);
    paintTheme();
    paintBorders();
    paintOcean();
    paintGlobe();
  });

  return {
    map,
    ready,

    setTheme() {
      if (!data) return;
      if (settings.colorTheme === 'random') {
        rollRandom(data);
        source()?.setData(data);
      }
      paintTheme();
    },

    setBorders() {
      if (data) paintBorders();
    },

    setOcean() {
      if (data) paintOcean();
    },

    setGlobe() {
      if (data) paintGlobe();
    },

    remove() {
      removed = true;
      map.remove();
    },
  };
}
