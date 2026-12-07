// Aggregate lag statistics over recorded samples and lag events.
import type { AssetId } from '../../shared/assets';
import { histogram, laggedCorrelation, quantile } from '../../shared/stats';
import type { Horizon, LagSummary } from '../../shared/types';
import type { Store } from '../store/db';

const HIST_EDGES_SEC = [-6, -4, -2, 0, 2, 4, 6, 8, 10, 15, 20, 30];
const MISPRICED = 0.05;

export interface LagQuery {
  fromMs: number;
  toMs: number;
  asset?: AssetId;
  horizon?: Horizon;
  pollIntervalMs: number;
}

export function computeLagSummary(store: Store, q: LagQuery): LagSummary {
  const markets = store.marketsBetween(Math.floor(q.fromMs / 1000) - 1200, Math.ceil(q.toMs / 1000));
  const meta = new Map(markets.map((m) => [m.event_id, { asset: m.asset as AssetId, horizon: m.horizon as Horizon }]));
  const keep = (eventId: string) => {
    const m = meta.get(eventId);
    if (!m) return !q.asset && !q.horizon;
    return (!q.asset || m.asset === q.asset) && (!q.horizon || m.horizon === q.horizon);
  };

  const events = store.lagEvents(q.fromMs, q.toMs).filter((e) => keep(e.eventId));
  const caught = events.filter((e) => e.status === 'caught' && e.lagMs != null);
  const lags = caught.map((e) => e.lagMs!).sort((a, b) => a - b);

  // Per-second samples: mispricing share and lagged correlation of changes.
  const rows = store.samplesBetween(q.fromMs, q.toMs);
  const byEvent = new Map<string, { x: number[]; y: number[] }>();
  let both = 0;
  let mispriced = 0;
  const perGroup = new Map<string, { both: number; mispriced: number }>();
  for (const r of rows) {
    if (!keep(r.event_id)) continue;
    const mid = r.up_bid != null && r.up_ask != null ? (r.up_bid + r.up_ask) / 2 : NaN;
    const fair = r.fair ?? NaN;
    let s = byEvent.get(r.event_id);
    if (!s) {
      s = { x: [], y: [] };
      byEvent.set(r.event_id, s);
    }
    s.x.push(fair);
    s.y.push(mid);
    if (Number.isFinite(mid) && Number.isFinite(fair)) {
      both++;
      const off = Math.abs(fair - mid) >= MISPRICED;
      if (off) mispriced++;
      const m = meta.get(r.event_id);
      if (m) {
        const k = `${m.asset}|${m.horizon}`;
        const g = perGroup.get(k) ?? { both: 0, mispriced: 0 };
        g.both++;
        if (off) g.mispriced++;
        perGroup.set(k, g);
      }
    }
  }
  const xcorr = laggedCorrelation([...byEvent.values()], -5, 20).map((p) => ({
    lag: p.lag,
    corr: Number.isFinite(p.corr) ? Math.round(p.corr * 1e4) / 1e4 : NaN,
    n: p.n,
  }));
  let peak: { lag: number; corr: number } | null = null;
  for (const p of xcorr) if (Number.isFinite(p.corr) && (!peak || p.corr > peak.corr)) peak = p;

  // Per asset/horizon table.
  const groups = new Map<string, { asset: AssetId; horizon: Horizon; lags: number[]; events: number }>();
  for (const e of events) {
    const k = `${e.asset}|${e.horizon}`;
    const g = groups.get(k) ?? { asset: e.asset, horizon: e.horizon, lags: [], events: 0 };
    g.events++;
    if (e.status === 'caught' && e.lagMs != null) g.lags.push(e.lagMs);
    groups.set(k, g);
  }
  for (const [k, g] of perGroup) {
    if (!groups.has(k)) {
      const [asset, horizon] = k.split('|') as [AssetId, Horizon];
      groups.set(k, { asset, horizon, lags: [], events: 0 });
    }
    void g;
  }
  const byAsset = [...groups.entries()]
    .map(([k, g]) => {
      const pg = perGroup.get(k);
      return {
        asset: g.asset,
        horizon: g.horizon,
        events: g.events,
        medianLagMs: quantile(g.lags.sort((a, b) => a - b), 0.5),
        mispricedShare: pg && pg.both ? pg.mispriced / pg.both : null,
      };
    })
    .sort((a, b) => a.asset.localeCompare(b.asset) || a.horizon.localeCompare(b.horizon));

  return {
    from: q.fromMs,
    to: q.toMs,
    samples: both,
    marketsSeen: byEvent.size,
    events: events.length,
    caught: caught.length,
    expired: events.filter((e) => e.status === 'expired').length,
    medianLagMs: quantile(lags, 0.5),
    p75LagMs: quantile(lags, 0.75),
    p90LagMs: quantile(lags, 0.9),
    mispricedShare: both ? mispriced / both : null,
    histogram: histogram(lags.map((l) => l / 1000), HIST_EDGES_SEC).map((b) => ({ lo: b.lo, hi: b.hi, count: b.count })),
    xcorr,
    peakLagSec: peak ? peak.lag : null,
    byAsset,
    recent: events.slice(0, 40),
    pollIntervalMs: q.pollIntervalMs,
  };
}
