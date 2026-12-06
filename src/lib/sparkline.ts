export interface Series {
  color: string;
  values: [number, number][];
}

export interface Spark {
  width: number;
  height: number;
  area: string | null;
  lines: { d: string; color: string }[];
  markers: { x: number; y: number; color: string }[];
  cursor: number;
}

type Pt = [number, number];

const f = (n: number) => +n.toFixed(1);

// Same tangent rules as d3's curveMonotoneX
function slope3(p0: Pt, p1: Pt, p2: Pt) {
  const h0 = p1[0] - p0[0];
  const h1 = p2[0] - p1[0];
  const s0 = (p1[1] - p0[1]) / (h0 || (h1 < 0 ? -0 : 0));
  const s1 = (p2[1] - p1[1]) / (h1 || (h0 < 0 ? -0 : 0));
  const p = (s0 * h1 + s1 * h0) / (h0 + h1);
  return (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
}

function slope2(p0: Pt, p1: Pt, t: number) {
  const h = p1[0] - p0[0];
  return h ? ((3 * (p1[1] - p0[1])) / h - t) / 2 : t;
}

export function monotoneX(pts: Pt[]) {
  const n = pts.length;
  if (n < 2) return '';
  const m = new Array<number>(n);
  for (let i = 1; i < n - 1; i++) m[i] = slope3(pts[i - 1], pts[i], pts[i + 1]);
  m[0] = n > 2 ? slope2(pts[0], pts[1], m[1]) : (pts[1][1] - pts[0][1]) / (pts[1][0] - pts[0][0] || 1);
  m[n - 1] = n > 2 ? slope2(pts[n - 2], pts[n - 1], m[n - 2]) : m[0];
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const dx = (x1 - x0) / 3;
    d += `C${f(x0 + dx)},${f(y0 + dx * m[i])},${f(x1 - dx)},${f(y1 - dx * m[i + 1])},${f(x1)},${f(y1)}`;
  }
  return d;
}

export function sparkline(series: Series[], year: number, log = false, width = 340, height = 86): Spark | null {
  const all = series.flatMap((s) => s.values.map((v) => v[1]));
  if (!all.length) return null;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const x = (yr: number) => 3 + ((yr - 2000) / 24) * (width - 6);
  const y = log
    ? (v: number) => height - 4 - ((Math.log(v) - Math.log(lo * 0.85)) / (Math.log(hi * 1.15) - Math.log(lo * 0.85))) * (height - 10)
    : (v: number) => height - 2 - (v / (hi * 1.1)) * (height - 8);
  const pts = (s: Series): Pt[] => s.values.map(([yr, v]) => [x(yr), y(v)]);
  const first = pts(series[0]);
  const area =
    series.length === 1 && first.length
      ? `${monotoneX(first)}L${f(first[first.length - 1][0])},${height - 2}L${f(first[0][0])},${height - 2}Z`
      : null;
  return {
    width,
    height,
    area,
    lines: series.map((s) => ({ d: monotoneX(pts(s)), color: s.color })),
    markers: series.flatMap((s) => {
      const cur = s.values.find((v) => v[0] === year);
      return cur ? [{ x: f(x(year)), y: f(y(cur[1])), color: s.color }] : [];
    }),
    cursor: f(x(year)),
  };
}
