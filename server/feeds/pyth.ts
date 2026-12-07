// Pyth Hermes price stream (Server-Sent Events). Hermes now requires an access token,
// sent as a Bearer header; set PYTH_API_KEY in .env and PRICE_SOURCE=pyth to use it.
import { ASSETS, type AssetId } from '../../shared/assets';
import type { FeedStatus } from '../../shared/types';
import { log } from '../log';
import { TickCounter, type PriceSource, type PriceTick } from './types';

const HERMES = 'https://hermes.pyth.network';

export class PythSource implements PriceSource {
  readonly id = 'pyth';
  readonly label = 'Pyth Hermes stream';
  private ctl: AbortController | null = null;
  private connected = false;
  private lastTickMs: number | null = null;
  private error: string | null = null;
  private counter = new TickCounter();
  private stopped = false;
  private idToAsset = new Map<string, AssetId>();

  constructor(private readonly apiKey: string) {}

  start(assets: AssetId[], onTick: (t: PriceTick) => void): void {
    this.stopped = false;
    for (const a of assets) this.idToAsset.set(ASSETS[a].pyth, a);
    if (!this.apiKey) {
      this.error = 'Pyth Hermes needs an access token (PYTH_API_KEY)';
      log.warn('pyth: no PYTH_API_KEY set; Hermes rejects requests without one');
    }
    void this.loop(assets, onTick);
  }

  private headers(): Record<string, string> {
    return this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {};
  }

  private async loop(assets: AssetId[], onTick: (t: PriceTick) => void) {
    let retry = 1000;
    while (!this.stopped) {
      this.ctl = new AbortController();
      try {
        const qs = assets.map((a) => `ids[]=${ASSETS[a].pyth}`).join('&');
        const res = await fetch(`${HERMES}/v2/updates/price/stream?${qs}&parsed=true`, {
          headers: this.headers(),
          signal: this.ctl.signal,
        });
        if (res.status === 401 || res.status === 403) {
          this.error = `Hermes rejected the request (${res.status}); check PYTH_API_KEY`;
          await sleep(60_000);
          continue;
        }
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        this.connected = true;
        this.error = null;
        retry = 1000;
        log.info('pyth: stream connected');
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const data = chunk
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trim())
              .join('');
            if (!data) continue;
            this.handle(data, onTick);
          }
        }
      } catch (e) {
        if (this.stopped) break;
        this.error = e instanceof Error ? e.message : String(e);
      }
      this.connected = false;
      if (this.stopped) break;
      await sleep(retry);
      retry = Math.min(30_000, retry * 2);
    }
  }

  private handle(data: string, onTick: (t: PriceTick) => void) {
    let j: any;
    try {
      j = JSON.parse(data);
    } catch {
      return;
    }
    const now = Date.now();
    for (const p of j.parsed ?? []) {
      const asset = this.idToAsset.get(String(p.id).replace(/^0x/, ''));
      if (!asset) continue;
      const price = Number(p.price?.price) * 10 ** Number(p.price?.expo);
      if (!(price > 0)) continue;
      this.lastTickMs = now;
      this.counter.hit(now);
      onTick({ asset, price, tsMs: now });
    }
  }

  stop(): void {
    this.stopped = true;
    this.ctl?.abort();
  }

  status(): FeedStatus {
    return {
      id: this.id,
      label: this.label,
      connected: this.connected,
      lastTickMs: this.lastTickMs,
      ticksLastMin: this.counter.lastMinute(Date.now()),
      error: this.error,
    };
  }

  /** Sample historical prices every 5 s and carry them forward second by second. */
  async backfill(asset: AssetId, fromSec: number, toSec: number): Promise<Map<number, number> | null> {
    if (!this.apiKey) return null;
    const samples: { t: number; p: number }[] = [];
    for (let t = fromSec - 5; t <= toSec; t += 5) {
      try {
        const res = await fetch(`${HERMES}/v2/updates/price/${t}?ids[]=${ASSETS[asset].pyth}&parsed=true`, {
          headers: this.headers(),
        });
        if (!res.ok) return null;
        const j: any = await res.json();
        const p = j.parsed?.[0];
        if (p) samples.push({ t, p: Number(p.price.price) * 10 ** Number(p.price.expo) });
      } catch {
        return null;
      }
    }
    if (samples.length === 0) return null;
    const out = new Map<number, number>();
    let k = 0;
    let last = NaN;
    for (let s = fromSec + 1; s <= toSec; s++) {
      while (k < samples.length && samples[k].t <= s) {
        last = samples[k].p;
        k++;
      }
      if (Number.isFinite(last)) out.set(s, last);
    }
    return out;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
