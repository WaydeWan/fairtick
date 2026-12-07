import { describe, expect, it } from 'vitest';
import { ceilToCent, contractsForBudget, feeUsd, netEdge, walkBook } from '../shared/fees';

// Jupiter's published fee table: price, fee for 1 contract, fee for 100 contracts.
const TABLE: [number, number, number][] = [
  [0.01, 0.01, 0.07],
  [0.05, 0.01, 0.34],
  [0.1, 0.01, 0.63],
  [0.15, 0.01, 0.9],
  [0.2, 0.02, 1.12],
  [0.25, 0.02, 1.32],
  [0.3, 0.02, 1.47],
  [0.35, 0.02, 1.6],
  [0.4, 0.02, 1.68],
];

describe('fee estimate', () => {
  it.each(TABLE)('price %s matches the published table', (price, one, hundred) => {
    expect(feeUsd(1, price)).toBeCloseTo(one, 9);
    expect(feeUsd(100, price)).toBeCloseTo(hundred, 9);
  });

  it('rounds up to the cent without float noise', () => {
    expect(ceilToCent(1.12)).toBe(1.12);
    expect(ceilToCent(1.3125)).toBe(1.32);
    expect(ceilToCent(0.0001)).toBe(0.01);
  });

  it('is symmetric around 50 cents', () => {
    expect(feeUsd(100, 0.3)).toBe(feeUsd(100, 0.7));
  });
});

describe('netEdge', () => {
  it('subtracts price and fee from the fair probability', () => {
    // fair 0.60, ask 0.50: 0.60 - 0.50 - 0.07*0.25 = 0.0825
    expect(netEdge(0.6, 0.5)).toBeCloseTo(0.0825, 9);
  });
  it('is null without an ask', () => {
    expect(netEdge(0.6, null)).toBeNull();
  });
});

describe('contractsForBudget', () => {
  it('never spends more than the budget, fee included', () => {
    for (const price of [0.03, 0.25, 0.5, 0.77, 0.97]) {
      for (const budget of [5, 10, 37.5, 100]) {
        const f = contractsForBudget(budget, price);
        expect(f.totalUsd).toBeLessThanOrEqual(budget + 1e-9);
        // One more cent of contracts would not fit.
        const more = Math.round((f.contracts + 0.01) * 100) / 100;
        expect(Math.round(more * price * 100) / 100 + feeUsd(more, price)).toBeGreaterThan(budget - 1e-9);
      }
    }
  });

  it('buys about budget / (price + fee per contract) contracts', () => {
    // 10 / (0.5 + 0.07 * 0.25) = 19.32
    const f = contractsForBudget(10, 0.5);
    expect(f.contracts).toBeCloseTo(19.32, 2);
    expect(f.totalUsd).toBeLessThanOrEqual(10);
  });
});

describe('walkBook', () => {
  it('fills at a single level like contractsForBudget', () => {
    const f = walkBook(10, [{ price: 0.5, size: 1000 }]);
    const g = contractsForBudget(10, 0.5);
    expect(f.contracts).toBeCloseTo(g.contracts, 2);
    expect(f.partial).toBe(false);
  });

  it('walks up the book and stops at the price limit', () => {
    const asks = [
      { price: 0.52, size: 5 },
      { price: 0.5, size: 5 },
      { price: 0.6, size: 1000 },
    ];
    const f = walkBook(20, asks, 0.55);
    expect(f.contracts).toBeCloseTo(10, 2);
    expect(f.avgPrice).toBeCloseTo(0.51, 6);
    expect(f.levelsUsed).toBe(2);
    expect(f.partial).toBe(true);
    expect(f.totalUsd).toBeLessThanOrEqual(20);
  });

  it('keeps the fee-inclusive total within budget across levels', () => {
    const asks = Array.from({ length: 20 }, (_, i) => ({ price: 0.4 + i * 0.01, size: 3.37 }));
    for (const budget of [5, 12.34, 25]) {
      const f = walkBook(budget, asks);
      expect(f.totalUsd).toBeLessThanOrEqual(budget + 1e-9);
      expect(f.contracts).toBeGreaterThan(0);
    }
  });
});
