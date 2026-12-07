// Jupiter Prediction API client with a single priority queue that spaces requests to
// stay under the plan's rate limit (0.5 req/s keyless, 1 req/s free key).
import { log } from '../log';

export type Priority = 0 | 1 | 2; // 0 = user action, 1 = market polling, 2 = background

interface Job {
  prio: Priority;
  seq: number;
  run: () => Promise<unknown>;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

export class JupiterError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null
  ) {
    super(message);
  }
}

export class JupiterClient {
  private queue: Job[] = [];
  private seq = 0;
  private busy = false;
  private nextAt = 0;
  private pausedUntil = 0;
  private sent: number[] = [];
  /** Round-trip time of the last HTTP call (excludes time spent waiting in the queue). */
  lastLatencyMs: number | null = null;
  readonly intervalMs: number;

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    requestsPerSec: number
  ) {
    this.intervalMs = Math.ceil(1000 / requestsPerSec);
  }

  get keyed(): boolean {
    return Boolean(this.apiKey);
  }

  requestsLastMinute(): number {
    const cutoff = Date.now() - 60_000;
    while (this.sent.length && this.sent[0] < cutoff) this.sent.shift();
    return this.sent.length;
  }

  /** Number of queued jobs at or above a priority (lower number = more urgent). */
  pending(maxPrio: Priority = 2): number {
    return this.queue.filter((j) => j.prio <= maxPrio).length;
  }

  private enqueue<T>(prio: Priority, run: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ prio, seq: this.seq++, run, resolve: resolve as (v: unknown) => void, reject });
      this.queue.sort((a, b) => a.prio - b.prio || a.seq - b.seq);
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const wait = Math.max(this.nextAt, this.pausedUntil) - Date.now();
        if (wait > 0) await sleep(wait);
        const job = this.queue.shift()!;
        this.nextAt = Date.now() + this.intervalMs;
        this.sent.push(Date.now());
        try {
          job.resolve(await job.run());
        } catch (e) {
          job.reject(e);
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private async http<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.apiKey) headers['x-api-key'] = this.apiKey;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const started = Date.now();
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    this.lastLatencyMs = Date.now() - started;
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.status === 429) {
      this.pausedUntil = Date.now() + 15_000;
      log.warn('jupiter: rate limited (429); pausing 15 s');
    }
    if (!res.ok) {
      const msg = json?.message ?? json?.error ?? (text.slice(0, 200) || `HTTP ${res.status}`);
      throw new JupiterError(String(msg), res.status, json?.code ?? null);
    }
    return json as T;
  }

  get<T>(path: string, prio: Priority = 1): Promise<T> {
    return this.enqueue(prio, () => this.http<T>('GET', path));
  }

  post<T>(path: string, body: unknown, prio: Priority = 0): Promise<T> {
    return this.enqueue(prio, () => this.http<T>('POST', path, body));
  }

  liveCryptoEvents(): Promise<any> {
    return this.get('/events?category=crypto&filter=live&includeMarkets=true&start=0&end=60', 1);
  }

  market(marketId: string, prio: Priority = 2): Promise<any> {
    return this.get(`/markets/${encodeURIComponent(marketId)}`, prio);
  }

  orderbook(marketId: string): Promise<any> {
    return this.get(`/orderbook/${encodeURIComponent(marketId)}`, 0);
  }

  positions(owner: string): Promise<any> {
    return this.get(`/positions?ownerPubkey=${encodeURIComponent(owner)}&start=0&end=100`, 0);
  }

  /** Ask Jupiter to build an UNSIGNED buy transaction. Fairtick never signs or sends it. */
  createUnsignedBuy(body: {
    ownerPubkey: string;
    marketId: string;
    isYes: boolean;
    depositAmount: string;
    depositMint: string;
  }): Promise<any> {
    return this.post('/orders', { ...body, isBuy: true }, 0);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
