// Colours in map-style.json are CSS variables from styles/variables.css or plain CSS colours
export function cssColor(name: string) {
  if (!name.startsWith('--')) return name;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function rgb(hex: string) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}

// Piecewise linear blend through hex stops, t from 0 to 1
export function blend(stops: string[], t: number) {
  const n = stops.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  const f = t * n - i;
  const a = rgb(stops[i]);
  const b = rgb(stops[i + 1]);
  return '#' + a.map((c, k) => Math.round(c + (b[k] - c) * f).toString(16).padStart(2, '0')).join('');
}
