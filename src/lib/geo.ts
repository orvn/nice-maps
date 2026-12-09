import type { FeatureCollection, Geometry, Position } from 'geojson';

export type LngLat = [number, number];
export type Bounds = [LngLat, LngLat];

const RAD = Math.PI / 180;

function outerRings(geometry: Geometry | null): Position[][] {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates[0]];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.map((p) => p[0]);
  return [];
}

// A ring straddling the antimeridian is moved into a continuous 0 to 360 frame
function unwrap(ring: Position[]): Position[] {
  let min = Infinity;
  let max = -Infinity;
  for (const [x] of ring) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return max - min > 180 ? ring.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : ring;
}

// Shoelace with longitude scaled by cos(lat), enough to rank rings by size
function ringArea(ring: Position[]) {
  let lat = 0;
  for (const p of ring) lat += p[1];
  const k = Math.cos((lat / ring.length) * RAD);
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * k * ring[i][1] - ring[i][0] * k * ring[j][1];
  }
  return Math.abs(a) / 2;
}

export function largestRing(geometry: Geometry | null): Position[] | null {
  let best: Position[] | null = null;
  let bestArea = -1;
  for (const r of outerRings(geometry)) {
    const u = unwrap(r);
    const a = ringArea(u);
    if (a > bestArea) {
      bestArea = a;
      best = u;
    }
  }
  return best;
}

export function ringBounds(ring: Position[]): Bounds {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [x, y] of ring) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return [
    [w, s],
    [e, n],
  ];
}

export function ringCentroid(ring: Position[]): LngLat {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f;
    cx += (ring[j][0] + ring[i][0]) * f;
    cy += (ring[j][1] + ring[i][1]) * f;
  }
  if (!a) return [ring[0][0], ring[0][1]];
  const lon = cx / (3 * a);
  return [lon > 180 ? lon - 360 : lon, cy / (3 * a)];
}

// Union in whichever longitude frame keeps the result narrowest
export function unionBounds(list: Bounds[]): Bounds {
  const union = (boxes: Bounds[]): Bounds => {
    const out: Bounds = [
      [Infinity, Infinity],
      [-Infinity, -Infinity],
    ];
    for (const [[w, s], [e, n]] of boxes) {
      out[0][0] = Math.min(out[0][0], w);
      out[0][1] = Math.min(out[0][1], s);
      out[1][0] = Math.max(out[1][0], e);
      out[1][1] = Math.max(out[1][1], n);
    }
    return out;
  };
  const plain = union(list);
  const shifted = union(list.map(([[w, s], [e, n]]) => (e < 0 ? [[w + 360, s], [e + 360, n]] : [[w, s], [e, n]])));
  return shifted[1][0] - shifted[0][0] < plain[1][0] - plain[0][0] ? shifted : plain;
}

// Points along the great circle from a to b, longitudes kept continuous
export function greatCircle(a: LngLat, b: LngLat, n = 64): LngLat[] {
  const λ1 = a[0] * RAD;
  const φ1 = a[1] * RAD;
  const λ2 = b[0] * RAD;
  const φ2 = b[1] * RAD;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
  const pts: LngLat[] = [];
  let prev = a[0];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let lon = a[0];
    let lat = a[1];
    if (d > 1e-9) {
      const A = Math.sin((1 - t) * d) / Math.sin(d);
      const B = Math.sin(t * d) / Math.sin(d);
      const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
      const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
      const z = A * Math.sin(φ1) + B * Math.sin(φ2);
      lon = Math.atan2(y, x) / RAD;
      lat = Math.atan2(z, Math.hypot(x, y)) / RAD;
    }
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    prev = lon;
    pts.push([lon, lat]);
  }
  return pts;
}

export function graticule(step: number): FeatureCollection {
  const lines: Position[][] = [];
  for (let lon = -180; lon < 180; lon += step) {
    const line: Position[] = [];
    for (let lat = -80; lat <= 80; lat += 2.5) line.push([lon, lat]);
    lines.push(line);
  }
  for (let lat = -80; lat <= 80; lat += step) {
    const line: Position[] = [];
    for (let lon = -180; lon <= 180; lon += 2.5) line.push([lon, lat]);
    lines.push(line);
  }
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } }],
  };
}

// Rings and lines that jump across the antimeridian are made continuous, longitudes may
// then run past ±180, which MapLibre's world wrapping handles, where a raw jump draws
// across the map
export function unwrapAntimeridian(fc: FeatureCollection) {
  const lines: Position[][] = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (g?.type === 'Polygon' || g?.type === 'MultiLineString') lines.push(...g.coordinates);
    else if (g?.type === 'MultiPolygon') for (const p of g.coordinates) lines.push(...p);
    else if (g?.type === 'LineString') lines.push(g.coordinates);
  }
  for (const ring of lines) {
    let offset = 0;
    let prev = ring[0][0];
    for (let i = 1; i < ring.length; i++) {
      const lon = ring[i][0];
      const d = lon - prev;
      if (d > 180) offset -= 360;
      else if (d < -180) offset += 360;
      prev = lon;
      ring[i][0] = lon + offset;
    }
  }
  return fc;
}
