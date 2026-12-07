// AI assistant: explains a market's fair odds and edge, and summarizes lag data.
// Uses OpenAI when OPENAI_API_KEY is set; otherwise answers with built-in explanations
// generated from the same numbers.
import { ASSETS } from '../../shared/assets';
import { feePerContract } from '../../shared/fees';
import type { AssistantReply, LagSummary, MarketView, Scorecard } from '../../shared/types';
import type { Config } from '../config';
import { log } from '../log';

export interface AssistantContext {
  market: MarketView | null;
  /** Every live market, for overview questions ("which market has the biggest edge?"). */
  live: MarketView[];
  lag: LagSummary | null;
  paperFills: number;
  activeRules: number;
  /** Fair value vs market price on resolved markets (last 24 h). */
  score?: Scorecard | null;
}

const SYSTEM_PROMPT = `You are the analyst inside Fairtick, a tool that prices Jupiter Prediction's 5- and 15-minute crypto "Up or Down" markets on Solana.
How Fairtick works: a market resolves Up if Chainlink's 60-second TWAP at the end of the window is greater than or equal to the 60-second TWAP at the start. Fairtick estimates the opening 60-second average from its own exchange feed, projects the closing 60-second average from the current price, the time left and short-horizon volatility (fat-tailed Student-t with 4 degrees of freedom by default, plus a small buffer for the gap between our feed and Chainlink), and turns that into a fair probability of Up. Edge = fair probability - ask price - estimated fee (fee = 0.07 x price x (1 - price) per contract, which matches Jupiter's published fee table). Lag statistics time how long the market quote takes to cover half of a sharp move in the fair probability; quotes are polled every few seconds, so lags are only resolved to about one poll interval. The scorecard compares the fair value and the market mid on resolved markets with the Brier score (mean squared error, lower is better, 0.25 = always saying 50%); in the final minute the market can see the oracle's running average better than Fairtick.
Rules: answer only from the JSON context. Use plain language and concrete numbers (cents, percentage points, seconds). Write plain text with no Markdown (no asterisks, headings or bullet symbols); short paragraphs are fine. Keep it under 170 words. State the main uncertainties briefly. Do not tell the user to buy or sell and do not give personalized financial advice. If the context lacks what is asked, say so.`;

/** Set after a permanent OpenAI error (bad key, unknown model, no quota); later questions skip OpenAI. */
let openaiBlocked: string | null = null;

/** Which engine answers right now. */
export function assistantProvider(cfg: Config): 'openai' | 'builtin' {
  return cfg.openai.apiKey && !openaiBlocked ? 'openai' : 'builtin';
}

class OpenAIError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null
  ) {
    // Only the status and OpenAI's error code: the error message can echo part of the key.
    super(`OpenAI HTTP ${status}${code ? ` (${code})` : ''}`);
  }
  get permanent(): string | null {
    if (this.status === 401 || this.status === 403) return 'OpenAI rejected the API key';
    if (this.status === 404) return 'OpenAI model not available';
    if (this.code === 'insufficient_quota') return 'OpenAI account has no quota';
    return null;
  }
}

export async function answer(cfg: Config, question: string, ctx: AssistantContext): Promise<AssistantReply> {
  const compact = compactContext(ctx);
  if (assistantProvider(cfg) === 'openai') {
    try {
      const text = await callOpenAI(cfg, question, compact);
      if (text) return { answer: text, source: `openai:${cfg.openai.model}`, context: compact };
    } catch (e) {
      const why = e instanceof OpenAIError ? e.message : e instanceof Error ? e.name : 'unknown error';
      const permanent = e instanceof OpenAIError ? e.permanent : null;
      if (permanent) {
        openaiBlocked = permanent;
        log.warn(`assistant: ${why}. ${permanent}; using built-in answers until restart. Check OPENAI_API_KEY in .env.`);
      } else {
        log.warn(`assistant: OpenAI call failed (${why}); using the built-in answer.`);
      }
      return { answer: builtinAnswer(question, ctx), source: `builtin (${permanent ?? 'OpenAI request failed'})`, context: compact };
    }
  }
  return { answer: builtinAnswer(question, ctx), source: openaiBlocked ? `builtin (${openaiBlocked})` : 'builtin', context: compact };
}

async function callOpenAI(cfg: Config, question: string, context: unknown): Promise<string> {
  const reasoning = /^(gpt-([5-9]|\d{2})|o\d)/i.test(cfg.openai.model);
  const body: Record<string, unknown> = {
    model: cfg.openai.model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `Context (JSON):\n${JSON.stringify(context)}\n\nQuestion: ${question}` },
    ],
    max_completion_tokens: reasoning ? 2500 : 600,
  };
  if (reasoning) body.reasoning_effort = 'low';
  let res = await post(cfg, body);
  if (res.status === 400 && reasoning) {
    // Some models reject reasoning_effort; retry once without it.
    delete body.reasoning_effort;
    res = await post(cfg, body);
  }
  if (!res.ok) {
    let code: string | null = null;
    try {
      const j: any = await res.json();
      const c = j?.error?.code ?? j?.error?.type;
      code = typeof c === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(c) ? c : null;
    } catch {
      // not JSON
    }
    throw new OpenAIError(res.status, code);
  }
  const j: any = await res.json();
  return String(j?.choices?.[0]?.message?.content ?? '').trim();
}

function post(cfg: Config, body: unknown): Promise<Response> {
  return fetch(`${cfg.openai.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.openai.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
}

// ------------------------------------------------------------------ context

function r(x: number | null | undefined, d = 4): number | null {
  return x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d;
}

export function compactContext(ctx: AssistantContext) {
  const m = ctx.market;
  const now = Date.now() / 1000;
  return {
    market: m && {
      title: m.title,
      asset: m.asset,
      horizon: m.horizon,
      secondsLeft: r(m.closeSec - now, 0),
      status: m.status,
      openingAverage_priceToBeat: r(m.startRef, 6),
      currentPrice: r(m.spot, 6),
      fairProbUp: r(m.fair?.pUp),
      phase: m.fair?.phase ?? null,
      expectedClosingAverage: r(m.fair?.expectedEnd, 6),
      distanceBps: r(m.fair?.distanceBps, 2),
      oneSdOfClosingAverage: r(m.fair?.sd, 6),
      zScore: r(m.fair?.z, 3),
      realizedVolAnnual: r(m.sigmaAnn, 3),
      marketImpliedVolAnnual: r(m.impliedVolAnn, 3),
      up: { bid: m.up.bid, ask: m.up.ask, edgeAfterFee: r(m.edgeUp), feePerContract: m.up.ask ? r(feePerContract(m.up.ask)) : null },
      down: { bid: m.down.bid, ask: m.down.ask, edgeAfterFee: r(m.edgeDown), feePerContract: m.down.ask ? r(feePerContract(m.down.ask)) : null },
      basisBufferBps: ASSETS[m.asset].basisBps,
      quoteAgeSec: m.quoteTs ? r((Date.now() - m.quoteTs) / 1000, 1) : null,
    },
    lag: ctx.lag && {
      windowHours: r((ctx.lag.to - ctx.lag.from) / 3.6e6, 1),
      fairMoves: ctx.lag.events,
      caught: ctx.lag.caught,
      neverCaught: ctx.lag.expired,
      medianLagSec: ctx.lag.medianLagMs != null ? r(ctx.lag.medianLagMs / 1000, 1) : null,
      p90LagSec: ctx.lag.p90LagMs != null ? r(ctx.lag.p90LagMs / 1000, 1) : null,
      shareOfSecondsMispricedBy5ptsOrMore: r(ctx.lag.mispricedShare, 3),
      peakCorrelationLagSec: ctx.lag.peakLagSec,
      pollIntervalSec: r(ctx.lag.pollIntervalMs / 1000, 1),
      byAsset: ctx.lag.byAsset.slice(0, 14).map((g) => ({
        asset: g.asset,
        horizon: g.horizon,
        moves: g.events,
        medianLagSec: g.medianLagMs != null ? r(g.medianLagMs / 1000, 1) : null,
        mispricedShare: r(g.mispricedShare, 3),
      })),
    },
    liveMarkets: ctx.live.map((x) => ({
      market: `${ASSETS[x.asset].symbol} ${x.horizon}`,
      secondsLeft: r(x.closeSec - now, 0),
      fairProbUp: r(x.fair?.pUp, 3),
      upBidAsk: [x.up.bid, x.up.ask],
      downBidAsk: [x.down.bid, x.down.ask],
      edgeBuyUp: r(x.edgeUp, 3),
      edgeBuyDown: r(x.edgeDown, 3),
    })),
    scorecard: ctx.score && {
      resolvedMarkets: ctx.score.resolved,
      resultsReproducedFromOurFeed: `${ctx.score.settlement.agree}/${ctx.score.settlement.checked}`,
      brierBeforeFinalMinute: { fair: r(ctx.score.beforeFinalMinute.brierFair), market: r(ctx.score.beforeFinalMinute.brierMarket), n: ctx.score.beforeFinalMinute.n },
      brierFinalMinute: { fair: r(ctx.score.finalMinute.brierFair), market: r(ctx.score.finalMinute.brierMarket), n: ctx.score.finalMinute.n },
      brierTwoSecondsAfterSharpMoves: {
        fair: r(ctx.score.afterSharpMoves.brierFair),
        market: r(ctx.score.afterSharpMoves.brierMarket),
        n: ctx.score.afterSharpMoves.n,
      },
      disagreementsOf5ptsWhereOutcomeWasCloserToFair: `${ctx.score.disagreements.fairCloser}/${ctx.score.disagreements.n}`,
    },
    paperFills: ctx.paperFills,
    activeRules: ctx.activeRules,
  };
}

// ------------------------------------------------------------------ built-in answers

const usd = (x: number, d = 2) => `$${x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const pts = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)} pts`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const secs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.max(0, Math.round(s))}s`);

export function builtinAnswer(question: string, ctx: AssistantContext): string {
  const q = question.toLowerCase();
  if (/how does|how do you|compute|calculat|method|model work/.test(q) && !/lag/.test(q)) return explainMethod();
  if (/biggest|best|largest|which|highest|most/.test(q) && /edge|gap|market|mispric/.test(q)) return explainBest(ctx.live);
  if (/accura|calibrat|scorecard|brier|trust|reliab|track record|how good/.test(q)) return explainScore(ctx.score ?? null);
  const wantsLag = /lag|delay|slow|catch|stale|latenc|behind/.test(q);
  if (wantsLag || !ctx.market) return explainLag(ctx.lag);
  return explainMarket(ctx.market);
}

function explainScore(s: Scorecard | null): string {
  if (!s || !s.resolved) return 'No markets have resolved while Fairtick was recording yet, so there is no scorecard. Leave it running for an hour.';
  const b = s.beforeFinalMinute;
  const f = s.finalMinute;
  const fmt = (x: number | null) => (x == null ? 'n/a' : x.toFixed(3));
  const parts = [
    `Over ${s.resolved} resolved markets, Fairtick's own feed reproduced ${s.settlement.agree} of ${s.settlement.checked} official results.`,
    `Before the final minute the Brier score (lower is better, 0.25 = always 50%) was ${fmt(b.brierFair)} for the fair value and ${fmt(b.brierMarket)} for the market mid, over ${b.n} checkpoints.`,
    s.afterSharpMoves.n
      ? `Two seconds after a sharp move, before the quote catches up, it was ${fmt(s.afterSharpMoves.brierFair)} for the fair value vs ${fmt(s.afterSharpMoves.brierMarket)} for the quote (${s.afterSharpMoves.n} moves).`
      : '',
    `In the final minute it was ${fmt(f.brierFair)} vs ${fmt(f.brierMarket)}: there the market can see the oracle's running average better than Fairtick, so rules skip it by default.`,
    `When the two disagreed by 5+ points, the outcome was closer to the fair value ${s.disagreements.fairCloser} of ${s.disagreements.n} times.`,
    'Treat a gap as a reason to look, not as proof of an edge.',
  ];
  return parts.filter(Boolean).join(' ');
}

function explainMethod(): string {
  return [
    'Each market resolves Up if Chainlink\'s 60-second average price at the end of the window is at or above the 60-second average at the start.',
    'Fairtick rebuilds the opening average from its own exchange feed, then projects the closing average: before the last minute it is today\'s price plus random movement over the time left (averaging trims that by 40 seconds\' worth); inside the last minute part of the average is already locked in.',
    'Volatility blends the last 10 minutes of 15-second moves with 2 hours of 1-minute moves. A fat-tailed curve (Student-t, 4 degrees of freedom) and a small buffer for the gap between our feed and Chainlink turn the distance into a probability.',
    'Edge is that probability minus the ask and the estimated fee (7% × price × (1 − price) per contract, which matches every row of Jupiter\'s fee table).',
  ].join(' ');
}

function explainBest(live: MarketView[]): string {
  const rows: { label: string; edge: number; side: string; fair: number; ask: number }[] = [];
  const now = Date.now() / 1000;
  for (const m of live) {
    // Skip the final minute: there the market can see the oracle's running average better than Fairtick.
    if (!m.fair || m.closeSec - now < 60) continue;
    if (m.edgeUp != null && m.up.ask != null) rows.push({ label: `${ASSETS[m.asset].symbol} ${m.horizon}`, edge: m.edgeUp, side: 'Up', fair: m.fair.pUp, ask: m.up.ask });
    if (m.edgeDown != null && m.down.ask != null)
      rows.push({ label: `${ASSETS[m.asset].symbol} ${m.horizon}`, edge: m.edgeDown, side: 'Down', fair: 1 - m.fair.pUp, ask: m.down.ask });
  }
  if (!rows.length) return 'No live market with more than a minute left has a fair value yet.';
  rows.sort((a, b) => b.edge - a.edge);
  const top = rows.slice(0, 3).map((x) => `${x.label} ${x.side}: fair ${pct(x.fair)} vs ask ${usd(x.ask)} → ${pts(x.edge)}`);
  const lead = rows[0].edge > 0 ? 'Largest edges after fees right now:' : 'No market shows a positive edge after fees right now. Closest:';
  return `${lead} ${top.join('; ')}. (Markets in their final minute are left out.) Edges this size often close within seconds as quotes update, and the fair value carries model risk (volatility estimate, feed vs Chainlink); the scorecard in Lag Lab shows how it has fared against the market.`;
}

function explainMarket(m: MarketView): string {
  const a = ASSETS[m.asset];
  const left = m.closeSec - Date.now() / 1000;
  if (!m.fair || m.startRef == null || m.spot == null) {
    return `${a.symbol} ${m.horizon}: Fairtick does not have a fair value yet. It needs the opening 60-second average (the price to beat), which it builds from its own price feed; if the server started after this window opened and history could not be fetched, the next window will be priced normally.`;
  }
  const f = m.fair;
  const dec = a.decimals;
  const lines: string[] = [];
  lines.push(
    `${a.name} ${m.horizon} window, ${secs(left)} left. Price to beat (opening 60-second average): ${usd(m.startRef, dec)}. Current price: ${usd(m.spot, dec)}, so the expected closing average sits ${f.distanceBps >= 0 ? '+' : ''}${f.distanceBps.toFixed(1)} bps from it.`
  );
  const phaseText =
    f.phase === 'pre-twap'
      ? `The closing 60-second average has not started; averaging trims the remaining uncertainty to the equivalent of ${secs(f.effHorizonSec)} of price movement.`
      : f.phase === 'in-twap'
        ? `We are inside the closing 60-second average, so part of the result is already locked in.`
        : `The window has closed; only the gap between our feed and Chainlink's stream is uncertain.`;
  lines.push(phaseText);
  lines.push(
    `With volatility of ${m.sigmaAnn != null ? pct(m.sigmaAnn) : 'n/a'} a year, one standard deviation of the closing average is about ${usd(f.sd, dec)}, putting the price ${f.z.toFixed(2)} sd ${f.z >= 0 ? 'above' : 'below'} the line. Fair chance of Up: ${pct(f.pUp)}.`
  );
  const parts: string[] = [];
  if (m.up.ask != null && m.edgeUp != null) parts.push(`Up asks ${usd(m.up.ask)} → ${pts(m.edgeUp)} after the ~${usd(feePerContract(m.up.ask), 3)} fee`);
  if (m.down.ask != null && m.edgeDown != null) parts.push(`Down asks ${usd(m.down.ask)} → ${pts(m.edgeDown)}`);
  if (parts.length) lines.push(`Market: ${parts.join('; ')}.`);
  if (m.impliedVolAnn != null && m.sigmaAnn != null) {
    lines.push(
      `The Up mid implies ${pct(m.impliedVolAnn)} volatility versus ${pct(m.sigmaAnn)} measured, so the market is pricing ${m.impliedVolAnn > m.sigmaAnn ? 'more' : 'less'} uncertainty than recent prices show.`
    );
  }
  lines.push(`Caveats: settlement uses Chainlink's TWAP stream, not our feed (a ${a.basisBps} bp buffer covers the gap), and quotes can move before an order fills.`);
  return lines.join(' ');
}

function explainLag(l: LagSummary | null): string {
  if (!l || (l.events === 0 && l.samples === 0)) {
    return 'There is no lag data yet. Fairtick records a fair value and the market quote every second; after a few minutes of live markets the Lag Lab fills in.';
  }
  const hours = (l.to - l.from) / 3.6e6;
  const parts: string[] = [];
  parts.push(
    `Over the last ${hours >= 1 ? `${hours.toFixed(hours >= 10 ? 0 : 1)} hours` : `${Math.round(hours * 60)} minutes`}, Fairtick saw ${l.events} sharp fair-value moves (≥ 8 points within 10 s).`
  );
  if (l.caught > 0 && l.medianLagMs != null) {
    parts.push(
      `The market covered half of the move in a median of ${(l.medianLagMs / 1000).toFixed(1)} s (90th percentile ${l.p90LagMs != null ? (l.p90LagMs / 1000).toFixed(1) : 'n/a'} s); ${l.expired} moves were never followed within 45 s.`
    );
  }
  if (l.mispricedShare != null) parts.push(`The quote sat 5+ points away from fair in ${pct(l.mispricedShare)} of sampled seconds.`);
  if (l.peakLagSec != null) parts.push(`Across all seconds, market changes correlate best with fair changes ${l.peakLagSec} s earlier.`);
  const slow = l.byAsset.filter((g) => g.medianLagMs != null).sort((a, b) => (b.medianLagMs ?? 0) - (a.medianLagMs ?? 0))[0];
  if (slow) parts.push(`Slowest to adjust: ${ASSETS[slow.asset].symbol} ${slow.horizon} (median ${(slow.medianLagMs! / 1000).toFixed(1)} s).`);
  parts.push(`Quotes are polled every ${(l.pollIntervalMs / 1000).toFixed(1)} s, so lags are measured to about that resolution.`);
  return parts.join(' ');
}
