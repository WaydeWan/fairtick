// Fairtick MCP server: read-only answers from a local Fairtick server over MCP stdio.
//
// Speaks the MCP stdio transport by hand: newline-delimited JSON-RPC 2.0 on stdin/stdout.
// Logs go to stderr only (stdout carries protocol messages). Every tool is a thin wrapper
// over a GET endpoint of the Fairtick API. Nothing here places, builds or signs orders,
// and nothing reads .env.
//
// Run from the repo:  npx tsx mcp/server.ts
// FAIRTICK_URL sets the Fairtick server (default http://127.0.0.1:8787).

import { createInterface } from 'node:readline';
import { ASSETS, ASSET_IDS, isAssetId, type AssetId } from '../shared/assets.ts';
import type { Horizon, LagSummary, MarketView, SamplePoint, ScoreCell, Scorecard, Snapshot } from '../shared/types.ts';

const SERVER_VERSION = '0.1.0';
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';
const BASE_URL = (process.env.FAIRTICK_URL || 'http://127.0.0.1:8787').trim().replace(/\/+$/, '');
const SHOWN_BASE = shownUrl(BASE_URL);
const TIMEOUT_MS = 30_000;
const MAX_SAMPLE_POINTS = 60;
const START_HINT = 'Start Fairtick with `npm run serve` in the Fairtick repo (or set FAIRTICK_URL to where it runs), then try again.';

// stdout is the protocol channel: send any stray console output to stderr instead.
console.log = console.info = console.debug = console.error;

function logErr(message: string): void {
  process.stderr.write(`[fairtick-mcp] ${message}\n`);
}

/** The base URL without credentials, safe to show in messages and logs. */
function shownUrl(u: string): string {
  try {
    const x = new URL(u);
    return `${x.protocol}//${x.host}${x.pathname === '/' ? '' : x.pathname}`;
  } catch {
    return '(invalid FAIRTICK_URL)';
  }
}

// ------------------------------------------------------------------ read-only HTTP

/** The only Fairtick endpoints this server may call, always with GET. */
const READ_ONLY_PATHS = [/^\/api\/state$/, /^\/api\/markets\/[^/?#]+\/samples$/, /^\/api\/lag\/summary$/, /^\/api\/scorecard$/];

/** Fairtick could not be reached or did not answer properly. Shown to the user as a tool error. */
class FairtickUnavailable extends Error {}
/** Bad tool arguments. Shown to the user as a tool error so the agent can fix the call. */
class ArgError extends Error {}

async function getJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
  if (!READ_ONLY_PATHS.some((re) => re.test(path))) throw new Error(`Refusing to call ${path}: not a read-only Fairtick endpoint.`);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) qs.set(k, String(v));
  const q = qs.toString();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}${q ? `?${q}` : ''}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new FairtickUnavailable(`Could not reach Fairtick at ${SHOWN_BASE} (${failReason(e)}). ${START_HINT}`);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new FairtickUnavailable(`Fairtick at ${SHOWN_BASE} answered HTTP ${res.status} for ${path}. ${START_HINT}`);
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new FairtickUnavailable(`Fairtick at ${SHOWN_BASE} did not return JSON for ${path}. ${START_HINT}`);
  }
}

function failReason(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  if (err?.name === 'TimeoutError') return `no answer within ${TIMEOUT_MS / 1000} s`;
  return String(err?.cause?.code ?? err?.cause?.message ?? err?.message ?? e);
}

// ------------------------------------------------------------------ formatting helpers

type Args = Record<string, unknown>;
interface ToolResult {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

/** One plain-English summary line, then compact JSON. */
const ok = (summary: string, data: unknown): ToolResult => ({ content: [{ type: 'text', text: `${summary}\n${JSON.stringify(data)}` }] });
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true });

function round(x: number | null | undefined, digits: number): number | null {
  if (x == null || !Number.isFinite(x)) return null;
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
const iso = (ms: number | null | undefined) => (ms == null || !Number.isFinite(ms) ? null : new Date(ms).toISOString());
/** Probability units as points: 0.034 -> "+3.4 pts". */
const pts = (x: number | null) => (x == null ? 'n/a' : `${x >= 0 ? '+' : '-'}${Math.abs(x * 100).toFixed(1)} pts`);
/** Size of a gap in points, no sign: 0.034 -> "3.4 pts". */
const gapPts = (x: number) => `${Math.abs(x * 100).toFixed(1)} pts`;
const pct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const signed = (x: number | null, digits: number) => (x == null ? 'n/a' : `${x >= 0 ? '+' : ''}${x.toFixed(digits)}`);
const label = (asset: string, horizon: string) => `${ASSETS[asset as AssetId]?.symbol ?? asset.toUpperCase()} ${horizon}`;
/** Seconds, one decimal, from milliseconds. */
const sec = (ms: number | null | undefined) => (ms == null ? null : round(ms / 1000, 1));
const redact = (t: unknown) => String(t).replace(/((?:api[-_]?)?key|token|secret|password)=([^&\s"']+)/gi, '$1=***').slice(0, 200);

function optAsset(v: unknown): AssetId | undefined {
  if (v == null || v === '') return undefined;
  const s = String(v).trim().toLowerCase();
  const id = isAssetId(s) ? s : ASSET_IDS.find((a) => ASSETS[a].name.toLowerCase() === s);
  if (!id) throw new ArgError(`Unknown asset "${String(v)}". Use one of: ${ASSET_IDS.join(', ')}.`);
  return id;
}

function optHorizon(v: unknown): Horizon | undefined {
  if (v == null || v === '') return undefined;
  const m = /^(5|15)\s*(m|min|mins|minute|minutes)?$/i.exec(String(v).trim());
  if (!m) throw new ArgError(`Unknown horizon "${String(v)}". Use 5m or 15m.`);
  return m[1] === '5' ? '5m' : '15m';
}

function optHours(v: unknown, lo: number, hi: number, dflt: number): number {
  if (v == null || v === '') return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ArgError('hours must be a number.');
  return Math.min(hi, Math.max(lo, n));
}

// ------------------------------------------------------------------ markets

interface MarketRow {
  eventId: string;
  asset: AssetId;
  horizon: Horizon;
  secsLeft: number;
  priceToBeat: number | null;
  price: number | null;
  moveBps: number | null;
  fairUp: number | null;
  upBid: number | null;
  upAsk: number | null;
  downBid: number | null;
  downAsk: number | null;
  edgeUp: number | null;
  edgeDown: number | null;
}

const priceDigits = (asset: string) => (ASSETS[asset as AssetId]?.decimals ?? 4) + 1;

function marketRow(m: MarketView, nowMs: number): MarketRow {
  const d = priceDigits(m.asset);
  return {
    eventId: m.eventId,
    asset: m.asset,
    horizon: m.horizon,
    secsLeft: Math.max(0, Math.round(m.closeSec - nowMs / 1000)),
    priceToBeat: round(m.startRef, d),
    price: round(m.spot, d),
    moveBps: m.spot != null && m.startRef ? round(((m.spot - m.startRef) / m.startRef) * 1e4, 1) : null,
    fairUp: round(m.fair?.pUp, 3),
    upBid: round(m.up?.bid, 3),
    upAsk: round(m.up?.ask, 3),
    downBid: round(m.down?.bid, 3),
    downAsk: round(m.down?.ask, 3),
    edgeUp: round(m.edgeUp, 3),
    edgeDown: round(m.edgeDown, 3),
  };
}

/** Is Up fairly priced? Compares the fair chance with the Up bid/ask (before fees). */
function upVerdict(r: MarketRow): string {
  if (r.fairUp == null) return 'no fair value yet';
  if (r.upBid == null || r.upAsk == null) return 'no two-sided Up quote';
  if (r.fairUp > r.upAsk) return `Up looks underpriced (fair is ${gapPts(r.fairUp - r.upAsk)} above the ask)`;
  if (r.fairUp < r.upBid) return `Up looks overpriced (fair is ${gapPts(r.upBid - r.fairUp)} below the bid)`;
  return 'Up looks fairly priced (fair is inside the bid/ask)';
}

function marketSentence(r: MarketRow, status = 'live', result: string | null = null): string {
  const head =
    status === 'live' ? `${label(r.asset, r.horizon)}, ${r.secsLeft} s left` : `${label(r.asset, r.horizon)} (${status}${result ? `, result ${result}` : ''})`;
  const parts: string[] = [];
  if (r.price != null && r.priceToBeat != null) parts.push(`price ${r.price} vs ${r.priceToBeat} to beat (${signed(r.moveBps, 1)} bps)`);
  else parts.push('price to beat not known yet');
  if (r.fairUp != null) parts.push(`fair chance of Up ${pct(r.fairUp)} vs Up bid/ask ${r.upBid ?? 'n/a'}/${r.upAsk ?? 'n/a'}: ${upVerdict(r)}`);
  else parts.push('no fair value yet');
  parts.push(`edge after Jupiter's fee: Up ${pts(r.edgeUp)}, Down ${pts(r.edgeDown)}`);
  return `${head}: ${parts.join('; ')}.`;
}

function snapshotWarnings(s: Snapshot, nowMs: number): string[] {
  const w: string[] = [];
  for (const f of s.feeds ?? []) {
    if (!f.connected) w.push(`price feed ${f.id} disconnected${f.error ? ` (${redact(f.error)})` : ''}`);
    else if (f.lastTickMs != null && nowMs - f.lastTickMs > 15_000) w.push(`price feed ${f.id} silent for ${Math.round((nowMs - f.lastTickMs) / 1000)} s`);
  }
  if (s.jupiter?.error) w.push(`Jupiter polling error (${redact(s.jupiter.error)})`);
  else if (s.jupiter?.lastPollMs != null && nowMs - s.jupiter.lastPollMs > 20_000)
    w.push(`last Jupiter quote is ${Math.round((nowMs - s.jupiter.lastPollMs) / 1000)} s old`);
  return w;
}

const MARKET_NOTE = 'prices and fairUp are 0..1 (USD per $1 payout); edge = fair - ask - Jupiter fee per contract (0.03 = 3 pts)';

async function listMarkets(args: Args): Promise<ToolResult> {
  const asset = optAsset(args.asset);
  const horizon = optHorizon(args.horizon);
  const snap = await getJson<Snapshot>('/api/state');
  const nowMs = Number(snap.ts) || Date.now();
  const all = Array.isArray(snap.markets) ? snap.markets : [];
  const live = all.filter((m) => m.status === 'live' && (!asset || m.asset === asset) && (!horizon || m.horizon === horizon));
  const rows = live.map((m) => marketRow(m, nowMs));
  const warnings = snapshotWarnings(snap, nowMs);

  const which = [asset && ASSETS[asset].symbol, horizon].filter(Boolean).join(' ');
  let summary: string;
  if (rows.length === 0) summary = `No live ${which ? `${which} ` : ''}markets in Fairtick right now.`;
  else if (rows.length === 1) summary = marketSentence(rows[0]);
  else {
    const sides = rows.flatMap((r) => [
      { r, side: 'Up', edge: r.edgeUp, fair: r.fairUp, ask: r.upAsk },
      { r, side: 'Down', edge: r.edgeDown, fair: r.fairUp == null ? null : round(1 - r.fairUp, 3), ask: r.downAsk },
    ]);
    const priced = sides.filter((x) => x.edge != null);
    const best = priced.sort((a, b) => b.edge! - a.edge!)[0];
    const positive = priced.filter((x) => x.edge! > 0).length;
    summary =
      `${rows.length} live ${which ? `${which} ` : ''}markets; ${positive} of ${priced.length} sides have a positive edge after Jupiter's fee` +
      (best
        ? `; best: ${label(best.r.asset, best.r.horizon)} ${best.side} ${pts(best.edge)} (fair ${best.fair} vs ask ${best.ask}, ${best.r.secsLeft} s left).`
        : '.');
  }
  if (warnings.length) summary += ` Warning: ${warnings.join('; ')}.`;
  return ok(summary, { asOf: iso(nowMs), note: MARKET_NOTE, markets: rows, ...(warnings.length ? { warnings } : {}) });
}

function downsample<T>(xs: T[], max: number): T[] {
  if (xs.length <= max) return xs;
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (max - 1))]);
  return out;
}

async function getMarket(args: Args): Promise<ToolResult> {
  const eventId = args.eventId != null && String(args.eventId).trim() ? String(args.eventId).trim() : undefined;
  const asset = optAsset(args.asset);
  const horizon = optHorizon(args.horizon);
  if (!eventId && !(asset && horizon)) throw new ArgError('Give eventId, or asset and horizon (5m or 15m) for the current market.');

  const snap = await getJson<Snapshot>('/api/state');
  const nowMs = Number(snap.ts) || Date.now();
  const all = Array.isArray(snap.markets) ? snap.markets : [];
  let m: MarketView | undefined;
  if (eventId) m = all.find((x) => x.eventId === eventId);
  else {
    const same = all.filter((x) => x.asset === asset && x.horizon === horizon);
    m = same.find((x) => x.status === 'live') ?? same.sort((a, b) => b.closeSec - a.closeSec)[0];
    if (!m) return fail(`No ${label(asset!, horizon!)} market in Fairtick's live view right now. Try list_markets.`);
  }
  const id = eventId ?? m!.eventId;
  const s = await getJson<{ eventId: string; points: SamplePoint[] }>(`/api/markets/${encodeURIComponent(id)}/samples`);
  const points = Array.isArray(s?.points) ? s.points : [];
  if (!m && points.length === 0) return fail(`Fairtick has no market with eventId "${id}". Use list_markets for current eventIds.`);

  // Gap between the fair chance of Up and the market's Up mid, over every recorded second.
  const gaps = points
    .filter((p) => p.fair != null && p.upBid != null && p.upAsk != null)
    .map((p) => p.fair! - (p.upBid! + p.upAsk!) / 2);
  const gapStats = gaps.length
    ? {
        seconds: gaps.length,
        meanGap: round(gaps.reduce((a, b) => a + b, 0) / gaps.length, 3),
        meanAbsGap: round(gaps.reduce((a, b) => a + Math.abs(b), 0) / gaps.length, 3),
        shareOver5pts: round(gaps.filter((g) => Math.abs(g) >= 0.05).length / gaps.length, 3),
      }
    : null;

  const d = priceDigits(m?.asset ?? '');
  const shown = downsample(points, MAX_SAMPLE_POINTS);
  const samples = {
    recorded: points.length,
    shown: shown.length,
    columns: [m ? 'secsLeft' : 'unixSec', 'fairUp', 'upBid', 'upAsk', 'price'],
    rows: shown.map((p) => [
      m ? Math.round(m.closeSec - p.t / 1000) : Math.round(p.t / 1000),
      round(p.fair, 3),
      round(p.upBid, 3),
      round(p.upAsk, 3),
      round(p.spot, d),
    ]),
  };

  if (!m) {
    const summary = `Market ${id} is no longer in Fairtick's live view; ${points.length} recorded samples (${shown.length} shown).`;
    return ok(summary, { eventId: id, note: MARKET_NOTE, samples, gapStats });
  }

  const row = marketRow(m, nowMs);
  const market = {
    ...row,
    title: m.title,
    status: m.status,
    result: m.result,
    closesAt: iso(m.closeSec * 1000),
    phase: m.fair?.phase ?? null,
    volAnn: round(m.sigmaAnn, 3),
    impliedVolAnn: round(m.impliedVolAnn, 3),
  };
  let summary = marketSentence(row, m.status, m.result);
  if (gapStats)
    summary += ` Over ${gapStats.seconds} recorded seconds, fair minus market mid averaged ${pts(gapStats.meanGap)} and was 5+ pts apart ${pct(gapStats.shareOver5pts)} of the time.`;
  const warnings = snapshotWarnings(snap, nowMs);
  if (warnings.length) summary += ` Warning: ${warnings.join('; ')}.`;
  return ok(summary, { asOf: iso(nowMs), note: MARKET_NOTE, market, gapStats, samples, ...(warnings.length ? { warnings } : {}) });
}

// ------------------------------------------------------------------ lag and scorecard

async function lagSummary(args: Args): Promise<ToolResult> {
  const hours = optHours(args.hours, 0.25, 72, 6);
  const asset = optAsset(args.asset);
  const horizon = optHorizon(args.horizon);
  const l = await getJson<LagSummary>('/api/lag/summary', { hours, asset, horizon });
  const which = [asset && ASSETS[asset].symbol, horizon].filter(Boolean).join(' ');
  const summary =
    `Last ${hours} h${which ? ` (${which})` : ''}: ${l.events} sharp fair moves across ${l.marketsSeen} markets; ` +
    `the market's Up mid covered half of each move a median ${sec(l.medianLagMs) ?? 'n/a'} s after Fairtick's fair value ` +
    `(p75 ${sec(l.p75LagMs) ?? 'n/a'} s, p90 ${sec(l.p90LagMs) ?? 'n/a'} s; ${l.caught} caught up, ${l.expired} never did). ` +
    `Fair and market mid were 5+ pts apart in ${pct(l.mispricedShare)} of 1-second samples.`;
  const data = {
    window: { from: iso(l.from), to: iso(l.to), hours },
    note: 'lag = seconds from the fair crossing the midpoint of its move to the market mid doing the same; negative = market moved first',
    samples: l.samples,
    marketsSeen: l.marketsSeen,
    sharpMoves: l.events,
    caught: l.caught,
    expired: l.expired,
    lagSec: { median: sec(l.medianLagMs), p75: sec(l.p75LagMs), p90: sec(l.p90LagMs) },
    peakCorrelationLagSec: l.peakLagSec,
    mispricedShare: round(l.mispricedShare, 3),
    jupiterPollSec: sec(l.pollIntervalMs),
    histogram: { columns: ['fromSec', 'toSec', 'count'], rows: (l.histogram ?? []).map((h) => [h.lo, h.hi, h.count]) },
    byMarket: {
      columns: ['asset', 'horizon', 'sharpMoves', 'medianLagSec', 'mispricedShare'],
      rows: (l.byAsset ?? []).map((b) => [b.asset, b.horizon, b.events, sec(b.medianLagMs), round(b.mispricedShare, 3)]),
    },
    recent: {
      columns: ['eventId', 'asset', 'horizon', 'at', 'dir', 'sizePts', 'status', 'lagSec', 'secsLeft'],
      rows: (l.recent ?? [])
        .slice(0, 10)
        .map((e) => [e.eventId, e.asset, e.horizon, iso(e.t0), e.dir > 0 ? 'up' : 'down', round(e.size * 100, 1), e.status, sec(e.lagMs), e.secsLeft]),
    },
  };
  return ok(summary, data);
}

async function scorecard(args: Args): Promise<ToolResult> {
  const hours = optHours(args.hours, 1, 72, 24);
  const sc = await getJson<Scorecard>('/api/scorecard', { hours });
  const cell = (c: ScoreCell | undefined) => (c ? { n: c.n, brierFair: round(c.brierFair, 4), brierMarket: round(c.brierMarket, 4) } : null);
  const vs = (c: ScoreCell | undefined) => (c && c.n ? `${round(c.brierFair, 4) ?? 'n/a'} vs ${round(c.brierMarket, 4) ?? 'n/a'}` : 'n/a');
  const dis = sc.disagreements ?? { n: 0, fairCloser: 0 };
  const share = dis.n ? dis.fairCloser / dis.n : null;
  const summary =
    `Last ${hours} h, ${sc.resolved} resolved markets. Brier score (lower is better), Fairtick vs market: ` +
    `before the final minute ${vs(sc.beforeFinalMinute)}, final minute ${vs(sc.finalMinute)}, 2 s after sharp moves ${vs(sc.afterSharpMoves)}. ` +
    (dis.n ? `When they were 5+ pts apart, the outcome was closer to Fairtick ${pct(share)} of the time (${dis.fairCloser} of ${dis.n}).` : 'No 5+ pt disagreements yet.');
  const data = {
    window: { from: iso(sc.fromSec * 1000), to: iso(sc.toSec * 1000), hours },
    note: 'Brier = mean squared error of the chance of Up; lower is better; 0.25 = always saying 50%',
    resolved: sc.resolved,
    beforeFinalMinute: cell(sc.beforeFinalMinute),
    finalMinute: cell(sc.finalMinute),
    afterSharpMoves: cell(sc.afterSharpMoves),
    disagreements: { ...dis, fairCloserShare: round(share, 3) },
    settlementCheck: {
      checked: sc.settlement?.checked ?? 0,
      agree: sc.settlement?.agree ?? 0,
      recentMisses: {
        columns: ['eventId', 'asset', 'horizon', 'marginBps', 'result'],
        rows: (sc.settlement?.misses ?? []).slice(-5).map((x) => [x.eventId, x.asset, x.horizon, round(x.marginBps, 2), x.result]),
      },
    },
    bySecsLeft: {
      columns: ['horizon', 'secsLeft', 'n', 'brierFair', 'brierMarket'],
      rows: (sc.rows ?? []).map((r) => [r.horizon, r.secsLeft, r.n, round(r.brierFair, 4), round(r.brierMarket, 4)]),
    },
  };
  return ok(summary, data);
}

// ------------------------------------------------------------------ tool table

const assetProp = { type: 'string', enum: ASSET_IDS, description: 'Asset id, for example btc.' };
const horizonProp = { type: 'string', enum: ['5m', '15m'], description: 'Market length: 5m or 15m.' };
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const TOOLS: { name: string; title: string; description: string; inputSchema: object; run: (args: Args) => Promise<ToolResult> }[] = [
  {
    name: 'list_markets',
    title: 'Live Up/Down markets',
    description:
      "Live Jupiter Prediction crypto Up/Down markets (5m and 15m) as Fairtick prices them right now: seconds left, price to beat vs current price, Fairtick's fair chance of Up, the market's bid/ask for Up and Down, and the edge after Jupiter's fee for buying each side (fair - ask - fee; positive means the ask is below fair value). Optional filters: asset, horizon. Read-only.",
    inputSchema: { type: 'object', properties: { asset: assetProp, horizon: horizonProp }, additionalProperties: false },
    run: listMarkets,
  },
  {
    name: 'get_market',
    title: 'One market with recent history',
    description:
      'One market in detail: the current market for asset + horizon, or any market by eventId. Same fields as list_markets plus volatility, phase, how far fair and market mid have been apart, and up to 60 recent samples of fair chance vs market quote. Good for "is BTC 5m Up fairly priced right now?". Read-only.',
    inputSchema: {
      type: 'object',
      properties: { eventId: { type: 'string', description: 'Market eventId from list_markets, e.g. POLY-1523572.' }, asset: assetProp, horizon: horizonProp },
      additionalProperties: false,
    },
    run: getMarket,
  },
  {
    name: 'lag_summary',
    title: 'How far the market lags fair value',
    description:
      "How long Jupiter's Up price takes to follow sharp moves in Fairtick's fair value: median, p75 and p90 lag in seconds, how often fair and market mid were 5+ points apart, a per asset/horizon table and the 10 latest moves. Optional: hours (0.25-72, default 6), asset, horizon. Read-only.",
    inputSchema: {
      type: 'object',
      properties: { hours: { type: 'number', minimum: 0.25, maximum: 72, description: 'Look-back window in hours (default 6).' }, asset: assetProp, horizon: horizonProp },
      additionalProperties: false,
    },
    run: lagSummary,
  },
  {
    name: 'scorecard',
    title: 'Fair value vs market on resolved markets',
    description:
      "How well Fairtick's fair value predicted resolved markets compared with the market's own price: Brier scores (lower is better) by seconds left, before vs in the final minute, right after sharp moves, and how often the outcome was closer to Fairtick when the two disagreed by 5+ points. Also checks Fairtick's own settlement averages against the official results. Optional: hours (1-72, default 24). Read-only.",
    inputSchema: {
      type: 'object',
      properties: { hours: { type: 'number', minimum: 1, maximum: 72, description: 'Look-back window in hours (default 24).' } },
      additionalProperties: false,
    },
    run: scorecard,
  },
];

// ------------------------------------------------------------------ JSON-RPC over stdio

type Id = string | number | null;
type RpcMessage = Record<string, unknown>;

class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const rpcResult = (id: Id, result: unknown): RpcMessage => ({ jsonrpc: '2.0', id, result });
const rpcError = (id: Id, code: number, message: string): RpcMessage => ({ jsonrpc: '2.0', id, error: { code, message } });

function initializeResult(params: unknown) {
  const asked = (params as { protocolVersion?: unknown } | null)?.protocolVersion;
  return {
    protocolVersion: typeof asked === 'string' && asked ? asked : DEFAULT_PROTOCOL_VERSION,
    capabilities: { tools: {} },
    serverInfo: { name: 'fairtick', title: 'Fairtick (read-only)', version: SERVER_VERSION },
    instructions:
      'Read-only view of a local Fairtick server, which prices Jupiter Prediction 5m and 15m crypto Up/Down markets on Solana. ' +
      'Start with list_markets; use get_market for one market with recent history, lag_summary for how far the market trails fair value, ' +
      'and scorecard for accuracy on resolved markets. These tools never trade.',
  };
}

async function callTool(params: unknown): Promise<ToolResult> {
  const p = (params ?? {}) as { name?: unknown; arguments?: unknown };
  const tool = TOOLS.find((t) => t.name === p.name);
  if (!tool) throw new RpcError(-32602, `Unknown tool: ${String(p.name)}`);
  const args = p.arguments && typeof p.arguments === 'object' && !Array.isArray(p.arguments) ? (p.arguments as Args) : {};
  try {
    return await tool.run(args);
  } catch (e) {
    if (e instanceof ArgError || e instanceof FairtickUnavailable) return fail(e.message);
    const msg = e instanceof Error ? e.message : String(e);
    logErr(`${tool.name} failed: ${msg}`);
    return fail(`Fairtick tool ${tool.name} failed: ${msg}`);
  }
}

async function handle(msg: unknown): Promise<RpcMessage | null> {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return rpcError(null, -32600, 'Invalid Request');
  const { id, method, params } = msg as { id?: Id; method?: unknown; params?: unknown };
  if (typeof method !== 'string') {
    // A response to a request we never send, or junk.
    if ('result' in msg || 'error' in msg) return null;
    return rpcError(id ?? null, -32600, 'Invalid Request');
  }
  if (id === undefined) return null; // notifications (notifications/initialized, cancelled, ...) get no reply
  try {
    switch (method) {
      case 'initialize':
        return rpcResult(id, initializeResult(params));
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, {
          tools: TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { title, ...readOnly } })),
        });
      case 'tools/call':
        return rpcResult(id, await callTool(params));
      default:
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (e instanceof RpcError) return rpcError(id, e.code, e.message);
    logErr(`internal error in ${method}: ${e instanceof Error ? e.message : String(e)}`);
    return rpcError(id, -32603, 'Internal error');
  }
}

function send(msg: unknown): void {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

let pending = 0;
let inputClosed = false;
function exitWhenIdle(): void {
  if (inputClosed && pending === 0) process.stdout.write('', () => process.exit(0));
}

process.stdout.on('error', () => process.exit(0)); // client went away
const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const text = line.trim();
  if (!text) return;
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    send(rpcError(null, -32700, 'Parse error'));
    return;
  }
  pending++;
  const work = Array.isArray(msg)
    ? msg.length === 0
      ? Promise.resolve(send(rpcError(null, -32600, 'Invalid Request')))
      : Promise.all(msg.map(handle)).then((replies) => {
          const out = replies.filter((r) => r !== null);
          if (out.length) send(out);
        })
    : handle(msg).then((reply) => {
        if (reply) send(reply);
      });
  work
    .catch((e) => logErr(`unexpected: ${e instanceof Error ? e.message : String(e)}`))
    .finally(() => {
      pending--;
      exitWhenIdle();
    });
});
rl.on('close', () => {
  inputClosed = true;
  exitWhenIdle();
});

logErr(`ready (read-only), reading ${SHOWN_BASE}`);
