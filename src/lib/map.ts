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
import { cssColor, withAlpha } from './colors';
import { graticule, greatCircle, unionBounds, type Bounds, type LngLat } from './geo';
import type { World } from './dataset';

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
const LAKES = 'lakes';
const RIVERS = 'rivers';
const PLACES = 'places';
const RELIEF = 'relief';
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
const LAKE_FILL = 'lakes-fill';
const LAKE_LINE = 'lakes-line';
const RIVER = 'rivers-line';
const PLACE_DOT = 'places-dot';
const PLACE_LABEL = 'places-label';
const GLOBE_CLASS = 'is-globe';
const FIELD_CLASS = 'nm-field';
const SVG = 'http://www.w3.org/2000/svg';
// Screen-space offsets that fan the compare arc out like a field
const ARC_OFFSETS = [0, 14, -14, 28, -28];
// Dipole shells behind the globe, in globe radii
const FIELD_SHELLS = [1.12, 1.3, 1.55, 1.9, 2.4, 3.1, 4.1];
// Share of the free area the globe fills when toggled on
const GLOBE_FIT = 0.94;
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
// Natural Earth suggests a zoom per feature. Filters see the integer tile zoom, so a lead of
// one level lands the fractional view near the suggestion
const ZOOM_LEAD = 1;
const visible: ExpressionSpecification = ['<=', ['get', 'z'], ['+', ['zoom'], ZOOM_LEAD]];
const capital: ExpressionSpecification = ['==', ['get', 'c'], 1];

// The relief tiles hold Natural Earth's shaded relief tone as elevation. Shadows darken toward
// one color, lit slopes lighten toward another, flat ground stays clear
function reliefRamp(): ExpressionSpecification {
  const r = cfg.relief;
  const shadow = cssColor(r.shadow);
  const highlight = cssColor(r.highlight);
  return [
    'interpolate',
    ['linear'],
    ['elevation'],
    r.neutral - r.shadowRange,
    withAlpha(shadow, r.shadowAlpha),
    r.neutral,
    withAlpha(shadow, 0),
    r.neutral + 0.5,
    withAlpha(highlight, 0),
    r.neutral + r.highlightRange,
    withAlpha(highlight, r.highlightAlpha),
  ];
}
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
  const place = cssColor(cfg.placeColor);
  const [from, to] = cfg.compareColors.map(cssColor);
  return {
    version: 8,
    glyphs: cfg.glyphs,
    state: { globe: { default: globeState(settings) } },
    projection: { type: PROJECTION },
    sources: {
      [SOURCE]: { type: 'geojson', data: EMPTY, promoteId: 'key' },
      [GRATICULE]: { type: 'geojson', data: graticule(cfg.graticuleStep) },
      [ARC]: { type: 'geojson', data: EMPTY, lineMetrics: true },
      [ENDS]: { type: 'geojson', data: EMPTY },
      [LAKES]: { type: 'geojson', data: EMPTY },
      [RIVERS]: { type: 'geojson', data: EMPTY },
      [PLACES]: { type: 'geojson', data: EMPTY },
      [RELIEF]: {
        type: 'raster-dem',
        tiles: [cfg.relief.tiles],
        tileSize: 512,
        maxzoom: cfg.relief.maxZoom,
        encoding: 'custom',
        redFactor: 1,
        greenFactor: 0,
        blueFactor: 0,
        baseShift: 0,
      },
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
        paint: {
          'fill-color': ['to-color', ['coalesce', ['feature-state', 'fill'], ['at', ['get', 'ci'], ['literal', palette]]]],
          'fill-opacity': ['case', flag('dim'), cfg.dimOpacity, cfg.fillOpacity],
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
        id: RELIEF,
        type: 'color-relief',
        source: RELIEF,
        paint: { 'color-relief-color': reliefRamp() },
      },
      {
        id: LAKE_FILL,
        type: 'fill',
        source: LAKES,
        filter: visible,
        paint: { 'fill-color': cssColor(cfg.lakeColor) },
      },
      {
        id: LAKE_LINE,
        type: 'line',
        source: LAKES,
        filter: visible,
        paint: {
          'line-color': cssColor(cfg.lakeLineColor),
          'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.4, 8, 1.2],
          'line-opacity': 0.5,
        },
      },
      // Natural Earth ranks rivers 0 to 10, the higher the smaller
      {
        id: RIVER,
        type: 'line',
        source: RIVERS,
        filter: visible,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cssColor(cfg.riverColor),
          'line-opacity': 0.55,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            2,
            ['-', 0.9, ['*', 0.06, ['get', 'r']]],
            8,
            ['-', 3, ['*', 0.2, ['get', 'r']]],
          ],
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
      {
        id: PLACE_DOT,
        type: 'circle',
        source: PLACES,
        filter: visible,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, ['case', capital, 3, 2], 8, ['case', capital, 5, 3.5]],
          'circle-color': ['case', capital, 'white', place],
          'circle-stroke-color': ['case', capital, place, 'white'],
          'circle-stroke-width': ['case', capital, 1.5, 1],
        },
      },
      {
        id: PLACE_LABEL,
        type: 'symbol',
        source: PLACES,
        filter: visible,
        layout: {
          'text-field': ['get', 'n'],
          'text-font': ['case', capital, ['literal', [cfg.capitalFont]], ['literal', [cfg.placeFont]]],
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 10.5, 8, 13],
          'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
          'text-radial-offset': 0.7,
          'text-justify': 'auto',
          'text-max-width': 8,
          'text-letter-spacing': 0.01,
          'symbol-sort-key': ['get', 'z'],
        },
        paint: {
          'text-color': cssColor(cfg.labelColor),
          'text-halo-color': cssColor(cfg.haloColor),
          'text-halo-width': 1.2,
          'text-halo-blur': 0.4,
        },
      },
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

// Distance from the camera to the center point, in px
function focalLength(map: maplibregl.Map) {
  return (0.5 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360)) * map.getContainer().clientHeight;
}

// MapLibre scales the sphere with the center latitude and puts the camera one globe radius
// beyond its usual distance to the center point, which perspective then shrinks
function globeScreenRadius(map: maplibregl.Map) {
  const lat = (map.getCenter().lat * Math.PI) / 180;
  const R = (512 * 2 ** map.getZoom()) / (2 * Math.PI) / Math.cos(lat);
  return R / Math.sqrt(1 + (2 * R) / focalLength(map));
}

// Zoom at which the globe fills the padded viewport, the inverse of globeScreenRadius
function globeZoom(map: maplibregl.Map) {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const p = map.getPadding();
  const rt = (Math.min(w - (p.left ?? 0) - (p.right ?? 0), h - (p.top ?? 0) - (p.bottom ?? 0)) / 2) * GLOBE_FIT;
  const f = focalLength(map);
  const R = (rt * rt) / f + Math.sqrt(rt ** 4 / (f * f) + rt * rt);
  const lat = (map.getCenter().lat * Math.PI) / 180;
  const z = Math.log2((R * 2 * Math.PI * Math.cos(lat)) / 512);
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

// SVG under the canvas: the globe's edge ring and the field lines, r = L R sin²θ per shell
function buildField() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', FIELD_CLASS);
  svg.setAttribute('aria-hidden', 'true');
  const edge = document.createElementNS(SVG, 'circle');
  svg.append(edge);
  const shells = FIELD_SHELLS.flatMap((L, i) =>
    [1, -1].map((side) => {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('opacity', String(0.34 - i * 0.04));
      svg.append(path);
      return { path, L, side };
    }),
  );
  return { svg, edge, shells };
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
  const field = buildField();
  container.prepend(field.svg);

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

  const drawField = () => {
    if (morph <= 0) {
      field.svg.style.display = 'none';
      return;
    }
    field.svg.style.display = '';
    field.svg.style.opacity = String(morph);
    const { x: cx, y: cy } = map.project(map.getCenter());
    const R = globeScreenRadius(map);
    field.edge.setAttribute('cx', cx.toFixed(1));
    field.edge.setAttribute('cy', cy.toFixed(1));
    field.edge.setAttribute('r', (R + 0.5).toFixed(1));
    for (const { path, L, side } of field.shells) {
      let d = '';
      for (let t = 0.02; t < Math.PI - 0.01; t += 0.02) {
        const r = L * R * Math.sin(t) ** 2;
        d += `${d ? 'L' : 'M'}${(cx + side * r * Math.sin(t)).toFixed(1)},${(cy - r * Math.cos(t)).toFixed(1)}`;
      }
      path.setAttribute('d', d);
    }
  };
  map.on('move', drawField);
  map.on('resize', drawField);

  // Eases the projection from wherever it is to the setting, the class keeps the space
  // color behind the sphere until it is flat again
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
      drawField();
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

    setData(world: World) {
      source(SOURCE).setData(world.countries);
      source(LAKES).setData(world.lakes);
      source(RIVERS).setData(world.rivers);
      source(PLACES).setData(world.places);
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

    // MapLibre stops any running camera animation when padding is set, so only set it on change
    setPadding(padding: Insets) {
      const next = safePadding(map, padding);
      const cur = map.getPadding();
      const sides = ['top', 'right', 'bottom', 'left'] as const;
      if (sides.some((s) => Math.abs((cur[s] ?? 0) - next[s]) > 0.5)) map.setPadding(next);
      drawField();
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
