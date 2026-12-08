// Record the static demo from the running local server and the local recording (read-only).
//
// 1. Records the live stream for a couple of minutes: the demo replays it in a loop.
// 2. Saves every GET response the pages ask for (Lag Lab ranges and filters, scorecard,
//    market histories, rules, paper fills) under the file names in shared/demo.ts.
// 3. Computes three findings and the 30-second challenge from data/fairtick.db.
//
// Paper fills are saved without outcomes or payouts: the demo shows no simulated P&L.
// Usage: npx tsx scripts/demo-export.ts [--seconds 150] [--out demo-data] [--start-at <ISO time>]
//   --stream-only  re-record just the replay (stream, its market histories, paper fills) and keep
//                  the rest; it skips the Lag Lab and scorecard queries, which load the server.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ASSET_IDS } from '../shared/assets';
import {
  DEMO_HIDDEN_FILL_FIELDS,
  demoFile,
  type DemoChallengeItem,
  type DemoFindings,
  type DemoMeta,
  type DemoStream,
} from '../shared/demo';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = process.env.FAIRTICK_URL ?? 'http://127.0.0.1:8787';
const SECONDS = Number(arg('seconds', '150'));
const OUT = resolve(process.cwd(), arg('out', 'demo-data'));
const DB = resolve(process.cwd(), arg('db', 'data/fairtick.db'));
const RANGES = [1, 6, 24, 72];
const STREAM_ONLY = args.includes('--stream-only');
const START_AT = arg('start-at', '');

if (STREAM_ONLY && !existsSync(join(OUT, 'meta.json'))) throw new Error(`--stream-only needs a full export in ${OUT} first`);
if (!STREAM_ONLY) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
let bytes = 0;
const save = (name: string, data: unknown) => {
  const text = JSON.stringify(data);
  bytes += text.length;
  writeFileSync(join(OUT, name), text);
};

const stripFill = (f: Record<string, unknown>) => {
  const out = { ...f };
  for (const k of DEMO_HIDDEN_FILL_FIELDS) delete out[k];
  return out;
};

async function get(path: string): Promise<unknown> {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`);
  return res.json();
}

async function saveGet(path: string, transform?: (x: unknown) => unknown) {
  const data = await get(path);
  save(demoFile(path), transform ? transform(data) : data);
  return data;
}

// ---- 1. live stream
async function recordStream(seconds: number): Promise<DemoStream> {
  const ctrl = new AbortController();
  const res = await fetch(BASE + '/api/stream', { signal: ctrl.signal, headers: { accept: 'text/event-stream' } });
  if (!res.ok || !res.body) throw new Error(`stream: HTTP ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const out: DemoStream = { snapshots: [], fills: [] };
  let buf = '';
  const stopAt = Date.now() + seconds * 1000;
  try {
    while (Date.now() < stopAt) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!event || !data) continue;
        if (event === 'snapshot') out.snapshots.push(JSON.parse(data));
        if (event === 'fill') {
          const f = JSON.parse(data) as Record<string, unknown>;
          if (f.result == null) out.fills.push({ ts: Number(f.ts), fill: stripFill(f) });
        }
      }
    }
  } finally {
    ctrl.abort();
  }
  return out;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ---- 3. findings and challenge from the recording
function fromRecording(): { findings: DemoFindings; challenge: DemoChallengeItem[]; recordingFrom: number; recordingTo: number; resolved: number } {
  const db = new DatabaseSync(DB, { readOnly: true });
  const span = db.prepare('SELECT min(t) AS a, max(t) AS b FROM samples').get() as { a: number; b: number };
  const markets = db
    .prepare(`SELECT event_id, asset, horizon, title, close_sec, start_ref, result FROM markets WHERE result IN ('up','down') ORDER BY close_sec`)
    .all() as { event_id: string; asset: string; horizon: string; title: string; close_sec: number; start_ref: number | null; result: 'up' | 'down' }[];

  // Lag by asset: same rule as Lag Lab (caught events only).
  const lagRows = db.prepare(`SELECT asset, lag_ms FROM lag_events WHERE status = 'caught' AND lag_ms IS NOT NULL`).all() as { asset: string; lag_ms: number }[];
  const byAsset = new Map<string, number[]>();
  for (const r of lagRows) (byAsset.get(r.asset) ?? byAsset.set(r.asset, []).get(r.asset)!).push(r.lag_ms);
  const lagByAsset = [...byAsset.entries()]
    .map(([asset, xs]) => ({ asset, events: xs.length, medianLagSec: Math.round((median(xs) ?? 0) / 100) / 10 }))
    .sort((a, b) => b.medianLagSec - a.medianLagSec);

  // Calibration: fair value at fixed times before the final minute vs how often Up happened.
  const near = db.prepare(
    `SELECT fair, up_bid, up_ask FROM samples WHERE event_id = ? AND t BETWEEN ? AND ? AND fair IS NOT NULL
     ORDER BY abs(t - ?) LIMIT 1`
  );
  const checkpoints: Record<string, number[]> = { '5m': [240, 180, 120, 90], '15m': [840, 600, 420, 300, 180] };
  const bins = Array.from({ length: 10 }, (_, i) => ({ lo: i / 10, hi: (i + 1) / 10, n: 0, sumFair: 0, ups: 0, nM: 0, sumM: 0, upsM: 0 }));
  const binOf = (p: number) => bins[Math.min(9, Math.max(0, Math.floor(p * 10)))];
  // Settlement check, all misses (the scorecard keeps only the last 20).
  const tailAvg = db.prepare('SELECT avg(spot) AS a, count(spot) AS n FROM samples WHERE event_id = ? AND t > ? AND t <= ?');
  let checked = 0;
  let agree = 0;
  const missBps: number[] = [];
  for (const m of markets) {
    const y = m.result === 'up' ? 1 : 0;
    for (const s of checkpoints[m.horizon] ?? []) {
      const at = (m.close_sec - s) * 1000;
      const row = near.get(m.event_id, at - 1500, at + 1500, at) as { fair: number; up_bid: number | null; up_ask: number | null } | undefined;
      if (!row) continue;
      const b = binOf(row.fair);
      b.n++;
      b.sumFair += row.fair;
      b.ups += y;
      if (row.up_bid != null && row.up_ask != null) {
        const mid = (row.up_bid + row.up_ask) / 2;
        const bm = binOf(mid);
        bm.nM++;
        bm.sumM += mid;
        bm.upsM += y;
      }
    }
    if (m.start_ref) {
      const t = tailAvg.get(m.event_id, (m.close_sec - 60) * 1000, m.close_sec * 1000) as { a: number | null; n: number };
      if (t.a != null && t.n >= 54) {
        checked++;
        if ((t.a >= m.start_ref ? 1 : 0) === y) agree++;
        else missBps.push(Math.abs((t.a / m.start_ref - 1) * 1e4));
      }
    }
  }
  const calBins = bins.map((b) => ({
    lo: b.lo,
    hi: b.hi,
    n: b.n,
    meanFair: b.n ? b.sumFair / b.n : 0,
    upRate: b.n ? b.ups / b.n : 0,
    meanMarket: b.nM ? b.sumM / b.nM : null,
    upRateMarket: b.nM ? b.upsM / b.nM : null,
    nMarket: b.nM,
  }));
  const gap = (xs: { n: number; mean: number | null; rate: number | null }[]) => {
    const ok = xs.filter((x) => x.n >= 50 && x.mean != null && x.rate != null);
    return ok.length ? Math.round(Math.max(...ok.map((x) => Math.abs(x.mean! - x.rate!))) * 1000) / 10 : null;
  };
  const btc = db
    .prepare(`SELECT s.spot FROM samples s JOIN markets m ON m.event_id = s.event_id WHERE m.asset = 'btc' AND s.spot IS NOT NULL ORDER BY s.t DESC LIMIT 1`)
    .get() as { spot: number } | undefined;

  const findings: DemoFindings = {
    window: { from: span.a, to: span.b },
    lagByAsset,
    calibration: {
      bins: calBins,
      checkpoints: '5-minute markets at 4, 3, 2 and 1.5 minutes left; 15-minute markets at 14, 10, 7, 5 and 3 minutes left',
      total: calBins.reduce((a, b) => a + b.n, 0),
      maxGapPts: gap(calBins.map((b) => ({ n: b.n, mean: b.meanFair, rate: b.upRate }))) ?? 0,
      maxGapMarketPts: gap(calBins.map((b) => ({ n: b.nMarket, mean: b.meanMarket, rate: b.upRateMarket }))),
    },
    settlement: {
      checked,
      agree,
      misses: missBps.length,
      medianMissBps: median(missBps),
      maxMissBps: missBps.length ? Math.max(...missBps) : null,
      within2Bps: missBps.filter((x) => x <= 2).length,
      btcUsdPerBp: btc ? btc.spot / 1e4 : null,
    },
  };

  // Challenge: the biggest fair-value jumps of the recording (picked by size, never by outcome),
  // with more than 90 s left, where the market took 3-30 s to catch up; one per asset.
  const events = db
    .prepare(
      `SELECT id, event_id, asset, horizon, t0, dir, size, fair_from, fair_to, mkt_from, lag_ms, secs_left FROM lag_events
       WHERE status = 'caught' AND lag_ms BETWEEN 3000 AND 30000 AND secs_left >= 90 ORDER BY size DESC LIMIT 400`
    )
    .all() as { id: number; event_id: string; asset: string; horizon: string; t0: number; dir: 1 | -1; size: number; fair_from: number; fair_to: number; mkt_from: number; lag_ms: number; secs_left: number }[];
  const marketBy = new Map(markets.map((m) => [m.event_id, m]));
  const pathQ = db.prepare(`SELECT t, fair, up_bid, up_ask, spot FROM samples WHERE event_id = ? AND t BETWEEN ? AND ? ORDER BY t`);
  const challenge: DemoChallengeItem[] = [];
  const usedAssets = new Set<string>();
  for (const e of events) {
    if (challenge.length >= 5) break;
    if (usedAssets.has(e.asset)) continue;
    const m = marketBy.get(e.event_id);
    if (!m) continue;
    const t = e.t0 + 2000;
    const rows = pathQ.all(e.event_id, t - 21_000, t + 41_000) as { t: number; fair: number | null; up_bid: number | null; up_ask: number | null; spot: number | null }[];
    if (rows.length < 50) continue;
    const at = (ms: number) => rows.reduce((best, r) => (Math.abs(r.t - ms) < Math.abs(best.t - ms) ? r : best), rows[0]);
    const mid = (r: { up_bid: number | null; up_ask: number | null }) => (r.up_bid != null && r.up_ask != null ? (r.up_bid + r.up_ask) / 2 : null);
    const now = at(t);
    const before10 = at(t - 10_000);
    if (now.fair == null || Math.abs(now.t - t) > 1500) continue;
    const path: DemoChallengeItem['path'] = [];
    for (let s = -20; s <= 40; s++) {
      const r = at(t + s * 1000);
      path.push({ s, fair: Math.abs(r.t - (t + s * 1000)) <= 1500 ? r.fair : null, mid: Math.abs(r.t - (t + s * 1000)) <= 1500 ? mid(r) : null });
    }
    challenge.push({
      id: e.id,
      eventId: e.event_id,
      asset: e.asset,
      horizon: e.horizon,
      title: m.title,
      t,
      secsLeft: Math.round(m.close_sec - t / 1000),
      dir: e.dir,
      spotMovePct: now.spot != null && before10.spot != null ? ((now.spot - before10.spot) / before10.spot) * 100 : null,
      vsStartBps: now.spot != null && m.start_ref ? (now.spot / m.start_ref - 1) * 1e4 : null,
      fairBefore: e.fair_from,
      fairAtT: now.fair,
      marketAtT: mid(now),
      lagSec: Math.round(e.lag_ms / 100) / 10,
      market20s: mid(at(t + 20_000)),
      result: m.result,
      path,
    });
    usedAssets.add(e.asset);
  }
  db.close();
  return { findings, challenge, recordingFrom: span.a, recordingTo: span.b, resolved: markets.length };
}

// ---- run
if (START_AT) {
  const wait = Date.parse(START_AT) - Date.now();
  if (Number.isNaN(wait)) throw new Error(`Bad --start-at: ${START_AT}`);
  if (wait > 0) {
    console.log(`Waiting ${Math.round(wait / 1000)} s to start at ${START_AT} ...`);
    await new Promise((r) => setTimeout(r, wait));
  }
}
console.log(`Recording the live stream for ${SECONDS} s from ${BASE} ...`);
const stream = await recordStream(SECONDS);
save('stream.json', stream);
const snaps = stream.snapshots as { ts: number; markets: { eventId: string }[] }[];
console.log(`  ${snaps.length} snapshots, ${stream.fills.length} paper fills`);

await saveGet('/api/config');
await saveGet('/api/rules');
await saveGet('/api/fills', (x) => (x as Record<string, unknown>[]).map(stripFill));
const eventIds = new Set<string>();
for (const s of snaps) for (const m of s.markets) eventIds.add(m.eventId);

if (STREAM_ONLY) {
  let n = 0;
  for (const id of eventIds) {
    try {
      await saveGet(`/api/markets/${encodeURIComponent(id)}/samples`);
      n++;
    } catch (e) {
      console.log(`  no history for ${id}: ${(e as Error).message}`);
    }
  }
  const old = JSON.parse(readFileSync(join(OUT, 'meta.json'), 'utf8')) as DemoMeta;
  const meta: DemoMeta = { ...old, replayFrom: snaps[0]?.ts ?? 0, replayTo: snaps[snaps.length - 1]?.ts ?? 0, generatedAt: Date.now() };
  save('meta.json', meta);
  console.log(`Done: new replay with ${n} market histories, ${(bytes / 1e6).toFixed(1)} MB written to ${OUT}`);
  process.exit(0);
}
for (const h of RANGES) {
  await saveGet(`/api/scorecard?hours=${h}`);
  for (const asset of ['', ...ASSET_IDS]) {
    for (const horizon of ['', '5m', '15m']) {
      const q = `/api/lag/summary?hours=${h}${asset ? `&asset=${asset}` : ''}${horizon ? `&horizon=${horizon}` : ''}`;
      const s = (await saveGet(q)) as { recent?: { eventId: string }[] };
      if (h === 24 && !asset && !horizon) for (const e of s.recent ?? []) eventIds.add(e.eventId);
    }
  }
}
console.log(`  saved scorecards and ${RANGES.length * 24} Lag Lab views`);

const rec = fromRecording();
for (const c of rec.challenge) eventIds.add(c.eventId);
let samples = 0;
for (const id of eventIds) {
  try {
    await saveGet(`/api/markets/${encodeURIComponent(id)}/samples`);
    samples++;
  } catch (e) {
    console.log(`  no history for ${id}: ${(e as Error).message}`);
  }
}
console.log(`  saved ${samples} market histories`);

save('findings.json', rec.findings);
save('challenge.json', rec.challenge);
const meta: DemoMeta = {
  replayFrom: snaps[0]?.ts ?? 0,
  replayTo: snaps[snaps.length - 1]?.ts ?? 0,
  recordingFrom: rec.recordingFrom,
  recordingTo: rec.recordingTo,
  resolvedMarkets: rec.resolved,
  generatedAt: Date.now(),
};
save('meta.json', meta);
console.log(`Done: ${(bytes / 1e6).toFixed(1)} MB in ${OUT}`);
console.log(JSON.stringify({ findings: { ...rec.findings, calibration: { ...rec.findings.calibration, bins: rec.findings.calibration.bins.map((b) => [b.lo, b.n, +b.meanFair.toFixed(3), +b.upRate.toFixed(3), b.nMarket, b.upRateMarket == null ? null : +b.upRateMarket.toFixed(3)]) } }, challenge: rec.challenge.map((c) => ({ asset: c.asset, horizon: c.horizon, secsLeft: c.secsLeft, fairBefore: c.fairBefore, fairAtT: c.fairAtT, marketAtT: c.marketAtT, lagSec: c.lagSec, result: c.result })) }, null, 1));
