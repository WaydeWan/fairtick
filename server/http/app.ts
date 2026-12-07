import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type Request, type Response } from 'express';
import { isAssetId } from '../../shared/assets';
import type { Horizon, LagSummary, PaperFill, PositionView, Rule, SamplePoint } from '../../shared/types';
import { answer, assistantProvider } from '../assistant/assistant';
import type { Config } from '../config';
import type { LiveEngine } from '../engine/live';
import { computeLagSummary } from '../engine/lagStats';
import { computeScorecard, type Scorecard } from '../engine/scorecard';
import type { PaperTrader } from '../engine/paper';
import { JupiterError, type JupiterClient } from '../jupiter/client';
import { log } from '../log';
import type { Store } from '../store/db';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface AppDeps {
  cfg: Config;
  engine: LiveEngine;
  store: Store;
  paper: PaperTrader;
  jup: JupiterClient;
}

export function createApp({ cfg, engine, store, paper, jup }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // ---- live state
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, counts: store.counts() });
  });

  app.get('/api/state', (_req, res) => {
    res.json(engine.snapshot());
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      orderBuilder: cfg.orderBuilder,
      assistant:
        assistantProvider(cfg) === 'openai' ? { provider: 'openai', model: cfg.openai.model } : { provider: 'builtin', model: null },
      jupiterKeyed: Boolean(cfg.jupiter.apiKey),
      priceSource: cfg.priceSource,
      tails: cfg.tails,
      lagThreshold: cfg.lagThreshold,
      solanaRpcUrl: cfg.solanaRpcUrl,
    });
  });

  // Server-sent events: a snapshot every second plus fills, lag events and resolutions.
  const clients = new Set<Response>();
  app.get('/api/stream', (req: Request, res: Response) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(`event: snapshot\ndata: ${JSON.stringify(engine.snapshot())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
  });
  const broadcast = (event: string, data: unknown) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(msg);
  };
  engine.on('snapshot', (s) => broadcast('snapshot', s));

  // ---- history for one market
  app.get('/api/markets/:eventId/samples', (req, res) => {
    const rows = store.samplesFor(String(req.params.eventId));
    const points: SamplePoint[] = rows.map((r) => ({ t: r.t, fair: r.fair, upBid: r.up_bid, upAsk: r.up_ask, spot: r.spot }));
    res.json({ eventId: req.params.eventId, points });
  });

  // ---- lag statistics (cached briefly; the sample scan is the expensive part)
  const lagCache = new Map<string, { at: number; value: LagSummary }>();
  app.get('/api/lag/summary', (req, res) => {
    const hours = Math.min(72, Math.max(0.25, Number(req.query.hours ?? 6) || 6));
    const asset = typeof req.query.asset === 'string' && isAssetId(req.query.asset) ? req.query.asset : undefined;
    const horizon = req.query.horizon === '5m' || req.query.horizon === '15m' ? (req.query.horizon as Horizon) : undefined;
    const key = `${hours}|${asset ?? ''}|${horizon ?? ''}`;
    const hit = lagCache.get(key);
    if (hit && Date.now() - hit.at < 20_000) return void res.json(hit.value);
    const toMs = Date.now();
    const value = computeLagSummary(store, { fromMs: toMs - hours * 3.6e6, toMs, asset, horizon, pollIntervalMs: jup.intervalMs });
    lagCache.set(key, { at: Date.now(), value });
    res.json(value);
  });

  // ---- scorecard: fair value vs market price on resolved markets
  const scoreCache = new Map<number, { at: number; value: Scorecard }>();
  const scorecard = (hours: number): Scorecard => {
    const hit = scoreCache.get(hours);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    const now = Math.floor(Date.now() / 1000);
    const value = computeScorecard(store.db, now - hours * 3600, now);
    scoreCache.set(hours, { at: Date.now(), value });
    return value;
  };
  app.get('/api/scorecard', (req, res) => {
    res.json(scorecard(Math.min(72, Math.max(1, Number(req.query.hours ?? 24) || 24))));
  });

  // ---- rules and paper fills
  app.get('/api/rules', (_req, res) => {
    res.json(paper.listRules());
  });
  app.post('/api/rules', (req, res) => {
    const out = paper.addRule(req.body as Partial<Rule>);
    if ('error' in out) return void res.status(400).json(out);
    res.status(201).json(out);
  });
  app.patch('/api/rules/:id', (req, res) => {
    const out = paper.updateRule(String(req.params.id), req.body as Partial<Rule>);
    if ('error' in out) return void res.status(400).json(out);
    res.json(out);
  });
  app.delete('/api/rules/:id', (req, res) => {
    paper.deleteRule(String(req.params.id));
    res.status(204).end();
  });
  app.get('/api/fills', (_req, res) => {
    res.json(store.listFills(500));
  });

  // ---- wallet positions (read-only)
  app.get('/api/positions', async (req, res) => {
    const owner = String(req.query.owner ?? '');
    if (!BASE58.test(owner)) return void res.status(400).json({ error: 'Not a valid Solana address.' });
    try {
      const json: any = await jup.positions(owner);
      const views: PositionView[] = (Array.isArray(json?.data) ? json.data : []).map((p: any) => positionView(p, engine));
      res.json({ owner, positions: views });
    } catch (e) {
      res.status(502).json({ error: errText(e) });
    }
  });

  // ---- assistant
  app.post('/api/assistant', async (req, res) => {
    const question = String(req.body?.question ?? '').trim().slice(0, 600);
    if (!question) return void res.status(400).json({ error: 'Ask a question.' });
    const eventId = req.body?.eventId ? String(req.body.eventId) : null;
    const m = eventId ? engine.markets.get(eventId) : null;
    const toMs = Date.now();
    const lag = computeLagSummary(store, { fromMs: toMs - 6 * 3.6e6, toMs, pollIntervalMs: jup.intervalMs });
    const fills = store.listFills(1000);
    const reply = await answer(cfg, question, {
      market: m ? engine.view(m) : null,
      live: [...engine.markets.values()].filter((x) => x.status === 'live').map((x) => engine.view(x)),
      lag,
      paperFills: fills.length,
      activeRules: paper.listRules().filter((r) => r.enabled).length,
      score: scorecard(24),
    });
    res.json(reply);
  });

  // ---- live order builder (off unless ENABLE_ORDER_BUILDER=true). Returns an UNSIGNED
  // transaction for the user's own wallet to review and sign. Nothing is signed or sent here.
  app.post('/api/orders/unsigned', async (req, res) => {
    if (!cfg.orderBuilder) return void res.status(403).json({ error: 'The live order builder is disabled (ENABLE_ORDER_BUILDER=false).' });
    const owner = String(req.body?.owner ?? '');
    const eventId = String(req.body?.eventId ?? '');
    const side = req.body?.side === 'down' ? 'down' : 'up';
    const sizeUsd = Number(req.body?.sizeUsd);
    if (!BASE58.test(owner)) return void res.status(400).json({ error: 'Connect a wallet first.' });
    if (!(sizeUsd >= 5 && sizeUsd <= 1000)) return void res.status(400).json({ error: 'Size must be between $5 and $1,000.' });
    const m = engine.markets.get(eventId);
    if (!m || m.status !== 'live') return void res.status(404).json({ error: 'Market is not live.' });
    try {
      const out: any = await jup.createUnsignedBuy({
        ownerPubkey: owner,
        marketId: side === 'up' ? m.upMarketId : m.downMarketId,
        isYes: true,
        depositAmount: String(Math.round(sizeUsd * 1e6)),
        depositMint: USDC_MINT,
      });
      res.json({
        transaction: out?.transaction ?? null,
        order: out?.order ?? null,
        execution: out?.execution ?? null,
      });
    } catch (e) {
      const status = e instanceof JupiterError ? e.status : 502;
      res.status(status >= 400 && status < 600 ? status : 502).json({ error: errText(e), code: e instanceof JupiterError ? e.code : null });
    }
  });

  // ---- built web app
  const dist = resolve(process.cwd(), 'web', 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    const index = resolve(dist, 'index.html');
    if (existsSync(index)) return void res.sendFile(index);
    res
      .status(404)
      .type('text/plain')
      .send('The web app is not built yet. Run "npm run build" (then reload), or use "npm run dev" and open http://127.0.0.1:5173.');
  });

  app.use((err: unknown, _req: Request, res: Response, _next: unknown) => {
    log.error('request failed', err);
    res.status(500).json({ error: 'Internal error' });
  });

  return { app, broadcast };
}

function errText(e: unknown): string {
  if (e instanceof JupiterError) {
    if (e.code === 'unsupported_region') return 'Jupiter does not accept buy orders from this region.';
    return `Jupiter: ${e.message}`;
  }
  return e instanceof Error ? e.message : String(e);
}

const micro = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n / 1e6 : null;
};

function positionView(p: any, engine: LiveEngine): PositionView {
  const marketId = String(p.marketId ?? '');
  let fair: number | null = null;
  let eventId: string | null = p.eventId ? String(p.eventId) : null;
  for (const m of engine.markets.values()) {
    if (!m.fair) continue;
    if (m.upMarketId === marketId) fair = p.isYes ? m.fair.pUp : 1 - m.fair.pUp;
    else if (m.downMarketId === marketId) fair = p.isYes ? 1 - m.fair.pUp : m.fair.pUp;
    else continue;
    eventId = m.eventId;
    break;
  }
  const outcomeTitle = String(p.marketMetadata?.title ?? p.marketMetadata?.outcome ?? '');
  return {
    pubkey: String(p.pubkey ?? ''),
    marketId,
    eventId,
    title: String(p.eventMetadata?.title ?? p.marketMetadata?.title ?? marketId),
    outcome: `${outcomeTitle || 'Yes'}${p.isYes ? '' : ' (No)'}`,
    isYes: Boolean(p.isYes),
    contracts: Number(p.contractsDecimal ?? p.contracts ?? 0),
    avgPriceUsd: micro(p.avgPriceUsd),
    markPriceUsd: micro(p.markPriceUsd),
    valueUsd: micro(p.valueUsd),
    claimable: Boolean(p.claimable),
    fair,
    closeTime: p.marketMetadata?.closeTime ? String(p.marketMetadata.closeTime) : p.settlementDate ? String(p.settlementDate) : null,
  };
}

export type Broadcast = (event: string, data: unknown) => void;
export type { PaperFill };
