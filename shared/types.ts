// Data shapes shared by the server API and the web app.
import type { AssetId } from './assets';
import type { FairBreakdown, TailModel } from './fairOdds';

export type Horizon = '5m' | '15m';
export type Side = 'up' | 'down';

export interface Quote {
  /** Best price to sell (USD per contract, 0..1). */
  bid: number | null;
  /** Best price to buy (USD per contract, 0..1). */
  ask: number | null;
}

export interface MarketView {
  eventId: string;
  asset: AssetId;
  horizon: Horizon;
  title: string;
  slug: string;
  beginSec: number;
  closeSec: number;
  upMarketId: string;
  downMarketId: string;
  up: Quote;
  down: Quote;
  volumeUsd: number;
  /** When the market quote was received (ms). */
  quoteTs: number | null;
  status: 'live' | 'closed' | 'resolved';
  result: Side | null;
  rules: string;

  /** Latest price from the model's price source. */
  spot: number | null;
  /** 60-second average at the window start (the "price to beat"). */
  startRef: number | null;
  startRefSource: 'live' | 'backfill' | null;
  /** Share of the 60 opening seconds we observed (0..1). */
  startRefCoverage: number;
  sigmaAnn: number | null;
  fair: FairBreakdown | null;
  /** Market-implied annualized volatility from the Up mid, if one exists. */
  impliedVolAnn: number | null;
  /** fair - ask - fee for buying Up / Down, in probability units. */
  edgeUp: number | null;
  edgeDown: number | null;
}

export interface FeedStatus {
  id: string;
  label: string;
  connected: boolean;
  lastTickMs: number | null;
  ticksLastMin: number;
  error: string | null;
}

export interface JupiterStatus {
  keyed: boolean;
  pollIntervalMs: number;
  lastPollMs: number | null;
  lastPollLatencyMs: number | null;
  requestsLastMin: number;
  error: string | null;
}

export interface Snapshot {
  ts: number;
  markets: MarketView[];
  feeds: FeedStatus[];
  jupiter: JupiterStatus;
  model: { tails: TailModel; priceSource: string };
  features: { orderBuilder: boolean; assistant: 'openai' | 'builtin' };
}

export interface SamplePoint {
  /** ms */
  t: number;
  fair: number | null;
  upBid: number | null;
  upAsk: number | null;
  spot: number | null;
}

export interface LagEvent {
  id: number;
  eventId: string;
  asset: AssetId;
  horizon: Horizon;
  /** When the fair probability crossed the midpoint of its move (ms). */
  t0: number;
  dir: 1 | -1;
  /** Size of the fair move, probability points (0.1 = 10 points). */
  size: number;
  fairFrom: number;
  fairTo: number;
  mktFrom: number;
  status: 'open' | 'caught' | 'expired';
  /** Market's midpoint crossing minus the fair's (ms). Negative = market moved first. */
  lagMs: number | null;
  secsLeft: number;
}

export interface LagSummary {
  from: number;
  to: number;
  samples: number;
  marketsSeen: number;
  events: number;
  caught: number;
  expired: number;
  medianLagMs: number | null;
  p75LagMs: number | null;
  p90LagMs: number | null;
  /** Share of 1-second samples where |fair - market mid| >= 5 points. */
  mispricedShare: number | null;
  histogram: { lo: number; hi: number; count: number }[];
  xcorr: { lag: number; corr: number; n: number }[];
  peakLagSec: number | null;
  byAsset: { asset: AssetId; horizon: Horizon; events: number; medianLagMs: number | null; mispricedShare: number | null }[];
  recent: LagEvent[];
  pollIntervalMs: number;
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  /** Empty = any asset. */
  assets: AssetId[];
  /** Empty = any horizon. */
  horizons: Horizon[];
  side: Side | 'either';
  /** Minimum edge after fees, in probability points (0.05 = 5 points). */
  minEdge: number;
  /** Highest price to pay per contract. */
  maxPrice: number;
  /** USD to spend per fill (Jupiter minimum is $5). */
  sizeUsd: number;
  /** Only fire with at least / at most this many seconds left. */
  minSecsLeft: number;
  maxSecsLeft: number;
  createdAt: number;
}

export interface PaperFill {
  id: string;
  ruleId: string;
  ruleName: string;
  eventId: string;
  marketId: string;
  asset: AssetId;
  horizon: Horizon;
  title: string;
  side: Side;
  ts: number;
  secsLeft: number;
  /** Average fill price per contract. */
  price: number;
  contracts: number;
  costUsd: number;
  feeUsd: number;
  totalUsd: number;
  fillModel: 'book' | 'top';
  fairAtFill: number;
  edgeAtFill: number;
  /** Market outcome once settled. */
  result: Side | null;
  payoutUsd: number | null;
}

export interface PositionView {
  pubkey: string;
  marketId: string;
  eventId: string | null;
  title: string;
  outcome: string;
  isYes: boolean;
  contracts: number;
  avgPriceUsd: number | null;
  markPriceUsd: number | null;
  valueUsd: number | null;
  claimable: boolean;
  /** Fairtick's fair probability for this position's outcome, when we track the market. */
  fair: number | null;
  closeTime: string | null;
}

export interface AssistantReply {
  answer: string;
  source: string;
  context: unknown;
}

// ---- scorecard (fair value vs market price on resolved markets)

export interface ScoreCell {
  n: number;
  /** Mean squared error of the probability of Up (0 = perfect, 0.25 = always saying 50%). */
  brierFair: number | null;
  brierMarket: number | null;
}
export interface ScoreRow extends ScoreCell {
  horizon: '5m' | '15m';
  secsLeft: number;
}
export interface Scorecard {
  fromSec: number;
  toSec: number;
  resolved: number;
  settlement: { checked: number; agree: number; misses: { eventId: string; asset: string; horizon: string; marginBps: number; result: string }[] };
  rows: ScoreRow[];
  beforeFinalMinute: ScoreCell;
  finalMinute: ScoreCell;
  /** 2 s after each sharp fair move with more than a minute left: fair value vs the quote at that moment. */
  afterSharpMoves: ScoreCell;
  /** Checkpoints where fair and market mid differ by 5+ points: how often the outcome was closer to the fair value. */
  disagreements: { n: number; fairCloser: number };
}
