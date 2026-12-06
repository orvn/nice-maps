import * as maplibregl from 'maplibre-gl';
import type {
  ExpressionSpecification,
  GeoJSONSource,
  LayerSpecification,
  LngLatBoundsLike,
  StyleSpecification,
} from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import cfg from '../content/map-style.json';
import { cssColor } from './colors';
import { graticule, greatCircle, unionBounds, type Bounds, type LngLat } from './geo';

export interface MapSettings {
  globe: boolean;
}

export interface MapHandlers {
  // Returns whether the feature is interactive, which drives the cursor
  onHover(key: string | null, x: number, y: number): boolean;
  onClick(key: string | null): void;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface FeaturePaint {
  fill: string;
  nodata: boolean;
  dim: boolean;
}

export type Focus = Partial<Record<'hover' | 'select' | 'compare', string | null>>;
export type PoliticalMap = ReturnType<typeof createPoliticalMap>;

const SOURCE = 'countries';
const GRATICULE = 'graticule';
const ARC = 'arc';
const ENDS = 'arc-ends';
const OCEAN = 'ocean';
const GRAT = 'graticule-lines';
const COAST = 'coast';
const FILL = 'countries-fill';
const NODATA = 'countries-nodata';
const LINE = 'countries-line';
const HOVER = 'outline-hover';
const COMPARE = 'outline-compare';
const SELECT = 'outline-select';
const HATCH = 'hatch';
const GLOBE_CLASS = 'is-globe';
// Screen-space offsets that fan the compare arc out like a field
const ARC_OFFSETS = [0, 14, -14, 28, -28];
// Visible disc radius relative to the sphere radius, perspective shrinks it
const GLOBE_VISIBLE = 0.88;
const FIT_MARGIN = 24;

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
const flag = (name: string): ExpressionSpecification => ['boolean', ['feature-state', name], false];
const globeState = ({ globe }: MapSettings) => (globe ? 1 : 0);

// Diagonal stripes that tile seamlessly, drawn at 2x
function hatchImage(light: string, dark: string) {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = dark;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if ((x + y) % 8 < 3) ctx.fillRect(x, y, 1, 1);
  }
  return ctx.getImageData(0, 0, size, size);
}

function outline(id: string, name: string, color: string, width: number, opacity: number): LayerSpecification {
  return {
    id,
    type: 'line',
    source: SOURCE,
    layout: { 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width, 'line-opacity': ['case', flag(name), opacity, 0] },
  };
}

function buildStyle(settings: MapSettings): StyleSpecification {
  const palette = cfg.palette.map(cssColor);
  const [from, to] = cfg.compareColors.map(cssColor);
  return {
    version: 8,
    state: { globe: { default: globeState(settings) } },
    projection: { type: PROJECTION },
    sources: {
      [SOURCE]: { type: 'geojson', data: EMPTY, promoteId: 'key' },
      [GRATICULE]: { type: 'geojson', data: graticule(cfg.graticuleStep) },
      [ARC]: { type: 'geojson', data: EMPTY, lineMetrics: true },
      [ENDS]: { type: 'geojson', data: EMPTY },
    },
    layers: [
      {
        id: OCEAN,
        type: 'background',
        paint: { 'background-color': cssColor(cfg.oceanColor) },
      },
      {
        id: GRAT,
        type: 'line',
        source: GRATICULE,
        paint: { 'line-color': cssColor(cfg.graticuleColor), 'line-width': cfg.graticuleWidth },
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
          'fill-color': ['to-color', ['coalesce', ['feature-state', 'fill'], ['at', ['get', 'ci'], ['literal', palette]]]],
          'fill-opacity': ['case', flag('dim'), cfg.dimOpacity, cfg.fillOpacity],
          'fill-antialias': false,
        },
      },
      {
        id: NODATA,
        type: 'fill',
        source: SOURCE,
        paint: {
          'fill-pattern': HATCH,
          'fill-opacity': ['case', flag('nodata'), ['case', flag('dim'), cfg.dimOpacity, 1], 0],
        },
      },
      {
        id: LINE,
        type: 'line',
        source: SOURCE,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': cssColor(cfg.borderColor), 'line-width': cfg.borderWidth },
      },
      outline(HOVER, 'hover', cssColor(cfg.hoverColor), 1.4, 0.55),
      outline(COMPARE, 'compare', to, 1.8, 1),
      outline(SELECT, 'select', cssColor(cfg.selectColor), 1.8, 1),
      ...ARC_OFFSETS.map(
        (offset, i): LayerSpecification => ({
          id: `${ARC}-${i}`,
          type: 'line',
          source: ARC,
          layout: { 'line-cap': 'round' },
          paint: {
            'line-width': i ? 1 : 1.5,
            'line-offset': offset,
            'line-opacity': 0.9 - Math.ceil(i / 2) * 0.14,
            'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, from, 1, to],
          },
        }),
      ),
      {
        id: ENDS,
        type: 'circle',
        source: ENDS,
        paint: {
          'circle-radius': 5,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': 'white',
          'circle-stroke-width': 2,
        },
      },
    ],
  };
}

// Zoom at which the globe fills the padded viewport
function globeZoom(map: maplibregl.Map) {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const p = map.getPadding();
  const r = (Math.min(w - (p.left ?? 0) - (p.right ?? 0), h - (p.top ?? 0) - (p.bottom ?? 0)) / 2) * 0.94;
  const z = Math.log2((r * 2 * Math.PI) / (512 * GLOBE_VISIBLE));
  return Math.min(cfg.maxZoom, Math.max(cfg.minZoom, z));
}

// Keeps padding inside the viewport, which MapLibre otherwise rejects
function safePadding(map: maplibregl.Map, p: Insets): Insets {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const kx = Math.min(1, (w - 120) / Math.max(1, p.left + p.right));
  const ky = Math.min(1, (h - 120) / Math.max(1, p.top + p.bottom));
  const k = Math.max(0, Math.min(kx, ky));
  return { top: p.top * k, bottom: p.bottom * k, left: p.left * k, right: p.right * k };
}

// `settings` is the live Alpine state, read on every call so changes made while the data
// is still loading are applied once it lands
export function createPoliticalMap(container: HTMLElement, settings: MapSettings, handlers: MapHandlers) {
  const map = new maplibregl.Map({
    container,
    style: buildStyle(settings),
    center: cfg.center as LngLat,
    zoom: cfg.zoom,
    minZoom: cfg.minZoom,
    maxZoom: cfg.maxZoom,
    attributionControl: false,
  });
  container.classList.toggle(GLOBE_CLASS, settings.globe);

  const [light, dark] = cfg.hatch.map(cssColor);
  map.setMissingStyleImageResolver(async (id) => {
    if (id === HATCH) map.addImage(HATCH, hatchImage(light, dark), { pixelRatio: 2 });
  });

  const canvas = map.getCanvas();
  map.on('mousemove', FILL, (e) => {
    const key = e.features?.[0]?.id;
    const active = handlers.onHover(key == null ? null : String(key), e.point.x, e.point.y);
    canvas.style.cursor = active ? 'pointer' : '';
  });
  map.on('mouseleave', FILL, () => {
    canvas.style.cursor = '';
    handlers.onHover(null, 0, 0);
  });
  map.on('movestart', () => handlers.onHover(null, 0, 0));
  map.on('click', (e) => {
    const hit = map.queryRenderedFeatures(e.point, { layers: [FILL] })[0];
    handlers.onClick(hit?.id == null ? null : String(hit.id));
  });

  let loaded = false;
  let removed = false;
  let frame = 0;
  let morph = globeState(settings);
  const focused: Record<string, string | null> = { hover: null, select: null, compare: null };
  const source = (id: string) => map.getSource(id) as GeoJSONSource;
  const compareColors = cfg.compareColors.map(cssColor);

  const setFlag = (name: string, key: string | null) => {
    const prev = focused[name];
    if (prev === key) return;
    if (prev) map.setFeatureState({ source: SOURCE, id: prev }, { [name]: false });
    if (key) map.setFeatureState({ source: SOURCE, id: key }, { [name]: true });
    focused[name] = key;
  };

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

  const ready = map.once('load').then(() => {
    if (removed) return;
    loaded = true;
    paintGlobe(false);
    if (settings.globe) map.jumpTo({ zoom: globeZoom(map) });
  });

  return {
    map,
    ready,

    setData(fc: FeatureCollection) {
      source(SOURCE).setData(fc);
    },

    paint(entries: Iterable<[string, FeaturePaint]>) {
      for (const [key, state] of entries) map.setFeatureState({ source: SOURCE, id: key }, state);
    },

    focus(f: Focus) {
      for (const name of ['hover', 'select', 'compare'] as const) {
        if (name in f) setFlag(name, f[name] ?? null);
      }
    },

    arc(a: LngLat | null, b: LngLat | null) {
      if (!a || !b) {
        source(ARC).setData(EMPTY);
        source(ENDS).setData(EMPTY);
        return;
      }
      source(ARC).setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: greatCircle(a, b) } }],
      });
      source(ENDS).setData({
        type: 'FeatureCollection',
        features: [a, b].map((p, i) => ({
          type: 'Feature',
          properties: { color: compareColors[i] },
          geometry: { type: 'Point', coordinates: p },
        })),
      });
    },

    // The standing padding from setPadding already frames the free area. A sphere cannot
    // show two distant countries at once, so the globe only turns to face them
    fit(bounds: Bounds[]) {
      const [[w, s], [e, n]] = unionBounds(bounds);
      if (morph > 0.5) {
        map.easeTo({ center: [(w + e) / 2, (s + n) / 2], duration: cfg.flyDuration });
        return;
      }
      map.fitBounds([[w, s], [e, n]] as LngLatBoundsLike, {
        padding: FIT_MARGIN,
        maxZoom: cfg.focusMaxZoom,
        duration: cfg.flyDuration,
      });
    },

    setPadding(padding: Insets) {
      map.setPadding(safePadding(map, padding));
    },

    home() {
      map.flyTo({ center: cfg.center as LngLat, zoom: settings.globe ? globeZoom(map) : cfg.zoom, duration: 800 });
    },

    zoomIn() {
      map.zoomIn({ duration: 350 });
    },

    zoomOut() {
      map.zoomOut({ duration: 350 });
    },

    setGlobe() {
      if (!loaded) return;
      paintGlobe(true);
      map.easeTo({ zoom: settings.globe ? globeZoom(map) : cfg.zoom, duration: cfg.globeTransition });
    },

    remove() {
      removed = true;
      cancelAnimationFrame(frame);
      map.remove();
    },
  };
}
