import { describe, expect, it } from 'vitest';
import { fairUp, impliedSigma, normalCdf, t4Cdf, unitCdf } from '../shared/fairOdds';
import { annToPerSqrtSec } from '../shared/assets';

describe('distribution helpers', () => {
  it('normal CDF matches known values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 5);
    expect(normalCdf(-1)).toBeCloseTo(0.158655, 5);
  });

  it('t4 CDF matches known quantiles', () => {
    expect(t4Cdf(0)).toBeCloseTo(0.5, 9);
    expect(t4Cdf(2.131847)).toBeCloseTo(0.95, 5);
    expect(t4Cdf(-3.746947)).toBeCloseTo(0.01, 5);
    expect(t4Cdf(50)).toBeGreaterThan(0.99999);
  });

  it('unit-variance t4 is more peaked in the middle and heavier in the tails than the normal', () => {
    expect(unitCdf(0.3, 't4')).toBeGreaterThan(unitCdf(0.3, 'normal'));
    expect(1 - unitCdf(3, 't4')).toBeGreaterThan(1 - unitCdf(3, 'normal'));
    expect(Math.abs(unitCdf(0.3, 't4') - unitCdf(0.3, 'normal'))).toBeLessThan(0.05);
  });
});

describe('fairUp', () => {
  const sigma = annToPerSqrtSec(0.5);
  const base = { spot: 100_000, startRef: 100_000, nowSec: 0, closeSec: 300, sigmaPerSqrtSec: sigma, basisBps: 0, tails: 'normal' as const };

  it('is 50% at the strike', () => {
    expect(fairUp(base).pUp).toBeCloseTo(0.5, 6);
  });

  it('uses tau - 2w/3 as the horizon before the closing average starts', () => {
    const r = fairUp(base);
    expect(r.phase).toBe('pre-twap');
    expect(r.effHorizonSec).toBeCloseTo(300 - 40, 9);
  });

  it('rises above 50% when spot is above the strike and falls below when under', () => {
    const up = fairUp({ ...base, spot: 100_050 });
    const down = fairUp({ ...base, spot: 99_950 });
    expect(up.pUp).toBeGreaterThan(0.5);
    expect(down.pUp).toBeLessThan(0.5);
    // Nearly symmetric (sd scales with spot, so not exactly).
    expect(up.pUp + down.pUp).toBeCloseTo(1, 3);
  });

  it('matches a hand calculation', () => {
    // sd = S * sigma * sqrt(260); z = 50 / sd.
    const r = fairUp({ ...base, spot: 100_050 });
    const sd = 100_050 * sigma * Math.sqrt(260);
    expect(r.sd).toBeCloseTo(sd, 6);
    expect(r.pUp).toBeCloseTo(normalCdf(50 / sd), 9);
  });

  it('gets more certain as time runs out', () => {
    const early = fairUp({ ...base, spot: 100_030, nowSec: 0 });
    const late = fairUp({ ...base, spot: 100_030, nowSec: 230 });
    expect(late.pUp).toBeGreaterThan(early.pUp);
  });

  it('blends the observed part of the closing average inside the last 60 s', () => {
    // 30 s left, the first 30 s of the closing window averaged 100,100, spot now back at 100,000.
    const r = fairUp({ ...base, nowSec: 270, observedTailAvg: 100_100 });
    expect(r.phase).toBe('in-twap');
    expect(r.expectedEnd).toBeCloseTo(100_050, 6);
    expect(r.effHorizonSec).toBeCloseTo(30 ** 3 / (3 * 60 * 60), 9);
    expect(r.pUp).toBeGreaterThan(0.9);
  });

  it('is settled by the observed average after the close (up to basis noise)', () => {
    // Basis noise 0.5 bp of 100,000 = $5. A $30 gap is 6 sd; a $10 gap is 2 sd.
    const above = fairUp({ ...base, nowSec: 301, observedTailAvg: 100_030, basisBps: 0.5 });
    const below = fairUp({ ...base, nowSec: 301, observedTailAvg: 99_970, basisBps: 0.5 });
    const close = fairUp({ ...base, nowSec: 301, observedTailAvg: 100_010, basisBps: 0.5 });
    expect(above.phase).toBe('settling');
    expect(above.pUp).toBeGreaterThan(0.999);
    expect(below.pUp).toBeLessThan(0.001);
    expect(close.pUp).toBeCloseTo(normalCdf(2), 6);
  });

  it('treats an exact tie as Up when there is no uncertainty', () => {
    expect(fairUp({ ...base, nowSec: 301, observedTailAvg: 100_000 }).pUp).toBe(1);
  });

  it('basis noise pulls probabilities toward 50%', () => {
    const noBasis = fairUp({ ...base, spot: 100_040, nowSec: 280, observedTailAvg: 100_040 });
    const withBasis = fairUp({ ...base, spot: 100_040, nowSec: 280, observedTailAvg: 100_040, basisBps: 3 });
    expect(withBasis.pUp).toBeLessThan(noBasis.pUp);
    expect(withBasis.pUp).toBeGreaterThan(0.5);
  });

  it('t4 tails are less extreme than normal far from the strike', () => {
    const n = fairUp({ ...base, spot: 100_400 });
    const t = fairUp({ ...base, spot: 100_400, tails: 't4' });
    expect(n.pUp).toBeGreaterThan(t.pUp);
    expect(t.pUp).toBeGreaterThan(0.9);
  });
});

describe('impliedSigma', () => {
  const inp = { spot: 100_050, startRef: 100_000, nowSec: 0, closeSec: 300, basisBps: 0, tails: 'normal' as const };

  it('recovers the volatility that produced a price', () => {
    const sigma = annToPerSqrtSec(0.6);
    const p = fairUp({ ...inp, sigmaPerSqrtSec: sigma }).pUp;
    const iv = impliedSigma(inp, p);
    expect(iv).not.toBeNull();
    expect(iv!).toBeCloseTo(sigma, 8);
  });

  it('returns null when no volatility fits (market on the other side of 50%)', () => {
    expect(impliedSigma(inp, 0.4)).toBeNull();
  });
});
