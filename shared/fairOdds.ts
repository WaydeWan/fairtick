// Fair probability that a Jupiter Prediction crypto "Up or Down" market resolves Up.
//
// Settlement rule (from the market's rulesPrimary text in the Jupiter API):
//   Up  <=>  60-second Chainlink TWAP at the end of the window
//            >= 60-second Chainlink TWAP at the beginning of the window.
// We read "the 60-second TWAP at time t" as the average over [t - 60s, t].
//
// Model: over a few minutes the log price is close to a driftless random walk with
// per-second volatility sigma. For a window that ends at T with averaging length w:
//   * more than w seconds left (tau >= w): the closing average has not started.
//       E[A] = S,  Var[A] = (S*sigma)^2 * (tau - 2w/3)
//     (tau - w seconds of plain diffusion, then the average of a random walk over w
//      seconds adds w/3 of variance.)
//   * inside the closing window (0 < tau < w): (w - tau) seconds are already observed.
//       E[A] = ((w - tau) * observedAvg + tau * S) / w,  Var[A] = (S*sigma)^2 * tau^3 / (3 w^2)
//   * after the close: the average is fully observed; only feed-vs-oracle noise remains.
// P(Up) = F((E[A] - K) / sd), with sd^2 = diffusion variance + basis variance, where
// K is the opening average and F is the normal CDF or a unit-variance Student-t(4) CDF
// (fatter tails, so the model is less overconfident far from the strike).

export type TailModel = 'normal' | 't4';
export type Phase = 'pre-twap' | 'in-twap' | 'settling';

export interface FairInputs {
  /** Current price S. */
  spot: number;
  /** K: the 60-second average at the window start. */
  startRef: number;
  /** Now, unix seconds (fractional allowed). */
  nowSec: number;
  /** Window end T, unix seconds. */
  closeSec: number;
  /** Volatility of log price per sqrt(second). */
  sigmaPerSqrtSec: number;
  /** Averaging length w in seconds. Default 60. */
  twapWindowSec?: number;
  /** Average of our observed prices inside the closing window so far, if any. */
  observedTailAvg?: number | null;
  /** Feed-vs-oracle noise, in basis points of price. */
  basisBps?: number;
  tails?: TailModel;
}

export interface FairBreakdown {
  pUp: number;
  phase: Phase;
  secsLeft: number;
  /** Expected closing average E[A]. */
  expectedEnd: number;
  /** (E[A] - K) / K in basis points. */
  distanceBps: number;
  /** Diffusion standard deviation of A, in price units. */
  sdDiffusion: number;
  /** Basis standard deviation, in price units. */
  sdBasis: number;
  /** Total standard deviation, in price units. */
  sd: number;
  /** Variance-equivalent horizon: seconds of plain diffusion with the same variance. */
  effHorizonSec: number;
  /** Standardized distance (E[A] - K) / sd. */
  z: number;
}

const DEFAULT_WINDOW = 60;

/** Complementary error function (Numerical Recipes erfcc, |rel err| < 1.2e-7). */
export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? r : 2 - r;
}

export function normalCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

/** CDF of Student's t with 4 degrees of freedom (closed form). */
export function t4Cdf(t: number): number {
  const a = 1 + (t * t) / 4;
  return 0.5 + (3 / 8) * (t / Math.sqrt(a)) * (1 - (t * t) / (12 * a));
}

/** CDF of a unit-variance distribution of the chosen shape. Var(t4) = 2, so scale by sqrt(2). */
export function unitCdf(z: number, tails: TailModel): number {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  return tails === 'normal' ? normalCdf(z) : t4Cdf(z * Math.SQRT2);
}

export function fairUp(inp: FairInputs): FairBreakdown {
  const w = inp.twapWindowSec ?? DEFAULT_WINDOW;
  const tails = inp.tails ?? 't4';
  const S = inp.spot;
  const K = inp.startRef;
  const tau = inp.closeSec - inp.nowSec;
  const sigma = Math.max(0, inp.sigmaPerSqrtSec);

  let phase: Phase;
  let expectedEnd: number;
  let effHorizonSec: number;

  if (tau >= w) {
    phase = 'pre-twap';
    expectedEnd = S;
    effHorizonSec = tau - (2 * w) / 3;
  } else if (tau > 0) {
    phase = 'in-twap';
    const seen = w - tau;
    const avgSeen = inp.observedTailAvg ?? S;
    expectedEnd = (seen * avgSeen + tau * S) / w;
    effHorizonSec = (tau * tau * tau) / (3 * w * w);
  } else {
    phase = 'settling';
    expectedEnd = inp.observedTailAvg ?? S;
    effHorizonSec = 0;
  }

  const sdDiffusion = S * sigma * Math.sqrt(Math.max(0, effHorizonSec));
  const sdBasis = ((inp.basisBps ?? 0) / 1e4) * S;
  const sd = Math.sqrt(sdDiffusion * sdDiffusion + sdBasis * sdBasis);
  const d = expectedEnd - K;
  let z: number;
  let pUp: number;
  if (sd > 0) {
    z = d / sd;
    pUp = unitCdf(z, tails);
  } else {
    // Ties resolve Up ("greater than or equal").
    z = d >= 0 ? Infinity : -Infinity;
    pUp = d >= 0 ? 1 : 0;
  }

  return {
    pUp: clamp01(pUp),
    phase,
    secsLeft: tau,
    expectedEnd,
    distanceBps: K > 0 ? (d / K) * 1e4 : 0,
    sdDiffusion,
    sdBasis,
    sd,
    effHorizonSec,
    z,
  };
}

/**
 * Volatility (per sqrt second) at which the model price equals `targetP`, holding
 * everything else fixed. Returns null when no volatility can produce that price
 * (e.g. the market sits on the other side of 50% from the spot-vs-strike distance).
 */
export function impliedSigma(inp: Omit<FairInputs, 'sigmaPerSqrtSec'>, targetP: number): number | null {
  if (!(targetP > 0 && targetP < 1)) return null;
  const f = (s: number) => fairUp({ ...inp, sigmaPerSqrtSec: s }).pUp - targetP;
  let lo = 1e-7;
  let hi = 2e-2;
  const flo = f(lo);
  const fhi = f(hi);
  if (flo === 0) return lo;
  if (Math.sign(flo) === Math.sign(fhi)) return null;
  // Bisection in log space.
  for (let i = 0; i < 80; i++) {
    const mid = Math.sqrt(lo * hi);
    const fm = f(mid);
    if (Math.sign(fm) === Math.sign(flo)) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
