// Turn Jupiter Prediction /events responses into Up/Down market pairs.
import { isAssetId, type AssetId } from '../../shared/assets';
import type { Horizon, Quote, Side } from '../../shared/types';

export interface UpDownEvent {
  eventId: string;
  asset: AssetId;
  horizon: Horizon;
  title: string;
  slug: string;
  beginSec: number;
  closeSec: number;
  upMarketId: string;
  downMarketId: string;
  up: Quote;
  down: Quote;
  volumeUsd: number;
  rules: string;
  /** Status of the Up market as reported (open, closed, cancelled). */
  marketStatus: string;
  result: Side | null;
}

const MICRO = 1e6;

/** Prices are micro-USD; 0 means no price on that side. */
export function microToPrice(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n / MICRO;
}

export function quoteOf(pricing: any): Quote {
  return {
    bid: microToPrice(pricing?.sellYesPriceUsd),
    ask: microToPrice(pricing?.buyYesPriceUsd),
  };
}

function horizonOf(ev: any): Horizon | null {
  const tags: string[] = Array.isArray(ev?.tags) ? ev.tags : [];
  if (tags.includes('5m')) return '5m';
  if (tags.includes('15m')) return '15m';
  const m = /-updown-(5m|15m)-/.exec(String(ev?.metadata?.slug ?? ''));
  return m ? (m[1] as Horizon) : null;
}

function assetOf(ev: any): AssetId | null {
  const sub = String(ev?.subcategory ?? '').toLowerCase();
  if (isAssetId(sub)) return sub;
  const m = /^([a-z]+)-updown-/.exec(String(ev?.metadata?.slug ?? ''));
  return m && isAssetId(m[1]) ? m[1] : null;
}

export function resultOf(upMarket: any, downMarket?: any): Side | null {
  const r = String(upMarket?.result ?? '').toLowerCase();
  if (r === 'yes') return 'up';
  if (r === 'no') return 'down';
  const d = String(downMarket?.result ?? '').toLowerCase();
  if (d === 'yes') return 'down';
  if (d === 'no') return 'up';
  return null;
}

export function normalizeEvent(ev: any): UpDownEvent | null {
  const asset = assetOf(ev);
  const horizon = horizonOf(ev);
  if (!asset || !horizon) return null;
  const markets: any[] = Array.isArray(ev.markets) ? ev.markets : [];
  const up = markets.find((m) => String(m.title).toLowerCase() === 'up') ?? markets.find((m) => /-0$/.test(String(m.marketId)));
  const down = markets.find((m) => String(m.title).toLowerCase() === 'down') ?? markets.find((m) => /-1$/.test(String(m.marketId)));
  if (!up || !down) return null;
  const beginSec = Number(ev.beginAt);
  const closeSec = Number(up.closeTime) || Math.floor(Date.parse(ev?.metadata?.closeTime) / 1000);
  if (!Number.isFinite(beginSec) || !Number.isFinite(closeSec)) return null;
  return {
    eventId: String(ev.eventId),
    asset,
    horizon,
    title: String(ev?.metadata?.title ?? ''),
    slug: String(ev?.metadata?.slug ?? ''),
    beginSec,
    closeSec,
    upMarketId: String(up.marketId),
    downMarketId: String(down.marketId),
    up: quoteOf(up.pricing),
    down: quoteOf(down.pricing),
    volumeUsd: (Number(ev.volumeUsd) || 0) / MICRO,
    rules: String(up.rulesPrimary ?? ''),
    marketStatus: String(up.status ?? ''),
    result: resultOf(up, down),
  };
}

export function normalizeEvents(json: any): UpDownEvent[] {
  const data: any[] = Array.isArray(json?.data) ? json.data : [];
  const out: UpDownEvent[] = [];
  for (const ev of data) {
    const n = normalizeEvent(ev);
    if (n) out.push(n);
  }
  return out;
}
