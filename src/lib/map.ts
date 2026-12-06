import * as maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, GeoJSONSource, StyleSpecification } from 'maplibre-gl';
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
const GLOBE_CLASS = 'is-globe';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

// MapLibre resolves its worker next to its own module URL, which breaks once bundled,
// so copy:maplibre puts the worker in public/vendor
maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-worker.mjs');

// The projection follows the `globe` global state, 0 flat to 1 sphere, so the toggle can
// animate it without rebuilding the projection
const PROJECTION: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['global-state', 'globe'],
  0,
  'mercator',
  1,
  'vertical-perspective',
];

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Colours in map-style.json are CSS variables from styles/variables.css or plain CSS colours
function cssColor(name: string) {
  if (!name.startsWith('--')) return name;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Palette index per country comes from scripts/greedy-colors.ts
function fillColor(): ExpressionSpecification {
  return ['to-color', ['at', ['get', 'ci'], ['literal', cfg.palette.map(cssColor)]]];
}

function globeState({ globe }: MapSettings) {
  return globe ? 1 : 0;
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
    state: { globe: { default: globeState(settings) } },
    projection: { type: PROJECTION },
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
  container.classList.toggle(GLOBE_CLASS, settings.globe);

  let loaded = false;
  let removed = false;
  let frame = 0;
  let morph = globeState(settings);

  // Eases the projection from wherever it is to the setting, the class keeps the space
  // colour behind the sphere until it is flat again
  const paintGlobe = (animate: boolean) => {
    cancelAnimationFrame(frame);
    const from = morph;
    const to = globeState(settings);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ms = animate && !reduced ? cfg.globeTransition : 0;
    const start = performance.now();
    container.classList.add(GLOBE_CLASS);
    const step = (now: number) => {
      const p = ms ? Math.min(1, (now - start) / ms) : 1;
      morph = from + (to - from) * easeInOut(p);
      map.setGlobalStateProperty('globe', morph);
      if (p < 1) frame = requestAnimationFrame(step);
      else if (!to) container.classList.remove(GLOBE_CLASS);
    };
    step(start);
  };

  const ready = Promise.all([loadCountries(), map.once('load')]).then(([data]) => {
    if (removed) return;
    (map.getSource(SOURCE) as GeoJSONSource).setData(data);
    loaded = true;
    paintGlobe(false);
  });

  return {
    map,
    ready,

    setGlobe() {
      if (loaded) paintGlobe(true);
    },

    remove() {
      removed = true;
      cancelAnimationFrame(frame);
      map.remove();
    },
  };
}
