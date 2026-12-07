// Calibration report from the local recording (read-only): settlement check and Brier
// scores of Fairtick's fair value vs the market mid at fixed times before the close.
// The same numbers feed the scorecard in Lag Lab.
//
// Usage: npx tsx scripts/calibration.ts [--hours 24] [--db data/fairtick.db]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { computeScorecard, type ScoreCell } from '../server/engine/scorecard';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const hours = Number(arg('hours', '24'));
const dbPath = resolve(process.cwd(), arg('db', 'data/fairtick.db'));
if (!existsSync(dbPath)) {
  console.error(`No recording at ${dbPath}. Run the server first.`);
  process.exit(1);
}
const db = new DatabaseSync(dbPath, { readOnly: true });
const now = Math.floor(Date.now() / 1000);
const sc = computeScorecard(db, now - hours * 3600, now);
db.close();

const f = (x: number | null) => (x == null ? '   -  ' : x.toFixed(4));
const line = (label: string, c: ScoreCell) => `${label.padEnd(26)} n=${String(c.n).padStart(5)}  fair ${f(c.brierFair)}  market ${f(c.brierMarket)}`;

console.log(`Fairtick calibration: ${sc.resolved} resolved markets in the last ${hours} h\n`);
const s = sc.settlement;
console.log(`Settlement reproduced from our feed: ${s.agree}/${s.checked}${s.checked ? ` (${((100 * s.agree) / s.checked).toFixed(1)}%)` : ''}`);
for (const m of s.misses) console.log(`  miss ${m.eventId} ${m.asset} ${m.horizon}: official ${m.result}, our margin ${m.marginBps.toFixed(2)} bps`);
console.log('\nBrier score (lower is better; always saying 50% scores 0.25):');
console.log(line('before the final minute', sc.beforeFinalMinute));
console.log(line('final minute', sc.finalMinute));
console.log(line('2 s after a sharp move', sc.afterSharpMoves));
for (const r of sc.rows) console.log(line(`  ${r.horizon} at ${r.secsLeft}s left`, r));
const d = sc.disagreements;
console.log(`\nWhen fair and market differ by 5+ points, the outcome was closer to the fair value ${d.fairCloser}/${d.n} times.`);
