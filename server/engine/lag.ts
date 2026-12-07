// Lag detector: finds sharp moves in the fair probability and times how long the
// market quote takes to cover half of the same move.
//
// A "fair move" starts when the fair Up probability changes by at least `threshold`
// within `windowMs`. t0 is when the fair crossed the midpoint of that move. The
// market's target is its own mid before the move plus half the fair move (so a
// market that sits at a different level than the fair still counts). Lag is the
// time the market mid first reaches the target minus t0. A negative lag means the
// market got there first. Moves the market never follows within `timeoutMs` are
// recorded as "expired".
import type { AssetId } from '../../shared/assets';
import type { Horizon, LagEvent } from '../../shared/types';

export interface LagOptions {
  threshold: number;
  windowMs: number;
  timeoutMs: number;
  cooldownMs: number;
}

export interface LagSink {
  opened(e: Omit<LagEvent, 'id'>): number;
  closed(id: number, status: LagEvent['status'], lagMs: number | null): void;
}

interface Pt {
  t: number;
  v: number;
}

interface OpenEvent {
  id: number;
  t0: number;
  dir: 1 | -1;
  target: number;
}

export interface FairMeta {
  asset: AssetId;
  horizon: Horizon;
  secsLeft: number;
}

const KEEP_MS = 90_000;

export const DEFAULT_LAG_OPTIONS: LagOptions = {
  threshold: 0.08,
  windowMs: 10_000,
  timeoutMs: 45_000,
  cooldownMs: 10_000,
};

export class LagDetector {
  private fair = new Map<string, Pt[]>();
  private mid = new Map<string, Pt[]>();
  private open = new Map<string, OpenEvent>();
  private cooldown = new Map<string, number>();

  constructor(
    private readonly opts: LagOptions,
    private readonly sink: LagSink
  ) {}

  onFair(key: string, t: number, f: number, meta: FairMeta): void {
    const buf = push(this.fair, key, { t, v: f });
    const o = this.open.get(key);
    if (o && t - o.t0 > this.opts.timeoutMs) this.close(key, 'expired', null, t);
    if (this.open.has(key) || t < (this.cooldown.get(key) ?? 0)) return;

    const ref = buf.find((p) => p.t >= t - this.opts.windowMs);
    if (!ref || ref.t === t) return;
    const delta = f - ref.v;
    if (Math.abs(delta) < this.opts.threshold) return;
    const dir: 1 | -1 = delta > 0 ? 1 : -1;

    const half = ref.v + delta / 2;
    const crossing = buf.find((p) => p.t >= ref.t && (p.v - half) * dir >= 0);
    const t0 = crossing ? crossing.t : t;

    const mids = this.mid.get(key) ?? [];
    let m0: Pt | undefined;
    for (const p of mids) if (p.t <= ref.t) m0 = p;
    if (!m0) return; // need a market quote from before the move
    const target = m0.v + delta / 2;

    const id = this.sink.opened({
      eventId: key,
      asset: meta.asset,
      horizon: meta.horizon,
      t0,
      dir,
      size: Math.abs(delta),
      fairFrom: ref.v,
      fairTo: f,
      mktFrom: m0.v,
      status: 'open',
      lagMs: null,
      secsLeft: meta.secsLeft,
    });
    // The market may already have covered half the move (it led, or moved together).
    const early = mids.find((p) => p.t > ref.t && (p.v - target) * dir >= 0);
    if (early) {
      this.sink.closed(id, 'caught', early.t - t0);
      this.cooldown.set(key, t + this.opts.cooldownMs);
      return;
    }
    this.open.set(key, { id, t0, dir, target });
  }

  onMarket(key: string, t: number, mid: number): void {
    push(this.mid, key, { t, v: mid });
    const o = this.open.get(key);
    if (!o) return;
    if ((mid - o.target) * o.dir >= 0) this.close(key, 'caught', t - o.t0, t);
    else if (t - o.t0 > this.opts.timeoutMs) this.close(key, 'expired', null, t);
  }

  /** The market stopped trading (closed); expire anything still open. */
  closeMarket(key: string, t: number): void {
    if (this.open.has(key)) this.close(key, 'expired', null, t);
    this.fair.delete(key);
    this.mid.delete(key);
    this.cooldown.delete(key);
  }

  openCount(): number {
    return this.open.size;
  }

  private close(key: string, status: 'caught' | 'expired', lagMs: number | null, t: number) {
    const o = this.open.get(key);
    if (!o) return;
    this.open.delete(key);
    this.sink.closed(o.id, status, lagMs);
    this.cooldown.set(key, t + this.opts.cooldownMs);
  }
}

function push(map: Map<string, Pt[]>, key: string, p: Pt): Pt[] {
  let buf = map.get(key);
  if (!buf) {
    buf = [];
    map.set(key, buf);
  }
  buf.push(p);
  const cutoff = p.t - KEEP_MS;
  while (buf.length && buf[0].t < cutoff) buf.shift();
  return buf;
}
