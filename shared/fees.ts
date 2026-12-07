// Jupiter Prediction trading fee estimate.
//
// Jupiter documents fees only as a table (price, 1 contract, 100 contracts) and says
// fees are rounded up to the cent. Every row of that table matches
//   fee = roundUpToCent(0.07 * contracts * price * (1 - price)),
// so we use that as the estimate. The real fee comes back from POST /orders as
// estimatedTotalFeeUsd; paper fills use this estimate.

export const FEE_RATE = 0.07;

/** Round a USD amount up to the next cent without floating-point surprises. */
export function ceilToCent(usd: number): number {
  const micro = Math.round(usd * 1e6);
  return Math.ceil(micro / 1e4) / 100;
}

export function feeUsd(contracts: number, price: number): number {
  if (contracts <= 0 || price <= 0 || price >= 1) return 0;
  return ceilToCent(FEE_RATE * contracts * price * (1 - price));
}

/** Unrounded fee per contract, used for edge math. */
export function feePerContract(price: number): number {
  if (price <= 0 || price >= 1) return 0;
  return FEE_RATE * price * (1 - price);
}

/**
 * Expected value per contract of buying at `ask` when the fair probability is `fair`,
 * after the fee: fair - ask - fee. In probability points (0.05 = 5 points).
 */
export function netEdge(fair: number, ask: number | null): number | null {
  if (ask == null || !(ask > 0 && ask < 1)) return null;
  return fair - ask - feePerContract(ask);
}

export interface BudgetFill {
  contracts: number;
  costUsd: number;
  feeUsd: number;
  totalUsd: number;
}

/**
 * Most contracts (in 0.01 steps, as Jupiter floors fills) that a budget buys at a
 * single price, fee included.
 */
export function contractsForBudget(budgetUsd: number, price: number): BudgetFill {
  if (!(price > 0 && price < 1) || budgetUsd <= 0) return { contracts: 0, costUsd: 0, feeUsd: 0, totalUsd: 0 };
  let c = Math.floor((budgetUsd / (price + feePerContract(price))) * 100) / 100;
  while (c > 0) {
    const cost = round2(c * price);
    const fee = feeUsd(c, price);
    if (cost + fee <= budgetUsd + 1e-9) return { contracts: c, costUsd: cost, feeUsd: fee, totalUsd: round2(cost + fee) };
    c = Math.round((c - 0.01) * 100) / 100;
  }
  return { contracts: 0, costUsd: 0, feeUsd: 0, totalUsd: 0 };
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface BookFill extends BudgetFill {
  avgPrice: number;
  levelsUsed: number;
  /** True when the visible book ran out before the budget was spent. */
  partial: boolean;
}

/**
 * Walk ask levels (ascending price) with a USD budget. The fee is charged on the
 * whole fill at the average price, which matches the published table for single-price
 * fills and is a close estimate otherwise.
 */
export function walkBook(budgetUsd: number, asks: BookLevel[], maxPrice = 1): BookFill {
  let contracts = 0;
  let cost = 0;
  let levelsUsed = 0;
  const sorted = [...asks].filter((l) => l.size > 0 && l.price > 0 && l.price < 1).sort((a, b) => a.price - b.price);
  for (const lvl of sorted) {
    if (lvl.price > maxPrice + 1e-12) break;
    // Leave room for the fee at this level's price.
    const room = budgetUsd - cost - estimateFee(contracts, cost);
    if (room <= 0) break;
    const perContract = lvl.price + feePerContract(lvl.price);
    const take = Math.min(lvl.size, Math.floor((room / perContract) * 100) / 100);
    if (take <= 0) break;
    contracts = round2(contracts + take);
    cost += take * lvl.price;
    levelsUsed++;
    if (take < lvl.size) break;
  }
  // Trim until fee-inclusive total fits.
  while (contracts > 0) {
    const avg = cost / contracts;
    const fee = feeUsd(contracts, avg);
    if (round2(cost) + fee <= budgetUsd + 1e-9) break;
    contracts = round2(contracts - 0.01);
    cost -= 0.01 * (sorted[Math.max(0, levelsUsed - 1)]?.price ?? 0);
  }
  if (contracts <= 0) return { contracts: 0, costUsd: 0, feeUsd: 0, totalUsd: 0, avgPrice: 0, levelsUsed: 0, partial: true };
  const avgPrice = cost / contracts;
  const fee = feeUsd(contracts, avgPrice);
  const costUsd = round2(cost);
  // Partial when the visible book (up to maxPrice) ran out with budget left over.
  const partial = budgetUsd - (costUsd + fee) >= 0.05;
  return { contracts, costUsd, feeUsd: fee, totalUsd: round2(costUsd + fee), avgPrice, levelsUsed, partial };
}

function estimateFee(contracts: number, cost: number): number {
  if (contracts <= 0) return 0;
  return feeUsd(contracts, cost / contracts);
}

export function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
