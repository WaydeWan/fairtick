/**
 * The recorded demo (a static build for GitHub Pages) reads saved API responses from files.
 * Both the exporter and the web app name those files with this function, so they always match.
 */
export function demoFile(path: string): string {
  const [p, q = ''] = path.split('?');
  const base = p.replace(/^\/api\//, '').replace(/[^a-zA-Z0-9]+/g, '_');
  const params = q
    .split('&')
    .filter(Boolean)
    .sort()
    .map((kv) => kv.replace(/[^a-zA-Z0-9]+/g, '-'));
  return `${base}${params.length ? `__${params.join('_')}` : ''}.json`;
}

/** Fields that would reveal simulated profit or loss; the demo never ships them. */
export const DEMO_HIDDEN_FILL_FIELDS = ['result', 'payoutUsd'] as const;

export interface DemoMeta {
  /** Live stream window that the replay loops over (ms). */
  replayFrom: number;
  replayTo: number;
  /** First and last second of the whole recording (ms). */
  recordingFrom: number;
  recordingTo: number;
  resolvedMarkets: number;
  generatedAt: number;
}

export interface DemoStream {
  snapshots: unknown[];
  /** Paper fills seen during the replay window, without outcomes. */
  fills: { ts: number; fill: unknown }[];
}

export interface DemoFindings {
  window: { from: number; to: number };
  lagByAsset: { asset: string; events: number; medianLagSec: number }[];
  calibration: {
    bins: { lo: number; hi: number; n: number; meanFair: number; upRate: number; meanMarket: number | null; upRateMarket: number | null; nMarket: number }[];
    checkpoints: string;
    total: number;
    maxGapPts: number;
    maxGapMarketPts: number | null;
  };
  settlement: { checked: number; agree: number; misses: number; medianMissBps: number | null; maxMissBps: number | null; within2Bps: number; btcUsdPerBp: number | null };
}

export interface DemoChallengeItem {
  id: number;
  eventId: string;
  asset: string;
  horizon: string;
  title: string;
  /** The frozen moment (ms): 2 s after the fair value crossed the middle of its move. */
  t: number;
  secsLeft: number;
  dir: 1 | -1;
  /** Spot move over the 10 s before the moment, percent. */
  spotMovePct: number | null;
  /** Price now vs the price to beat, basis points. */
  vsStartBps: number | null;
  fairBefore: number;
  fairAtT: number;
  marketAtT: number | null;
  lagSec: number;
  /** Market mid 20 s after the moment. */
  market20s: number | null;
  result: 'up' | 'down';
  /** Fair and market mid from 20 s before to 40 s after the moment, one point per second. */
  path: { s: number; fair: number | null; mid: number | null }[];
}
