// The live engine: polls Jupiter for live Up/Down markets, samples prices every second,
// computes fair odds and edges, records samples and lag events, and publishes snapshots.
import { EventEmitter } from 'node:events';
import { ASSETS, ASSET_IDS, perSqrtSecToAnn } from '../../shared/assets';
import { fairUp, impliedSigma, type FairBreakdown } from '../../shared/fairOdds';
import { netEdge } from '../../shared/fees';
import type { MarketView, Snapshot } from '../../shared/types';
import { assistantProvider } from '../assistant/assistant';
import type { Config } from '../config';
import type { PriceBook } from '../feeds/priceBook';
import type { PriceSource } from '../feeds/types';
import type { JupiterClient } from '../jupiter/client';
import { normalizeEvents, resultOf, type UpDownEvent } from '../jupiter/normalize';
import { log } from '../log';
import type { SampleRow, Store } from '../store/db';
import type { LagDetector } from './lag';

export interface MarketState extends UpDownEvent {
  status: 'live' | 'closed' | 'resolved';
  quoteTs: number | null;
  lastSeenLive: number;
  startRef: number | null;
  startRefSource: 'live' | 'backfill' | null;
  startRefCoverage: number;
  backfilled: boolean;
  fair: FairBreakdown | null;
  fairTs: number | null;
  spot: number | null;
  sigma: number | null;
  impliedVolAnn: number | null;
  edgeUp: number | null;
  edgeDown: number | null;
  resultChecks: number;
  lastResultCheck: number;
  resolvedAt: number | null;
}

interface PendingResult {
  eventId: string;
  upMarketId: string;
  downMarketId: string;
  closeSec: number;
  checks: number;
  lastCheck: number;
}

const MAX_RESULT_CHECKS = 40;

export class LiveEngine extends EventEmitter {
  readonly markets = new Map<string, MarketState>();
  private pending = new Map<string, PendingResult>();
  private lastPollMs: number | null = null;
  private lastPollLatencyMs: number | null = null;
  private jupError: string | null = null;
  private backfillChain: Promise<void> = Promise.resolve();
  private backfillKeys = new Set<string>();
  private stopped = false;

  constructor(
    private readonly cfg: Config,
    private readonly jup: JupiterClient,
    private readonly source: PriceSource,
    private readonly book: PriceBook,
    private readonly store: Store,
    private readonly lag: LagDetector
  ) {
    super();
  }

  start(): void {
    this.source.start(ASSET_IDS, (t) => this.book.onTick(t));
    void this.seedVolatility();
    // Refresh the historical anchor every 30 minutes; the live estimate keeps running on top.
    setInterval(() => void this.seedVolatility(), 30 * 60_000).unref();
    // Settle paper fills for markets that closed while the server was down.
    for (const m of this.store.unresolvedMarkets(Math.floor(Date.now() / 1000))) {
      this.pending.set(m.event_id, {
        eventId: m.event_id,
        upMarketId: m.up_market_id,
        downMarketId: m.down_market_id,
        closeSec: m.close_sec,
        checks: 0,
        lastCheck: 0,
      });
    }
    const tick = () => {
      if (this.stopped) return;
      const now = Date.now();
      try {
        this.everySecond(Math.floor(now / 1000), now);
      } catch (e) {
        log.error('engine tick failed', e);
      }
      setTimeout(tick, 1000 - (Date.now() % 1000) + 25);
    };
    setTimeout(tick, 1000 - (Date.now() % 1000) + 25);
    void this.pollLoop();
  }

  stop(): void {
    this.stopped = true;
    this.source.stop();
  }

  private async seedVolatility(): Promise<void> {
    if (!this.source.historicalSigma) return;
    for (const a of ASSET_IDS) {
      const s = await this.source.historicalSigma(a);
      if (s != null) {
        this.book.setHistoricalSigma(a, s);
        log.info(`vol seed ${a}: ${(perSqrtSecToAnn(s) * 100).toFixed(0)}% annualized (2h of 1-minute candles)`);
      }
      await sleep(200);
    }
  }

  // ---------------------------------------------------------------- polling

  private async pollLoop(): Promise<void> {
    while (!this.stopped) {
      try {
        const json = await this.jup.liveCryptoEvents();
        const t1 = Date.now();
        this.lastPollMs = t1;
        this.lastPollLatencyMs = this.jup.lastLatencyMs;
        this.jupError = null;
        this.applyEvents(normalizeEvents(json), t1);
      } catch (e) {
        this.jupError = e instanceof Error ? e.message : String(e);
        log.warn('jupiter poll failed:', this.jupError);
        await sleep(3000);
      }
      // Interleave one result check per poll when any are due (same priority, FIFO).
      void this.checkOneResult();
    }
  }

  private applyEvents(list: UpDownEvent[], now: number): void {
    const seen = new Set<string>();
    for (const ev of list) {
      seen.add(ev.eventId);
      let m = this.markets.get(ev.eventId);
      if (!m) {
        const saved = this.store.getMarket(ev.eventId);
        m = {
          ...ev,
          status: 'live',
          quoteTs: now,
          lastSeenLive: now,
          startRef: saved?.start_ref ?? null,
          startRefSource: (saved?.start_ref_source as MarketState['startRefSource']) ?? null,
          startRefCoverage: saved?.start_ref != null ? 1 : 0,
          backfilled: false,
          fair: null,
          fairTs: null,
          spot: null,
          sigma: null,
          impliedVolAnn: null,
          edgeUp: null,
          edgeDown: null,
          resultChecks: 0,
          lastResultCheck: 0,
          resolvedAt: null,
        };
        this.markets.set(ev.eventId, m);
        this.persist(m);
      } else {
        m.up = ev.up;
        m.down = ev.down;
        m.volumeUsd = ev.volumeUsd;
        m.marketStatus = ev.marketStatus;
        m.quoteTs = now;
        m.lastSeenLive = now;
        if (m.status !== 'live' && now / 1000 < m.closeSec) m.status = 'live';
      }
      const mid = upMid(m);
      if (mid != null && now / 1000 < m.closeSec) this.lag.onMarket(m.eventId, now, mid);
    }
    for (const m of this.markets.values()) {
      if (m.status === 'live' && !seen.has(m.eventId) && now / 1000 >= m.closeSec - 2) this.markClosed(m, now);
    }
    this.emit('poll', [...this.markets.values()].filter((m) => m.status === 'live'), now);
  }

  private markClosed(m: MarketState, now: number): void {
    m.status = 'closed';
    this.lag.closeMarket(m.eventId, now);
    this.pending.set(m.eventId, {
      eventId: m.eventId,
      upMarketId: m.upMarketId,
      downMarketId: m.downMarketId,
      closeSec: m.closeSec,
      checks: 0,
      lastCheck: 0,
    });
  }

  private async checkOneResult(): Promise<void> {
    const now = Date.now();
    let due: PendingResult | null = null;
    for (const p of this.pending.values()) {
      if (now / 1000 < p.closeSec + 20) continue;
      // Back off: every 20 s at first, then every 2 minutes.
      const gap = p.checks < 10 ? 20_000 : 120_000;
      if (now - p.lastCheck < gap) continue;
      if (!due || p.closeSec < due.closeSec) due = p;
    }
    if (!due) return;
    due.checks++;
    due.lastCheck = now;
    try {
      const up = await this.jup.market(due.upMarketId, 1);
      const result = resultOf(up);
      const status = String(up?.status ?? '');
      if (result) {
        this.pending.delete(due.eventId);
        const m = this.markets.get(due.eventId);
        if (m) {
          m.result = result;
          m.status = 'resolved';
          m.resolvedAt = Date.now();
        }
        const row = this.store.getMarket(due.eventId);
        if (row) this.store.saveMarket({ ...row, result, resolved_at: Date.now() });
        this.emit('resolved', due.eventId, result);
      } else if (due.checks >= MAX_RESULT_CHECKS || status === 'cancelled') {
        this.pending.delete(due.eventId);
      }
    } catch (e) {
      log.warn('result check failed', due.eventId, e instanceof Error ? e.message : e);
    }
  }

  // ---------------------------------------------------------------- every second

  private everySecond(sec: number, nowMs: number): void {
    this.book.sample(sec);
    const rows: SampleRow[] = [];
    for (const m of this.markets.values()) {
      if (m.status === 'resolved' && m.resolvedAt && nowMs - m.resolvedAt > 120_000) {
        this.markets.delete(m.eventId);
        continue;
      }
      if (m.status === 'closed' && nowMs / 1000 > m.closeSec + 1800) {
        this.markets.delete(m.eventId);
        continue;
      }
      this.updateStartRef(m, sec);
      this.updateFair(m, nowMs);
      const live = m.status === 'live' && nowMs / 1000 <= m.closeSec;
      if (live) {
        rows.push({
          t: sec * 1000,
          event_id: m.eventId,
          fair: m.fair ? round6(m.fair.pUp) : null,
          up_bid: m.up.bid,
          up_ask: m.up.ask,
          down_bid: m.down.bid,
          down_ask: m.down.ask,
          spot: m.spot,
          quote_t: m.quoteTs,
          sigma: m.sigma,
        });
        if (m.fair) {
          this.lag.onFair(m.eventId, sec * 1000, m.fair.pUp, {
            asset: m.asset,
            horizon: m.horizon,
            secsLeft: m.closeSec - sec,
          });
        }
      }
    }
    try {
      this.store.insertSamples(rows);
    } catch (e) {
      log.error('sample insert failed', e);
    }
    this.emit('snapshot', this.snapshot(nowMs));
  }

  private updateStartRef(m: MarketState, sec: number): void {
    if (m.startRef != null && m.startRefCoverage >= 0.95) return;
    if (sec < m.beginSec) return;
    const r = this.book.twap(m.asset, m.beginSec - 60, m.beginSec);
    if (r.avg != null && r.coverage >= 0.9) {
      m.startRef = r.avg;
      m.startRefCoverage = r.coverage;
      m.startRefSource = m.backfilled ? 'backfill' : 'live';
      this.persist(m);
      return;
    }
    m.startRefCoverage = r.coverage;
    const key = `${m.asset}:${m.beginSec}`;
    if (this.source.backfill && !this.backfillKeys.has(key)) {
      this.backfillKeys.add(key);
      const asset = m.asset;
      const begin = m.beginSec;
      this.backfillChain = this.backfillChain.then(async () => {
        try {
          const prices = await this.source.backfill!(asset, begin - 61, begin);
          if (prices && prices.size) {
            const added = this.book.merge(asset, prices);
            for (const x of this.markets.values()) if (x.asset === asset && x.beginSec === begin) x.backfilled = true;
            log.info(`backfill ${asset} @${begin}: +${added} s`);
          } else {
            log.warn(`backfill ${asset} @${begin}: no data`);
          }
        } catch (e) {
          log.warn(`backfill ${asset} failed`, e instanceof Error ? e.message : e);
        }
      });
    }
  }

  private updateFair(m: MarketState, nowMs: number): void {
    const latest = this.book.latestPrice(m.asset);
    m.spot = latest?.price ?? null;
    m.sigma = this.book.sigma(m.asset);
    if (!latest || m.startRef == null || nowMs - latest.tsMs > 180_000) {
      m.fair = null;
      m.edgeUp = m.edgeDown = null;
      m.impliedVolAnn = null;
      return;
    }
    const nowSec = nowMs / 1000;
    let observedTailAvg: number | null = null;
    if (nowSec > m.closeSec - 60) {
      const upto = Math.min(Math.floor(nowSec), m.closeSec);
      const r = this.book.twap(m.asset, m.closeSec - 60, upto);
      if (r.avg != null && r.coverage >= 0.5) observedTailAvg = r.avg;
    }
    const inputs = {
      spot: latest.price,
      startRef: m.startRef,
      nowSec,
      closeSec: m.closeSec,
      observedTailAvg,
      basisBps: ASSETS[m.asset].basisBps,
      tails: this.cfg.tails,
    };
    const fair = fairUp({ ...inputs, sigmaPerSqrtSec: m.sigma });
    m.fair = fair;
    m.fairTs = nowMs;
    m.edgeUp = netEdge(fair.pUp, m.up.ask);
    m.edgeDown = netEdge(1 - fair.pUp, m.down.ask);
    const mid = upMid(m);
    const iv = mid != null && fair.phase === 'pre-twap' ? impliedSigma(inputs, mid) : null;
    m.impliedVolAnn = iv != null ? perSqrtSecToAnn(iv) : null;
  }

  private persist(m: MarketState): void {
    try {
      this.store.saveMarket({
        event_id: m.eventId,
        asset: m.asset,
        horizon: m.horizon,
        title: m.title,
        slug: m.slug,
        begin_sec: m.beginSec,
        close_sec: m.closeSec,
        up_market_id: m.upMarketId,
        down_market_id: m.downMarketId,
        start_ref: m.startRef,
        start_ref_source: m.startRefSource,
        result: m.result,
        resolved_at: m.resolvedAt,
      });
    } catch (e) {
      log.error('market save failed', e);
    }
  }

  // ---------------------------------------------------------------- views

  view(m: MarketState): MarketView {
    return {
      eventId: m.eventId,
      asset: m.asset,
      horizon: m.horizon,
      title: m.title,
      slug: m.slug,
      beginSec: m.beginSec,
      closeSec: m.closeSec,
      upMarketId: m.upMarketId,
      downMarketId: m.downMarketId,
      up: m.up,
      down: m.down,
      volumeUsd: m.volumeUsd,
      quoteTs: m.quoteTs,
      status: m.status,
      result: m.result,
      rules: m.rules,
      spot: m.spot,
      startRef: m.startRef,
      startRefSource: m.startRefSource,
      startRefCoverage: m.startRefCoverage,
      sigmaAnn: m.sigma != null ? perSqrtSecToAnn(m.sigma) : null,
      fair: m.fair,
      impliedVolAnn: m.impliedVolAnn,
      edgeUp: m.edgeUp,
      edgeDown: m.edgeDown,
    };
  }

  snapshot(nowMs = Date.now()): Snapshot {
    const markets = [...this.markets.values()]
      .sort((a, b) => a.closeSec - b.closeSec || a.asset.localeCompare(b.asset))
      .map((m) => this.view(m));
    return {
      ts: nowMs,
      markets,
      feeds: [this.source.status()],
      jupiter: {
        keyed: this.jup.keyed,
        pollIntervalMs: this.jup.intervalMs,
        lastPollMs: this.lastPollMs,
        lastPollLatencyMs: this.lastPollLatencyMs,
        requestsLastMin: this.jup.requestsLastMinute(),
        error: this.jupError,
      },
      model: { tails: this.cfg.tails, priceSource: this.source.id },
      features: { orderBuilder: this.cfg.orderBuilder, assistant: assistantProvider(this.cfg) },
    };
  }
}

export function upMid(m: { up: { bid: number | null; ask: number | null } }): number | null {
  const { bid, ask } = m.up;
  if (bid == null || ask == null) return null;
  return (bid + ask) / 2;
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
