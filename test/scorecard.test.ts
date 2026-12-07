import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeScorecard } from '../server/engine/scorecard';
import { Store } from '../server/store/db';

const dirs: string[] = [];
function freshStore(): Store {
  const dir = mkdtempSync(join(tmpdir(), 'fairtick-test-'));
  dirs.push(dir);
  return new Store(dir);
}
afterEach(() => {
  // node:sqlite keeps the file open until GC on some platforms; ignore cleanup errors.
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 2 });
});

function addMarket(s: Store, id: string, close: number, startRef: number, result: 'up' | 'down', tailSpot: number) {
  s.db
    .prepare(
      `INSERT INTO markets (event_id, asset, horizon, title, slug, begin_sec, close_sec, up_market_id, down_market_id, start_ref, start_ref_source, result, resolved_at)
       VALUES (?, 'btc', '5m', 't', 's', ?, ?, 'u', 'd', ?, 'live', ?, ?)`
    )
    .run(id, close - 300, close, startRef, result, close + 30);
  const ins = s.db.prepare('INSERT INTO samples (t, event_id, fair, up_bid, up_ask, down_bid, down_ask, spot, quote_t) VALUES (?,?,?,?,?,?,?,?,?)');
  for (let sec = close - 299; sec <= close; sec++) {
    const spot = sec > close - 60 ? tailSpot : startRef;
    ins.run(sec * 1000, id, 0.8, 0.6, 0.7, 0.3, 0.4, spot, sec * 1000);
  }
}

describe('computeScorecard', () => {
  it('checks settlement from our own averages and scores fair vs market mid', () => {
    const s = freshStore();
    addMarket(s, 'A', 10_000, 100, 'up', 101); // our closing average above the opening one: agrees
    addMarket(s, 'B', 20_000, 100, 'down', 101); // official down but our average says up: a miss
    const sc = computeScorecard(s.db, 0, 30_000);
    expect(sc.resolved).toBe(2);
    expect(sc.settlement).toMatchObject({ checked: 2, agree: 1 });
    expect(sc.settlement.misses[0].eventId).toBe('B');
    expect(sc.settlement.misses[0].marginBps).toBeCloseTo(100, 6);

    // Every checkpoint sees fair 0.8 and mid 0.65. Market A resolved Up, B resolved Down.
    const before = sc.beforeFinalMinute;
    expect(before.n).toBe(2 * 4); // 240, 180, 120, 90 s for each market
    expect(before.brierFair).toBeCloseTo((0.2 ** 2 + 0.8 ** 2) / 2, 9);
    expect(before.brierMarket).toBeCloseTo((0.35 ** 2 + 0.65 ** 2) / 2, 9);
    expect(sc.finalMinute.n).toBe(2 * 3); // 60, 30, 15 s
    s.db.close();
  });

  it('scores the quote 2 s after sharp moves, outside the final minute only', () => {
    const s = freshStore();
    addMarket(s, 'A', 10_000, 100, 'up', 101);
    const lag = s.db.prepare(
      `INSERT INTO lag_events (event_id, asset, horizon, t0, dir, size, fair_from, fair_to, mkt_from, status, lag_ms, secs_left)
       VALUES ('A', 'btc', '5m', ?, 1, 0.1, 0.6, 0.7, 0.6, 'caught', 3000, ?)`
    );
    lag.run((10_000 - 200) * 1000, 200);
    lag.run((10_000 - 30) * 1000, 30); // final minute: excluded
    const sc = computeScorecard(s.db, 0, 20_000);
    expect(sc.afterSharpMoves.n).toBe(1);
    expect(sc.afterSharpMoves.brierFair).toBeCloseTo(0.04, 9);
    expect(sc.afterSharpMoves.brierMarket).toBeCloseTo(0.1225, 9);
    s.db.close();
  });
});
