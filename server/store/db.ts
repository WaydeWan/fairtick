// SQLite storage via Node's built-in node:sqlite (no native dependency).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { LagEvent, PaperFill, Rule } from '../../shared/types';

export interface SampleRow {
  t: number;
  event_id: string;
  fair: number | null;
  up_bid: number | null;
  up_ask: number | null;
  down_bid: number | null;
  down_ask: number | null;
  spot: number | null;
  quote_t: number | null;
  /** Volatility used for the fair value, per square-root second (for offline re-pricing). */
  sigma?: number | null;
}

export interface MarketRow {
  event_id: string;
  asset: string;
  horizon: string;
  title: string;
  slug: string;
  begin_sec: number;
  close_sec: number;
  up_market_id: string;
  down_market_id: string;
  start_ref: number | null;
  start_ref_source: string | null;
  result: string | null;
  resolved_at: number | null;
}

export class Store {
  readonly db: DatabaseSync;
  private insSample: StatementSync;
  private upsertMarket: StatementSync;
  private insLag: StatementSync;
  private updLag: StatementSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, 'fairtick.db'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS markets (
        event_id TEXT PRIMARY KEY, asset TEXT, horizon TEXT, title TEXT, slug TEXT,
        begin_sec INTEGER, close_sec INTEGER, up_market_id TEXT, down_market_id TEXT,
        start_ref REAL, start_ref_source TEXT, result TEXT, resolved_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS samples (
        t INTEGER NOT NULL, event_id TEXT NOT NULL, fair REAL, up_bid REAL, up_ask REAL,
        down_bid REAL, down_ask REAL, spot REAL, quote_t INTEGER
      );
      CREATE INDEX IF NOT EXISTS samples_event_t ON samples(event_id, t);
      CREATE INDEX IF NOT EXISTS samples_t ON samples(t);
      CREATE TABLE IF NOT EXISTS lag_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT, asset TEXT, horizon TEXT,
        t0 INTEGER, dir INTEGER, size REAL, fair_from REAL, fair_to REAL, mkt_from REAL,
        status TEXT, lag_ms INTEGER, secs_left REAL
      );
      CREATE INDEX IF NOT EXISTS lag_t0 ON lag_events(t0);
      CREATE TABLE IF NOT EXISTS rules (id TEXT PRIMARY KEY, json TEXT NOT NULL, created_at INTEGER);
      CREATE TABLE IF NOT EXISTS fills (id TEXT PRIMARY KEY, json TEXT NOT NULL, ts INTEGER, event_id TEXT, rule_id TEXT);
      CREATE INDEX IF NOT EXISTS fills_event ON fills(event_id);
    `);
    // Added after the first recordings: keep older databases working.
    const cols = (this.db.prepare('PRAGMA table_info(samples)').all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes('sigma')) this.db.exec('ALTER TABLE samples ADD COLUMN sigma REAL');
    this.insSample = this.db.prepare(
      'INSERT INTO samples (t, event_id, fair, up_bid, up_ask, down_bid, down_ask, spot, quote_t, sigma) VALUES (?,?,?,?,?,?,?,?,?,?)'
    );
    this.upsertMarket = this.db.prepare(`
      INSERT INTO markets (event_id, asset, horizon, title, slug, begin_sec, close_sec, up_market_id, down_market_id, start_ref, start_ref_source, result, resolved_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(event_id) DO UPDATE SET
        start_ref = COALESCE(excluded.start_ref, markets.start_ref),
        start_ref_source = COALESCE(excluded.start_ref_source, markets.start_ref_source),
        result = COALESCE(excluded.result, markets.result),
        resolved_at = COALESCE(excluded.resolved_at, markets.resolved_at)
    `);
    this.insLag = this.db.prepare(
      'INSERT INTO lag_events (event_id, asset, horizon, t0, dir, size, fair_from, fair_to, mkt_from, status, lag_ms, secs_left) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
    );
    this.updLag = this.db.prepare('UPDATE lag_events SET status = ?, lag_ms = ? WHERE id = ?');
  }

  insertSamples(rows: SampleRow[]): void {
    if (rows.length === 0) return;
    this.db.exec('BEGIN');
    try {
      for (const r of rows) {
        this.insSample.run(r.t, r.event_id, r.fair, r.up_bid, r.up_ask, r.down_bid, r.down_ask, r.spot, r.quote_t, r.sigma ?? null);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  saveMarket(m: MarketRow): void {
    this.upsertMarket.run(
      m.event_id, m.asset, m.horizon, m.title, m.slug, m.begin_sec, m.close_sec,
      m.up_market_id, m.down_market_id, m.start_ref, m.start_ref_source, m.result, m.resolved_at
    );
  }

  getMarket(eventId: string): MarketRow | null {
    return (this.db.prepare('SELECT * FROM markets WHERE event_id = ?').get(eventId) as MarketRow | undefined) ?? null;
  }

  unresolvedMarkets(beforeSec: number): MarketRow[] {
    return this.db
      .prepare('SELECT * FROM markets WHERE result IS NULL AND close_sec < ? ORDER BY close_sec DESC LIMIT 200')
      .all(beforeSec) as unknown as MarketRow[];
  }

  insertLag(e: Omit<LagEvent, 'id'>): number {
    const r = this.insLag.run(e.eventId, e.asset, e.horizon, e.t0, e.dir, e.size, e.fairFrom, e.fairTo, e.mktFrom, e.status, e.lagMs, e.secsLeft);
    return Number(r.lastInsertRowid);
  }

  updateLag(id: number, status: LagEvent['status'], lagMs: number | null): void {
    this.updLag.run(status, lagMs, id);
  }

  lagEvents(fromMs: number, toMs: number): LagEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM lag_events WHERE t0 >= ? AND t0 <= ? ORDER BY t0 DESC')
      .all(fromMs, toMs) as any[];
    return rows.map((r) => ({
      id: r.id,
      eventId: r.event_id,
      asset: r.asset,
      horizon: r.horizon,
      t0: r.t0,
      dir: r.dir,
      size: r.size,
      fairFrom: r.fair_from,
      fairTo: r.fair_to,
      mktFrom: r.mkt_from,
      status: r.status,
      lagMs: r.lag_ms,
      secsLeft: r.secs_left,
    }));
  }

  samplesFor(eventId: string): SampleRow[] {
    return this.db.prepare('SELECT * FROM samples WHERE event_id = ? ORDER BY t').all(eventId) as unknown as SampleRow[];
  }

  samplesBetween(fromMs: number, toMs: number): SampleRow[] {
    return this.db
      .prepare('SELECT * FROM samples WHERE t >= ? AND t <= ? ORDER BY event_id, t')
      .all(fromMs, toMs) as unknown as SampleRow[];
  }

  marketsBetween(fromSec: number, toSec: number): MarketRow[] {
    return this.db
      .prepare('SELECT * FROM markets WHERE close_sec >= ? AND begin_sec <= ?')
      .all(fromSec, toSec) as unknown as MarketRow[];
  }

  // Rules
  listRules(): Rule[] {
    return (this.db.prepare('SELECT json FROM rules ORDER BY created_at').all() as { json: string }[]).map((r) => JSON.parse(r.json));
  }
  saveRule(rule: Rule): void {
    this.db
      .prepare('INSERT INTO rules (id, json, created_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET json = excluded.json')
      .run(rule.id, JSON.stringify(rule), rule.createdAt);
  }
  deleteRule(id: string): void {
    this.db.prepare('DELETE FROM rules WHERE id = ?').run(id);
  }

  // Paper fills
  listFills(limit = 500): PaperFill[] {
    return (this.db.prepare('SELECT json FROM fills ORDER BY ts DESC LIMIT ?').all(limit) as { json: string }[]).map((r) => JSON.parse(r.json));
  }
  fillsForEvent(eventId: string): PaperFill[] {
    return (this.db.prepare('SELECT json FROM fills WHERE event_id = ?').all(eventId) as { json: string }[]).map((r) => JSON.parse(r.json));
  }
  hasFill(ruleId: string, eventId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM fills WHERE rule_id = ? AND event_id = ? LIMIT 1').get(ruleId, eventId));
  }
  saveFill(f: PaperFill): void {
    this.db
      .prepare('INSERT INTO fills (id, json, ts, event_id, rule_id) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET json = excluded.json')
      .run(f.id, JSON.stringify(f), f.ts, f.eventId, f.ruleId);
  }

  counts(): { samples: number; lagEvents: number; markets: number; fills: number } {
    const one = (sql: string) => Number((this.db.prepare(sql).get() as { c: number }).c);
    return {
      samples: one('SELECT COUNT(*) AS c FROM samples'),
      lagEvents: one('SELECT COUNT(*) AS c FROM lag_events'),
      markets: one('SELECT COUNT(*) AS c FROM markets'),
      fills: one('SELECT COUNT(*) AS c FROM fills'),
    };
  }
}
