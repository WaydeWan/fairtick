// Scorecard: on markets that have resolved, was Fairtick's fair value or the market's own
// price closer to the outcome? Also checks that Fairtick's feed reproduces the official
// result (closing 60-second average >= opening 60-second average).
import type { DatabaseSync } from 'node:sqlite';
import type { ScoreCell, ScoreRow, Scorecard } from '../../shared/types';

export type { ScoreCell, ScoreRow, Scorecard };

/** Seconds before the close at which both are scored. */
export const CHECKPOINTS: Record<'5m' | '15m', number[]> = {
  '5m': [240, 180, 120, 90, 60, 30, 15],
  '15m': [840, 600, 420, 300, 180, 120, 90, 60, 30, 15],
};
/** In the final minute the market can see the oracle's running average better than Fairtick. */
export const FINAL_MINUTE_SECS = 60;
/** How long after a sharp fair move both are scored (the market's median catch-up is a few seconds). */
export const AFTER_MOVE_MS = 2000;

interface Acc {
  n: number;
  f: number;
  m: number;
}
const acc = (): Acc => ({ n: 0, f: 0, m: 0 });
const cell = (a: Acc): ScoreCell => ({ n: a.n, brierFair: a.n ? a.f / a.n : null, brierMarket: a.n ? a.m / a.n : null });

export function computeScorecard(db: DatabaseSync, fromSec: number, toSec: number): Scorecard {
  const markets = db
    .prepare(
      `SELECT event_id, asset, horizon, close_sec, start_ref, result FROM markets
       WHERE result IN ('up','down') AND close_sec >= ? AND close_sec <= ? ORDER BY close_sec`
    )
    .all(fromSec, toSec) as { event_id: string; asset: string; horizon: string; close_sec: number; start_ref: number | null; result: string }[];
  const near = db.prepare(
    `SELECT fair, up_bid, up_ask FROM samples
     WHERE event_id = ? AND t BETWEEN ? AND ? AND fair IS NOT NULL AND up_bid IS NOT NULL AND up_ask IS NOT NULL
     ORDER BY abs(t - ?) LIMIT 1`
  );
  const tailAvg = db.prepare('SELECT avg(spot) AS a, count(spot) AS n FROM samples WHERE event_id = ? AND t > ? AND t <= ?');

  const settlement: Scorecard['settlement'] = { checked: 0, agree: 0, misses: [] };
  const byRow = new Map<string, Acc>();
  const before = acc();
  const final = acc();
  const disagreements = { n: 0, fairCloser: 0 };

  for (const m of markets) {
    const y = m.result === 'up' ? 1 : 0;
    if (m.start_ref) {
      const t = tailAvg.get(m.event_id, (m.close_sec - 60) * 1000, m.close_sec * 1000) as { a: number | null; n: number };
      if (t.a != null && t.n >= 54) {
        settlement.checked++;
        if ((t.a >= m.start_ref ? 1 : 0) === y) settlement.agree++;
        else
          settlement.misses.push({
            eventId: m.event_id,
            asset: m.asset,
            horizon: m.horizon,
            marginBps: (t.a / m.start_ref - 1) * 1e4,
            result: m.result,
          });
      }
    }
    const cps = CHECKPOINTS[m.horizon as '5m' | '15m'] ?? [];
    for (const cp of cps) {
      const target = (m.close_sec - cp) * 1000;
      const s = near.get(m.event_id, target - 2000, target + 2000, target) as { fair: number; up_bid: number; up_ask: number } | undefined;
      if (!s) continue;
      const mid = (s.up_bid + s.up_ask) / 2;
      const ef = (s.fair - y) ** 2;
      const em = (mid - y) ** 2;
      const key = `${m.horizon}|${cp}`;
      const a = byRow.get(key) ?? acc();
      for (const x of [a, cp > FINAL_MINUTE_SECS ? before : final]) {
        x.n++;
        x.f += ef;
        x.m += em;
      }
      byRow.set(key, a);
      if (Math.abs(s.fair - mid) >= 0.05) {
        disagreements.n++;
        if (Math.abs(s.fair - y) < Math.abs(mid - y)) disagreements.fairCloser++;
      }
    }
  }

  // Right after sharp fair moves (outside the final minute): is the fair value or the
  // not-yet-updated quote closer to the outcome? This is the lag premise, tested directly.
  const afterMoves = acc();
  const moves = db
    .prepare(
      `SELECT l.event_id AS event_id, l.t0 AS t0, m.result AS result FROM lag_events l JOIN markets m ON m.event_id = l.event_id
       WHERE m.result IN ('up','down') AND m.close_sec >= ? AND m.close_sec <= ? AND l.secs_left > ?`
    )
    .all(fromSec, toSec, FINAL_MINUTE_SECS) as { event_id: string; t0: number; result: string }[];
  for (const mv of moves) {
    const target = mv.t0 + AFTER_MOVE_MS;
    const s = near.get(mv.event_id, target - 1000, target + 1000, target) as { fair: number; up_bid: number; up_ask: number } | undefined;
    if (!s) continue;
    const y = mv.result === 'up' ? 1 : 0;
    afterMoves.n++;
    afterMoves.f += (s.fair - y) ** 2;
    afterMoves.m += ((s.up_bid + s.up_ask) / 2 - y) ** 2;
  }

  const rows: ScoreRow[] = [];
  for (const h of ['5m', '15m'] as const) {
    for (const cp of CHECKPOINTS[h]) {
      const a = byRow.get(`${h}|${cp}`);
      if (a) rows.push({ horizon: h, secsLeft: cp, ...cell(a) });
    }
  }
  settlement.misses = settlement.misses.slice(-20);
  return {
    fromSec,
    toSec,
    resolved: markets.length,
    settlement,
    rows,
    beforeFinalMinute: cell(before),
    finalMinute: cell(final),
    afterSharpMoves: cell(afterMoves),
    disagreements,
  };
}
