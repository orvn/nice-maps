export interface Series {
  color: string;
  values: [number, number][];
}

export interface SparkColors {
  area: string;
  cursor: string;
}

export interface Spark {
  width: number;
  height: number;
  markup: string;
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

// Built as markup since <template> elements cannot live inside an <svg>
export function sparkline(
  series: Series[],
  year: number,
  log: boolean,
  colors: SparkColors,
  width = 340,
  height = 86,
): Spark | null {
  const all = series.flatMap((s) => s.values.map((v) => v[1]));
  if (!all.length) return null;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const x = (yr: number) => 3 + ((yr - 2000) / 24) * (width - 6);
  const y = log
    ? (v: number) =>
        height - 4 - ((Math.log(v) - Math.log(lo * 0.85)) / (Math.log(hi * 1.15) - Math.log(lo * 0.85))) * (height - 10)
    : (v: number) => height - 2 - (v / (hi * 1.1)) * (height - 8);
  const pts = (s: Series): Pt[] => s.values.map(([yr, v]) => [x(yr), y(v)]);
  const first = pts(series[0]);
  const cursor = f(x(year));
  const parts = [
    series.length === 1 && first.length
      ? `<path d="${monotoneX(first)}L${f(first[first.length - 1][0])},${height - 2}L${f(first[0][0])},${height - 2}Z" fill="${colors.area}"/>`
      : '',
    `<line x1="${cursor}" x2="${cursor}" y1="2" y2="${height - 2}" stroke="${colors.cursor}" stroke-width="1" stroke-dasharray="2 3" opacity="0.45"/>`,
    ...series.map((s) => `<path d="${monotoneX(pts(s))}" fill="none" stroke="${s.color}" stroke-width="1.8"/>`),
    ...series.flatMap((s) => {
      const cur = s.values.find((v) => v[0] === year);
      return cur ? [`<circle cx="${cursor}" cy="${f(y(cur[1]))}" r="4" fill="${s.color}" stroke="white" stroke-width="2"/>`] : [];
    }),
  ];
  return { width, height, markup: parts.join('') };
}
