// Small statistics helpers shared by the server (lag stats) and the web app.

export function quantile(sortedAsc: number[], q: number): number | null {
  const n = sortedAsc.length;
  if (n === 0) return null;
  if (n === 1) return sortedAsc[0];
  const pos = (n - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (pos - lo);
}

export function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export interface HistBin {
  /** Inclusive lower edge. */
  lo: number;
  /** Exclusive upper edge (Infinity for the overflow bin). */
  hi: number;
  count: number;
}

/** Histogram over fixed edges; values >= the last edge go into an overflow bin, values < the first edge into an underflow bin. */
export function histogram(values: number[], edges: number[]): HistBin[] {
  const bins: HistBin[] = [];
  bins.push({ lo: -Infinity, hi: edges[0], count: 0 });
  for (let i = 0; i < edges.length - 1; i++) bins.push({ lo: edges[i], hi: edges[i + 1], count: 0 });
  bins.push({ lo: edges[edges.length - 1], hi: Infinity, count: 0 });
  for (const v of values) {
    for (const b of bins) {
      if (v >= b.lo && v < b.hi) {
        b.count++;
        break;
      }
    }
  }
  return bins;
}

/**
 * Pooled lagged correlation between changes in x and changes in y, for series sampled
 * on the same 1-second grid. `series` holds several independent segments (one per
 * market); differences never cross segment boundaries. Lag L > 0 means y moves L
 * seconds after x. NaN entries are skipped.
 */
export function laggedCorrelation(
  series: { x: number[]; y: number[] }[],
  minLag: number,
  maxLag: number
): { lag: number; corr: number; n: number }[] {
  const out: { lag: number; corr: number; n: number }[] = [];
  const diffs = series.map(({ x, y }) => ({ dx: diff(x), dy: diff(y) }));
  for (let L = minLag; L <= maxLag; L++) {
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const { dx, dy } of diffs) {
      for (let i = 0; i < dx.length; i++) {
        const j = i + L;
        if (j < 0 || j >= dy.length) continue;
        const a = dx[i];
        const b = dy[j];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        sx += a;
        sy += b;
        sxx += a * a;
        syy += b * b;
        sxy += a * b;
        n++;
      }
    }
    if (n < 3) {
      out.push({ lag: L, corr: NaN, n });
      continue;
    }
    const cov = sxy / n - (sx / n) * (sy / n);
    const vx = sxx / n - (sx / n) ** 2;
    const vy = syy / n - (sy / n) ** 2;
    const corr = vx > 0 && vy > 0 ? cov / Math.sqrt(vx * vy) : NaN;
    out.push({ lag: L, corr, n });
  }
  return out;
}

function diff(xs: number[]): number[] {
  const out = new Array(Math.max(0, xs.length - 1));
  for (let i = 1; i < xs.length; i++) out[i - 1] = xs[i] - xs[i - 1];
  return out;
}
