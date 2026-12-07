import { describe, expect, it } from 'vitest';
import { DEFAULT_LAG_OPTIONS, LagDetector, type LagSink } from '../server/engine/lag';
import type { LagEvent } from '../shared/types';

function harness() {
  const events: (Omit<LagEvent, 'id'> & { id: number })[] = [];
  const sink: LagSink = {
    opened(e) {
      const id = events.length + 1;
      events.push({ ...e, id });
      return id;
    },
    closed(id, status, lagMs) {
      const e = events.find((x) => x.id === id)!;
      e.status = status;
      e.lagMs = lagMs;
    },
  };
  const det = new LagDetector(DEFAULT_LAG_OPTIONS, sink);
  return { det, events };
}

const meta = { asset: 'btc' as const, horizon: '5m' as const, secsLeft: 120 };

describe('LagDetector', () => {
  it('times how long the market takes to cover half of a fair jump', () => {
    const { det, events } = harness();
    // Market quotes every 2 s at 0.50; fair flat at 0.50 then jumps to 0.70 at t=10 s.
    for (let s = 0; s <= 30; s++) {
      const t = s * 1000;
      if (s % 2 === 0) det.onMarket('m', t, s >= 14 ? 0.68 : 0.5);
      det.onFair('m', t, s >= 10 ? 0.7 : 0.5, meta);
    }
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe('caught');
    expect(events[0].dir).toBe(1);
    expect(events[0].size).toBeCloseTo(0.2, 9);
    expect(events[0].t0).toBe(10_000);
    expect(events[0].lagMs).toBe(4000);
  });

  it('measures relative to the market level, not the fair level', () => {
    const { det, events } = harness();
    // Market sits 10 points below fair the whole time; it moves +12 at t=16 s.
    for (let s = 0; s <= 30; s++) {
      const t = s * 1000;
      if (s % 2 === 0) det.onMarket('m', t, s >= 16 ? 0.52 : 0.4);
      det.onFair('m', t, s >= 10 ? 0.7 : 0.5, meta);
    }
    expect(events[0].status).toBe('caught');
    expect(events[0].lagMs).toBe(6000);
  });

  it('records a negative lag when the market moved first', () => {
    const { det, events } = harness();
    for (let s = 0; s <= 30; s++) {
      const t = s * 1000;
      if (s % 2 === 0) det.onMarket('m', t, s >= 8 ? 0.3 : 0.5);
      det.onFair('m', t, s >= 11 ? 0.3 : 0.5, meta);
    }
    expect(events).toHaveLength(1);
    expect(events[0].dir).toBe(-1);
    expect(events[0].lagMs).toBe(8000 - 11_000);
  });

  it('expires moves the market never follows', () => {
    const { det, events } = harness();
    for (let s = 0; s <= 80; s++) {
      const t = s * 1000;
      if (s % 2 === 0) det.onMarket('m', t, 0.5);
      det.onFair('m', t, s >= 10 ? 0.75 : 0.5, meta);
    }
    expect(events[0].status).toBe('expired');
    expect(events[0].lagMs).toBeNull();
  });

  it('ignores small moves', () => {
    const { det, events } = harness();
    for (let s = 0; s <= 30; s++) {
      const t = s * 1000;
      if (s % 2 === 0) det.onMarket('m', t, 0.5);
      det.onFair('m', t, s >= 10 ? 0.55 : 0.5, meta);
    }
    expect(events).toHaveLength(0);
  });

  it('expires an open move when the market closes', () => {
    const { det, events } = harness();
    for (let s = 0; s <= 12; s++) {
      const t = s * 1000;
      if (s % 2 === 0) det.onMarket('m', t, 0.5);
      det.onFair('m', t, s >= 10 ? 0.75 : 0.5, meta);
    }
    det.closeMarket('m', 13_000);
    expect(events[0].status).toBe('expired');
  });
});
