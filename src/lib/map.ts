import * as L from 'leaflet';
import type { Feature, FeatureCollection } from 'geojson';

export type ColorTheme = 'rainbow' | 'monochrome' | 'random' | 'blue';

export interface MapSettings {
  colorTheme: ColorTheme;
  showBorders: boolean;
  borderWidth: number;
}

export function createMap(el: HTMLElement) {
  return L.map(el, { center: [20, 0], zoom: 2, minZoom: 2 });
}

export async function loadCountries() {
  const res = await fetch('/countries.json');
  return (await res.json()) as FeatureCollection;
}

export function addCountries(map: L.Map, countries: FeatureCollection, settings: MapSettings) {
  return L.geoJSON(countries, { style: countryStyle(settings) }).addTo(map);
}

// Deterministic hue from the country name so the rainbow theme is stable across reloads
function nameHue(name: string) {
  let hash = 0;
  for (const char of name) hash += char.charCodeAt(0);
  return hash % 360;
}

function fillColor(feature: Feature | undefined, theme: ColorTheme) {
  switch (theme) {
    case 'random':
      return '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
    case 'monochrome':
      return '#cccccc';
    case 'blue':
      return '#4a90e2';
    default:
      return `hsl(${nameHue(feature?.properties?.name ?? '')}, 70%, 50%)`;
  }
}

// Reads settings lazily so the same style function can be reused on every setStyle() call
export function countryStyle(settings: MapSettings) {
  return (feature?: Feature): L.PathOptions => ({
    fillColor: fillColor(feature, settings.colorTheme),
    fillOpacity: 0.7,
    color: 'white',
    weight: settings.showBorders ? settings.borderWidth : 0,
    opacity: 1,
    dashArray: '3',
  });
}
