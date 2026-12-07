// Re-prices the recording with other model settings to see which would have scored best.
// Uses samples that stored the volatility in use (recorded since the sigma column was
// added), the opening average of each resolved market, and the official results.
//
// For each setting (volatility multiplier x tail model) it reports the Brier score at the
// scorecard checkpoints before the final minute and 2 s after sharp moves, next to the
// market mid at the same instants. Lower is better.
//
// Usage: npx tsx scripts/reprice.ts [--hours 24] [--db data/fairtick.db]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ASSETS, type AssetId } from '../shared/assets';
import { fairUp, type TailModel } from '../shared/fairOdds';
import { AFTER_MOVE_MS, CHECKPOINTS, FINAL_MINUTE_SECS } from '../server/engine/scorecard';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const hours = Number(arg('hours', '24'));
const dbPath = resolve(process.cwd(), arg('db', 'data/fairtick.db'));
if (!existsSync(dbPath)) {
  console.error(`No recording at ${dbPath}.`);
  process.exit(1);
}
const db = new DatabaseSync(dbPath, { readOnly: true });
const now = Math.floor(Date.now() / 1000);

type Row = { t: number; spot: number | null; sigma: number | null; up_bid: number | null; up_ask: number | null };
type Point = { asset: AssetId; closeSec: number; startRef: number; y: number; tSec: number; spot: number; sigma: number; tailAvg: number | null; mid: number };

const markets = db
  .prepare(
    `SELECT event_id, asset, close_sec, start_ref, result FROM markets
     WHERE result IN ('up','down') AND start_ref IS NOT NULL AND close_sec >= ? ORDER BY close_sec`
  )
  .all(now - hours * 3600) as { event_id: string; asset: AssetId; close_sec: number; start_ref: number; result: string }[];
const samples = db.prepare('SELECT t, spot, sigma, up_bid, up_ask FROM samples WHERE event_id = ? ORDER BY t');
const moves = db.prepare('SELECT t0 FROM lag_events WHERE event_id = ? AND secs_left > ?');
const horizonOf = db.prepare('SELECT horizon FROM markets WHERE event_id = ?');

const checkpointPts: Point[] = [];
const movePts: Point[] = [];

for (const m of markets) {
  const rows = samples.all(m.event_id) as Row[];
  if (!rows.some((r) => r.sigma != null)) continue;
  const y = m.result === 'up' ? 1 : 0;
  const pointAt = (tMs: number, tolMs: number): Point | null => {
    let best: Row | null = null;
    for (const r of rows) {
      if (Math.abs(r.t - tMs) > tolMs || r.spot == null || r.sigma == null || r.up_bid == null || r.up_ask == null) continue;
      if (!best || Math.abs(r.t - tMs) < Math.abs(best.t - tMs)) best = r;
    }
    if (!best) return null;
    const tSec = best.t / 1000;
    // Average of our prices inside the closing window so far, as the live engine uses it.
    const inWindow = rows.filter((r) => r.spot != null && r.t / 1000 > m.close_sec - 60 && r.t <= best!.t);
    const tailAvg = inWindow.length ? inWindow.reduce((s, r) => s + (r.spot as number), 0) / inWindow.length : null;
    return {
      asset: m.asset,
      closeSec: m.close_sec,
      startRef: m.start_ref,
      y,
      tSec,
      spot: best.spot as number,
      sigma: best.sigma as number,
      tailAvg,
      mid: ((best.up_bid as number) + (best.up_ask as number)) / 2,
    };
  };
  const h = (horizonOf.get(m.event_id) as { horizon: '5m' | '15m' }).horizon;
  for (const cp of CHECKPOINTS[h] ?? []) {
    if (cp <= FINAL_MINUTE_SECS) continue;
    const p = pointAt((m.close_sec - cp) * 1000, 2000);
    if (p) checkpointPts.push(p);
  }
  for (const mv of moves.all(m.event_id, FINAL_MINUTE_SECS) as { t0: number }[]) {
    const p = pointAt(mv.t0 + AFTER_MOVE_MS, 1000);
    if (p) movePts.push(p);
  }
}
db.close();

const brier = (pts: Point[], k: number | null, tails: TailModel) => {
  if (!pts.length) return null;
  let s = 0;
  for (const p of pts) {
    const prob =
      k == null
        ? p.mid
        : fairUp({
            spot: p.spot,
            startRef: p.startRef,
            nowSec: p.tSec,
            closeSec: p.closeSec,
            sigmaPerSqrtSec: p.sigma * k,
            observedTailAvg: p.tailAvg,
            basisBps: ASSETS[p.asset].basisBps,
            tails,
          }).pUp;
    s += (prob - p.y) ** 2;
  }
  return s / pts.length;
};

const f = (x: number | null) => (x == null ? '   -  ' : x.toFixed(4));
console.log(`Re-pricing ${markets.length} resolved markets from the last ${hours} h (only samples that stored their volatility).`);
console.log(`Checkpoints before the final minute: ${checkpointPts.length}; sharp moves (2 s after): ${movePts.length}\n`);
console.log(`setting              checkpoints   after moves`);
console.log(`market mid           ${f(brier(checkpointPts, null, 't4'))}        ${f(brier(movePts, null, 't4'))}`);
for (const tails of ['t4', 'normal'] as TailModel[]) {
  for (const k of [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.25]) {
    const label = `${tails.padEnd(6)} vol x${k.toFixed(2)}`;
    console.log(`${label.padEnd(20)} ${f(brier(checkpointPts, k, tails))}        ${f(brier(movePts, k, tails))}`);
  }
}
