import type { AssetId } from '../../shared/assets';
import type { FeedStatus } from '../../shared/types';

export interface PriceTick {
  asset: AssetId;
  price: number;
  /** Receive time on our clock (ms). */
  tsMs: number;
}

/**
 * A live price source for the fair-odds model. Implementations: Coinbase Exchange
 * WebSocket (default, keyless) and Pyth Hermes (needs an access token). A CoinGecko
 * source can be added by implementing this interface and registering it in registry.ts.
 */
export interface PriceSource {
  readonly id: string;
  readonly label: string;
  start(assets: AssetId[], onTick: (t: PriceTick) => void): void;
  stop(): void;
  status(): FeedStatus;
  /**
   * Optional history for when the server starts in the middle of a market window:
   * one price per whole second s in (fromSec, toSec], meaning "last price at or
   * before instant s". Returns null when unavailable.
   */
  backfill?(asset: AssetId, fromSec: number, toSec: number): Promise<Map<number, number> | null>;
  /**
   * Optional starting volatility (log price, per sqrt second) from recent history,
   * so the model does not run on a hard-coded prior after a restart.
   */
  historicalSigma?(asset: AssetId): Promise<number | null>;
}

/** Keeps a rolling count of ticks over the last minute for status reporting. */
export class TickCounter {
  private times: number[] = [];
  hit(now: number) {
    this.times.push(now);
    if (this.times.length > 5000) this.times.splice(0, this.times.length - 5000);
  }
  lastMinute(now: number): number {
    const cutoff = now - 60_000;
    while (this.times.length && this.times[0] < cutoff) this.times.shift();
    return this.times.length;
  }
}
