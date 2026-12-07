// Coinbase Exchange public WebSocket ("ticker" channel). No key needed.
// Price = midpoint of best bid/ask carried on each ticker message (falls back to last trade).
import { ASSETS, type AssetId } from '../../shared/assets';
import type { FeedStatus } from '../../shared/types';
import { log } from '../log';
import { TickCounter, type PriceSource, type PriceTick } from './types';

const WS_URL = 'wss://ws-feed.exchange.coinbase.com';
const REST = 'https://api.exchange.coinbase.com';

export class CoinbaseSource implements PriceSource {
  readonly id = 'coinbase';
  readonly label = 'Coinbase Exchange WebSocket';
  private ws: WebSocket | null = null;
  private assets: AssetId[] = [];
  private onTick: ((t: PriceTick) => void) | null = null;
  private connected = false;
  private lastTickMs: number | null = null;
  private lastMsgMs = 0;
  private error: string | null = null;
  private counter = new TickCounter();
  private stopped = false;
  private retryMs = 1000;
  private watchdog: NodeJS.Timeout | null = null;
  private productToAsset = new Map<string, AssetId>();

  start(assets: AssetId[], onTick: (t: PriceTick) => void): void {
    this.assets = assets;
    this.onTick = onTick;
    this.stopped = false;
    for (const a of assets) this.productToAsset.set(ASSETS[a].coinbase, a);
    this.connect();
    this.watchdog = setInterval(() => {
      // Heartbeats arrive every second; silence means a dead socket.
      if (this.connected && Date.now() - this.lastMsgMs > 15_000) {
        log.warn('coinbase: no messages for 15 s, reconnecting');
        this.ws?.close();
      }
    }, 5000);
  }

  private connect() {
    if (this.stopped) return;
    const ws = new WebSocket(WS_URL);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.error = null;
      this.retryMs = 1000;
      this.lastMsgMs = Date.now();
      const products = this.assets.map((a) => ASSETS[a].coinbase);
      ws.send(
        JSON.stringify({
          type: 'subscribe',
          product_ids: products,
          channels: ['ticker', { name: 'heartbeat', product_ids: [products[0]] }],
        })
      );
      log.info(`coinbase: connected, ${products.length} products`);
    };
    ws.onmessage = (ev) => {
      const now = Date.now();
      this.lastMsgMs = now;
      let msg: any;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      } catch {
        return;
      }
      if (msg.type === 'error') {
        this.error = String(msg.message ?? 'error');
        return;
      }
      if (msg.type !== 'ticker') return;
      const asset = this.productToAsset.get(msg.product_id);
      if (!asset) return;
      const bid = Number(msg.best_bid);
      const ask = Number(msg.best_ask);
      const last = Number(msg.price);
      const price = bid > 0 && ask > 0 && ask >= bid ? (bid + ask) / 2 : last;
      if (!(price > 0)) return;
      this.lastTickMs = now;
      this.counter.hit(now);
      this.onTick?.({ asset, price, tsMs: now });
    };
    ws.onerror = () => {
      this.error = 'WebSocket error';
    };
    ws.onclose = () => {
      this.connected = false;
      if (this.stopped) return;
      const wait = this.retryMs;
      this.retryMs = Math.min(30_000, this.retryMs * 2);
      log.warn(`coinbase: disconnected, retrying in ${wait} ms`);
      setTimeout(() => this.connect(), wait);
    };
  }

  stop(): void {
    this.stopped = true;
    if (this.watchdog) clearInterval(this.watchdog);
    this.ws?.close();
  }

  status(): FeedStatus {
    const now = Date.now();
    return {
      id: this.id,
      label: this.label,
      connected: this.connected,
      lastTickMs: this.lastTickMs,
      ticksLastMin: this.counter.lastMinute(now),
      error: this.error,
    };
  }

  /** Realized volatility from the last two hours of 1-minute candles. */
  async historicalSigma(asset: AssetId): Promise<number | null> {
    const product = ASSETS[asset].coinbase;
    try {
      const res = await fetch(`${REST}/products/${product}/candles?granularity=60`, {
        headers: { 'User-Agent': 'fairtick/0.1' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const rows = (await res.json()) as number[][];
      const cutoff = Date.now() / 1000 - 2 * 3600;
      const candles = rows.filter((r) => r[0] >= cutoff).sort((a, b) => a[0] - b[0]);
      let sum = 0;
      let n = 0;
      for (let i = 1; i < candles.length; i++) {
        if (candles[i][0] - candles[i - 1][0] !== 60) continue;
        const r = Math.log(candles[i][4] / candles[i - 1][4]);
        if (!Number.isFinite(r)) continue;
        sum += r * r;
        n++;
      }
      if (n < 30) return null;
      return Math.sqrt(sum / n / 60);
    } catch {
      return null;
    }
  }

  /** Rebuild per-second prices from recent public trades (pages of 1000, newest first). */
  async backfill(asset: AssetId, fromSec: number, toSec: number): Promise<Map<number, number> | null> {
    const product = ASSETS[asset].coinbase;
    const trades: { t: number; p: number }[] = [];
    let after: string | null = null;
    for (let page = 0; page < 60; page++) {
      const url = `${REST}/products/${product}/trades?limit=1000${after ? `&after=${after}` : ''}`;
      let res: Response;
      try {
        res = await fetch(url, { headers: { 'User-Agent': 'fairtick/0.1' } });
      } catch {
        return null;
      }
      if (res.status === 429) {
        await sleep(1000);
        page--;
        continue;
      }
      if (!res.ok) return null;
      const rows = (await res.json()) as { time: string; price: string }[];
      if (!Array.isArray(rows) || rows.length === 0) break;
      for (const r of rows) trades.push({ t: Date.parse(r.time) / 1000, p: Number(r.price) });
      after = res.headers.get('cb-after');
      const oldest = trades[trades.length - 1].t;
      if (oldest <= fromSec - 5 || !after) break;
      await sleep(150);
    }
    if (trades.length === 0) return null;
    trades.sort((a, b) => a.t - b.t);
    if (trades[0].t > fromSec) return null; // did not reach far enough back
    const out = new Map<number, number>();
    let i = 0;
    let lastPrice = NaN;
    for (let s = fromSec + 1; s <= toSec; s++) {
      // Price at instant s = last trade at or before s.
      while (i < trades.length && trades[i].t <= s) {
        lastPrice = trades[i].p;
        i++;
      }
      if (Number.isFinite(lastPrice)) out.set(s, lastPrice);
    }
    return out;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
