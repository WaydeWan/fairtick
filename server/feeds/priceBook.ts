// Per-asset price history on a 1-second grid, TWAPs over it, and a running
// volatility estimate. series[s] is the latest price at instant s (unix seconds).
import { ASSETS, annToPerSqrtSec, type AssetId } from '../../shared/assets';
import type { PriceTick } from './types';

const KEEP_SEC = 50 * 60; // enough for a 15-minute window plus its opening average
const RET_HORIZON = 15; // seconds per return in the volatility estimate
const HALF_LIFE_SEC = 600; // EWMA half-life
const STALE_MS = 5 * 60_000; // stop sampling an asset whose feed went silent

export interface TwapResult {
  avg: number | null;
  /** Share of seconds in the range that had a price (0..1). */
  coverage: number;
  seconds: number;
}

export class PriceBook {
  private latest = new Map<AssetId, { price: number; tsMs: number }>();
  private series = new Map<AssetId, Map<number, number>>();
  private variance = new Map<AssetId, number>(); // per second, of log price (fast EWMA)
  private histVariance = new Map<AssetId, number>(); // per second, longer-run anchor
  private updates = new Map<AssetId, number>();
  private readonly lambda = Math.pow(0.5, 1 / HALF_LIFE_SEC);

  onTick(t: PriceTick): void {
    this.latest.set(t.asset, { price: t.price, tsMs: t.tsMs });
  }

  latestPrice(asset: AssetId): { price: number; tsMs: number } | null {
    return this.latest.get(asset) ?? null;
  }

  /** Record the latest price of every asset at instant `sec`. Call once per second. */
  sample(sec: number): void {
    for (const [asset, l] of this.latest) {
      if (sec * 1000 - l.tsMs > STALE_MS) continue;
      this.put(asset, sec, l.price, true);
    }
  }

  /** Insert backfilled seconds that are missing (does not touch the volatility estimate). */
  merge(asset: AssetId, prices: Map<number, number>): number {
    let added = 0;
    for (const [s, p] of prices) {
      const m = this.seriesFor(asset);
      if (!m.has(s)) {
        m.set(s, p);
        added++;
      }
    }
    return added;
  }

  private seriesFor(asset: AssetId): Map<number, number> {
    let m = this.series.get(asset);
    if (!m) {
      m = new Map();
      this.series.set(asset, m);
    }
    return m;
  }

  private put(asset: AssetId, sec: number, price: number, updateVol: boolean): void {
    const m = this.seriesFor(asset);
    m.set(sec, price);
    if (updateVol) {
      const prev = m.get(sec - RET_HORIZON);
      if (prev && prev > 0) {
        const r = Math.log(price / prev);
        const v0 = this.variance.get(asset) ?? annToPerSqrtSec(ASSETS[asset].priorAnnVol) ** 2;
        this.variance.set(asset, this.lambda * v0 + (1 - this.lambda) * ((r * r) / RET_HORIZON));
        this.updates.set(asset, (this.updates.get(asset) ?? 0) + 1);
      }
    }
    if (m.size > KEEP_SEC + 120) {
      const cutoff = sec - KEEP_SEC;
      for (const k of m.keys()) if (k < cutoff) m.delete(k);
    }
  }

  /**
   * Set the longer-run volatility (e.g. 2 hours of 1-minute returns). The model blends
   * it 50/50 with the fast live estimate, and the live estimate starts from it.
   */
  setHistoricalSigma(asset: AssetId, sigma: number): void {
    if (!(sigma > 0)) return;
    this.histVariance.set(asset, sigma * sigma);
    if ((this.updates.get(asset) ?? 0) < 60) this.variance.set(asset, sigma * sigma);
  }

  /** Price at instant `sec`, if recorded. */
  at(asset: AssetId, sec: number): number | null {
    return this.series.get(asset)?.get(sec) ?? null;
  }

  /** Average of series[s] for s in (fromSec, toSec]. */
  twap(asset: AssetId, fromSec: number, toSec: number): TwapResult {
    const m = this.series.get(asset);
    const n = Math.max(0, toSec - fromSec);
    if (!m || n === 0) return { avg: null, coverage: 0, seconds: n };
    let sum = 0;
    let cnt = 0;
    for (let s = fromSec + 1; s <= toSec; s++) {
      const p = m.get(s);
      if (p != null) {
        sum += p;
        cnt++;
      }
    }
    return { avg: cnt ? sum / cnt : null, coverage: cnt / n, seconds: n };
  }

  /**
   * Volatility of log price per sqrt(second): an equal blend of the fast live EWMA
   * (10-minute half-life of 15-second returns) and the longer-run anchor (2 hours of
   * 1-minute returns). Falls back to the asset's prior. Floored at half the prior so a
   * quiet book (few trades, carried-forward prices) does not make the model overconfident.
   */
  sigma(asset: AssetId): number {
    const prior = annToPerSqrtSec(ASSETS[asset].priorAnnVol);
    const fast = this.variance.get(asset);
    const slow = this.histVariance.get(asset);
    let v: number;
    if (fast != null && slow != null) v = 0.5 * fast + 0.5 * slow;
    else v = fast ?? slow ?? prior * prior;
    return Math.max(prior * 0.5, Math.sqrt(v));
  }

  volUpdates(asset: AssetId): number {
    return this.updates.get(asset) ?? 0;
  }
}
