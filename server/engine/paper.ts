// Conditional rules and simulated (paper) fills. Nothing here places a real order.
import { randomUUID } from 'node:crypto';
import { contractsForBudget, netEdge, round2, walkBook, type BookLevel } from '../../shared/fees';
import type { PaperFill, Rule, Side } from '../../shared/types';
import type { JupiterClient } from '../jupiter/client';
import { log } from '../log';
import type { Store } from '../store/db';
import type { MarketState } from './live';

export const MIN_ORDER_USD = 5;

export function validateRule(input: Partial<Rule>): { rule?: Omit<Rule, 'id' | 'createdAt'>; error?: string } {
  const num = (v: unknown, d: number) => (v === undefined || v === null || v === '' ? d : Number(v));
  const sizeUsd = num(input.sizeUsd, 10);
  const minEdge = num(input.minEdge, 0.05);
  const maxPrice = num(input.maxPrice, 0.9);
  // Default 60: in the final minute the market can see the oracle's running average better than Fairtick.
  const minSecsLeft = num(input.minSecsLeft, 60);
  const maxSecsLeft = num(input.maxSecsLeft, 900);
  if (!Number.isFinite(sizeUsd) || sizeUsd < MIN_ORDER_USD) return { error: `Size must be at least $${MIN_ORDER_USD} (Jupiter's minimum order).` };
  if (sizeUsd > 10_000) return { error: 'Size is capped at $10,000 for paper rules.' };
  if (!Number.isFinite(minEdge) || minEdge < 0 || minEdge > 0.5) return { error: 'Minimum edge must be between 0 and 50 points.' };
  if (!Number.isFinite(maxPrice) || maxPrice <= 0.01 || maxPrice >= 1) return { error: 'Max price must be between $0.02 and $0.99.' };
  if (!(minSecsLeft >= 0) || !(maxSecsLeft > minSecsLeft)) return { error: 'Time window is invalid.' };
  const side = input.side === 'up' || input.side === 'down' ? input.side : 'either';
  const assets = Array.isArray(input.assets) ? input.assets.filter((a) => typeof a === 'string') : [];
  const horizons = Array.isArray(input.horizons) ? input.horizons.filter((h) => h === '5m' || h === '15m') : [];
  const name = String(input.name ?? '').trim().slice(0, 80) || defaultName(side, minEdge, maxPrice);
  return {
    rule: {
      name,
      enabled: input.enabled !== false,
      assets: assets as Rule['assets'],
      horizons,
      side,
      minEdge,
      maxPrice,
      sizeUsd: round2(sizeUsd),
      minSecsLeft,
      maxSecsLeft,
    },
  };
}

function defaultName(side: string, minEdge: number, maxPrice: number): string {
  const s = side === 'either' ? 'Up or Down' : side === 'up' ? 'Up' : 'Down';
  return `Buy ${s} when edge ≥ ${Math.round(minEdge * 100)} pts and price ≤ $${maxPrice.toFixed(2)}`;
}

/** Jupiter's book lists bids for Yes and for No; buying Yes takes the No bids at 1 - price. */
export function asksFromOrderbook(ob: any): BookLevel[] {
  const levels: BookLevel[] = [];
  const noDollars: any[] = Array.isArray(ob?.no_dollars) ? ob.no_dollars : [];
  if (noDollars.length) {
    for (const [p, q] of noDollars) {
      const price = 1 - Number(p);
      const size = Number(q);
      if (price > 0 && price < 1 && size > 0) levels.push({ price: Math.round(price * 1e4) / 1e4, size });
    }
  } else {
    for (const [c, q] of Array.isArray(ob?.no) ? ob.no : []) {
      const price = (100 - Number(c)) / 100;
      const size = Number(q);
      if (price > 0 && price < 1 && size > 0) levels.push({ price, size });
    }
  }
  return levels.sort((a, b) => a.price - b.price);
}

export class PaperTrader {
  private rules: Rule[];
  private inflight = new Set<string>();

  constructor(
    private readonly store: Store,
    private readonly jup: JupiterClient,
    private readonly onFill: (f: PaperFill) => void
  ) {
    this.rules = store.listRules();
  }

  listRules(): Rule[] {
    return this.rules;
  }

  addRule(input: Partial<Rule>): Rule | { error: string } {
    const v = validateRule(input);
    if (!v.rule) return { error: v.error ?? 'Invalid rule' };
    const rule: Rule = { ...v.rule, id: randomUUID(), createdAt: Date.now() };
    this.store.saveRule(rule);
    this.rules = this.store.listRules();
    return rule;
  }

  updateRule(id: string, patch: Partial<Rule>): Rule | { error: string } {
    const cur = this.rules.find((r) => r.id === id);
    if (!cur) return { error: 'Rule not found' };
    const v = validateRule({ ...cur, ...patch });
    if (!v.rule) return { error: v.error ?? 'Invalid rule' };
    const rule: Rule = { ...v.rule, id, createdAt: cur.createdAt };
    this.store.saveRule(rule);
    this.rules = this.store.listRules();
    return rule;
  }

  deleteRule(id: string): void {
    this.store.deleteRule(id);
    this.rules = this.store.listRules();
  }

  /** Check every enabled rule against fresh market quotes. */
  evaluate(markets: MarketState[], nowMs: number): void {
    for (const rule of this.rules) {
      if (!rule.enabled) continue;
      for (const m of markets) {
        if (!m.fair || m.fairTs == null || nowMs - m.fairTs > 3000) continue;
        if (m.quoteTs == null || nowMs - m.quoteTs > 8000) continue;
        if (rule.assets.length && !rule.assets.includes(m.asset)) continue;
        if (rule.horizons.length && !rule.horizons.includes(m.horizon)) continue;
        const secsLeft = m.closeSec - nowMs / 1000;
        if (secsLeft < rule.minSecsLeft || secsLeft > rule.maxSecsLeft) continue;
        const key = `${rule.id}:${m.eventId}`;
        if (this.inflight.has(key) || this.store.hasFill(rule.id, m.eventId)) continue;
        const pick = bestSide(rule, m);
        if (!pick) continue;
        this.inflight.add(key);
        void this.fill(rule, m, pick.side, pick.ask).finally(() => this.inflight.delete(key));
      }
    }
  }

  private async fill(rule: Rule, m: MarketState, side: Side, topAsk: number): Promise<void> {
    const marketId = side === 'up' ? m.upMarketId : m.downMarketId;
    let price = topAsk;
    let contracts = 0;
    let costUsd = 0;
    let feeUsd = 0;
    let totalUsd = 0;
    let fillModel: PaperFill['fillModel'] = 'top';
    try {
      const ob = await this.jup.orderbook(marketId);
      const walked = walkBook(rule.sizeUsd, asksFromOrderbook(ob), rule.maxPrice);
      if (walked.contracts > 0) {
        ({ contracts, costUsd, feeUsd, totalUsd } = walked);
        price = walked.avgPrice;
        fillModel = 'book';
      }
    } catch (e) {
      log.warn('orderbook fetch failed; using top of book', e instanceof Error ? e.message : e);
    }
    if (fillModel === 'top') {
      const f = contractsForBudget(rule.sizeUsd, topAsk);
      ({ contracts, costUsd, feeUsd, totalUsd } = f);
    }
    if (contracts <= 0 || !m.fair) return;
    // Re-check the edge at the fill price with the latest fair value (it may have moved
    // while the book was fetched). No fill if the edge is gone.
    const fair = side === 'up' ? m.fair.pUp : 1 - m.fair.pUp;
    const edge = netEdge(fair, price);
    if (edge == null || edge < rule.minEdge) return;
    const now = Date.now();
    const fill: PaperFill = {
      id: randomUUID(),
      ruleId: rule.id,
      ruleName: rule.name,
      eventId: m.eventId,
      marketId,
      asset: m.asset,
      horizon: m.horizon,
      title: m.title,
      side,
      ts: now,
      secsLeft: Math.round(m.closeSec - now / 1000),
      price: Math.round(price * 1e4) / 1e4,
      contracts,
      costUsd,
      feeUsd,
      totalUsd,
      fillModel,
      fairAtFill: Math.round(fair * 1e4) / 1e4,
      edgeAtFill: Math.round(edge * 1e4) / 1e4,
      result: null,
      payoutUsd: null,
    };
    this.store.saveFill(fill);
    this.onFill(fill);
    log.info(`paper fill: ${m.asset} ${m.horizon} ${side} ${contracts} @ ${fill.price} (edge ${(edge * 100).toFixed(1)} pts)`);
  }

  /** Record the market outcome on its paper fills. */
  settle(eventId: string, result: Side): PaperFill[] {
    const out: PaperFill[] = [];
    for (const f of this.store.fillsForEvent(eventId)) {
      if (f.result) continue;
      f.result = result;
      f.payoutUsd = f.side === result ? round2(f.contracts) : 0;
      this.store.saveFill(f);
      out.push(f);
    }
    return out;
  }
}

export function bestSide(rule: Rule, m: MarketState): { side: Side; ask: number; edge: number } | null {
  if (!m.fair) return null;
  const sides: Side[] = rule.side === 'either' ? ['up', 'down'] : [rule.side];
  let best: { side: Side; ask: number; edge: number } | null = null;
  for (const side of sides) {
    const ask = side === 'up' ? m.up.ask : m.down.ask;
    if (ask == null || ask > rule.maxPrice) continue;
    const fair = side === 'up' ? m.fair.pUp : 1 - m.fair.pUp;
    const edge = netEdge(fair, ask);
    if (edge == null || edge < rule.minEdge) continue;
    if (!best || edge > best.edge) best = { side, ask, edge };
  }
  return best;
}
