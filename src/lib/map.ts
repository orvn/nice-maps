import * as maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import cfg from '../content/map-style.json';

export type ColorTheme = 'rainbow' | 'monochrome' | 'random' | 'blue';

export interface MapSettings {
  colorTheme: ColorTheme;
  showBorders: boolean;
  borderWidth: number;
  oceanColor: string;
}

export type PoliticalMap = ReturnType<typeof createPoliticalMap>;

const SOURCE = 'countries';
const OCEAN = 'ocean';
const FILL = 'countries-fill';
const LINE = 'countries-line';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

// MapLibre resolves its worker next to its own module URL, which breaks once Vite bundles it,
// so copy:maplibre puts the worker in public/vendor
maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs');

const RAINBOW: ExpressionSpecification = ['to-color', ['concat', 'hsl(', ['get', 'hue'], ', 70%, 50%)']];
const RANDOM: ExpressionSpecification = ['get', 'random'];

function fillColor(theme: ColorTheme) {
  switch (theme) {
    case 'rainbow':
      return RAINBOW;
    case 'random':
      return RANDOM;
    default:
      return cfg.themeColors[theme];
  }
}

function lineWidth({ showBorders, borderWidth }: MapSettings) {
  return showBorders ? borderWidth : 0;
}

// Deterministic hue from the country name so the rainbow theme is stable across reloads
function nameHue(name: string) {
  let hash = 0;
  for (const char of name) hash += char.charCodeAt(0);
  return hash % 360;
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
  for (const feature of data.features) {
    feature.properties = { ...feature.properties, hue: nameHue(feature.properties?.name ?? '') };
  }
  rollRandom(data);
  return data;
}

function buildStyle(settings: MapSettings): StyleSpecification {
  return {
    version: 8,
    sources: { [SOURCE]: { type: 'geojson', data: EMPTY } },
    layers: [
      {
        id: OCEAN,
        type: 'background',
        paint: { 'background-color': settings.oceanColor },
      },
      {
        id: FILL,
        type: 'fill',
        source: SOURCE,
        // Antialiased fills draw their own hairline edge, with partial opacity that shows as seams between countries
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

  const ready = Promise.all([loadCountries(), map.once('load')]).then(([countries]) => {
    if (removed) return;
    data = countries;
    source()?.setData(data);
    paintTheme();
    paintBorders();
    paintOcean();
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

    remove() {
      removed = true;
      map.remove();
    },
  };
}
