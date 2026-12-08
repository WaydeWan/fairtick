// Spawns the MCP server (mcp/server.ts) against a fake Fairtick HTTP server and talks
// newline-delimited JSON-RPC to it over stdio, the way an MCP client would.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { netEdge } from '../shared/fees';
import type { LagSummary, MarketView, SamplePoint, Scorecard, Snapshot } from '../shared/types';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverPath = resolve(root, 'mcp', 'server.ts');
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');

// ---------------------------------------------------------------- canned Fairtick data

const NOW = 1_796_747_940_852; // ms
const NOW_SEC = Math.floor(NOW / 1000);

function market(o: Partial<MarketView> & Pick<MarketView, 'eventId' | 'asset' | 'horizon' | 'closeSec'>): MarketView {
  const pUp = o.fair === undefined ? 0.5 : (o.fair?.pUp ?? null);
  const up = o.up ?? { bid: 0.49, ask: 0.51 };
  const down = o.down ?? { bid: 0.49, ask: 0.51 };
  return {
    title: `${o.asset.toUpperCase()} Up or Down`,
    slug: `${o.asset}-updown-${o.horizon}`,
    beginSec: o.closeSec - (o.horizon === '5m' ? 300 : 900),
    upMarketId: `${o.eventId}-0`,
    downMarketId: `${o.eventId}-1`,
    up,
    down,
    volumeUsd: 0,
    quoteTs: NOW - 200,
    status: 'live',
    result: null,
    rules: 'Resolves Up if the closing 60-second average is above the opening one.',
    spot: 100,
    startRef: 100,
    startRefSource: 'live',
    startRefCoverage: 1,
    sigmaAnn: 0.5,
    fair: null,
    impliedVolAnn: null,
    edgeUp: pUp == null ? null : netEdge(pUp, up.ask),
    edgeDown: pUp == null ? null : netEdge(1 - pUp, down.ask),
    ...o,
  } as MarketView;
}

const fair = (pUp: number) => ({
  pUp,
  phase: 'pre-twap' as const,
  secsLeft: 59,
  expectedEnd: 0,
  distanceBps: 0,
  sdDiffusion: 0,
  sdBasis: 0,
  sd: 0,
  effHorizonSec: 0,
  z: 0,
});

const state: Snapshot = {
  ts: NOW,
  markets: [
    market({
      eventId: 'EV-BTC-5',
      asset: 'btc',
      horizon: '5m',
      closeSec: NOW_SEC + 60,
      startRef: 46351.1953,
      spot: 46428.505,
      fair: fair(0.7785468),
      up: { bid: 0.66, ask: 0.67 },
      down: { bid: 0.33, ask: 0.34 },
    }),
    market({ eventId: 'EV-SOL-5', asset: 'sol', horizon: '5m', closeSec: NOW_SEC - 5, status: 'closed', fair: fair(0.4) }),
    market({ eventId: 'EV-ETH-5', asset: 'eth', horizon: '5m', closeSec: NOW_SEC + 60, startRef: null, fair: null }),
    market({
      eventId: 'EV-BTC-15',
      asset: 'btc',
      horizon: '15m',
      closeSec: NOW_SEC + 360,
      startRef: 46300,
      spot: 46310,
      fair: fair(0.52),
      up: { bid: 0.5, ask: 0.51 },
      down: { bid: 0.49, ask: 0.5 },
    }),
  ],
  feeds: [{ id: 'coinbase', label: 'Coinbase Exchange WebSocket', connected: true, lastTickMs: NOW - 5, ticksLastMin: 2600, error: null }],
  jupiter: { keyed: false, pollIntervalMs: 2223, lastPollMs: NOW - 200, lastPollLatencyMs: 84, requestsLastMin: 27, error: null },
  model: { tails: 't4', priceSource: 'coinbase' },
  features: { orderBuilder: false, assistant: 'builtin' },
};

// 240 one-second samples for BTC 5m, from 299 s left down to 60 s left.
const btcSamples: SamplePoint[] = Array.from({ length: 240 }, (_, k) => ({
  t: (NOW_SEC + 60 - 299 + k) * 1000,
  fair: 0.7,
  upBid: 0.6,
  upAsk: 0.62,
  spot: 46400 + k,
}));

const lag: LagSummary = {
  from: NOW - 2 * 3.6e6,
  to: NOW,
  samples: 265021,
  marketsSeen: 686,
  events: 5335,
  caught: 4726,
  expired: 608,
  medianLagMs: 5206.5,
  p75LagMs: 11120,
  p90LagMs: 20622,
  mispricedShare: 0.4079638972005992,
  histogram: [
    { lo: null as unknown as number, hi: -6, count: 186 },
    { lo: -6, hi: 0, count: 600 },
    { lo: 0, hi: null as unknown as number, count: 3940 },
  ],
  xcorr: [{ lag: 5, corr: 0.0852, n: 260701 }],
  peakLagSec: 5,
  byAsset: [{ asset: 'eth', horizon: '5m', events: 535, medianLagMs: 6205, mispricedShare: 0.417185415740329 }],
  recent: [
    {
      id: 1,
      eventId: 'EV-ETH-5',
      asset: 'eth',
      horizon: '5m',
      t0: NOW - 6000,
      dir: 1,
      size: 0.11,
      fairFrom: 0.6,
      fairTo: 0.71,
      mktFrom: 0.62,
      status: 'caught',
      lagMs: 1122,
      secsLeft: 66,
    },
  ],
  pollIntervalMs: 2223,
};

const score: Scorecard = {
  fromSec: NOW_SEC - 24 * 3600,
  toSec: NOW_SEC,
  resolved: 2688,
  settlement: { checked: 2681, agree: 2619, misses: [{ eventId: 'EV-OLD', asset: 'bnb', horizon: '5m', marginBps: 3.5183, result: 'down' }] },
  rows: [{ horizon: '5m', secsLeft: 240, n: 2013, brierFair: 0.20544533, brierMarket: 0.20872568 }],
  beforeFinalMinute: { n: 12238, brierFair: 0.15460268, brierMarket: 0.15492723 },
  finalMinute: { n: 5224, brierFair: 0.05066609, brierMarket: 0.04448223 },
  afterSharpMoves: { n: 19187, brierFair: 0.21708381, brierMarket: 0.22361118 },
  disagreements: { n: 5522, fairCloser: 3227 },
};

// ---------------------------------------------------------------- fake Fairtick server

const requests: { method: string; url: string }[] = [];
let fake: Server;
let fakeUrl = '';

function startFake(): Promise<void> {
  fake = createServer((req, res) => {
    requests.push({ method: req.method ?? '', url: req.url ?? '' });
    const path = (req.url ?? '').split('?')[0];
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET') return send(405, { error: 'read-only fake' });
    if (path === '/api/state') return send(200, state);
    if (path === '/api/lag/summary') return send(200, lag);
    if (path === '/api/scorecard') return send(200, score);
    const m = /^\/api\/markets\/([^/]+)\/samples$/.exec(path);
    if (m) return send(200, { eventId: decodeURIComponent(m[1]), points: m[1] === 'EV-BTC-5' ? btcSamples : [] });
    send(404, { error: 'not found' });
  });
  return new Promise((ok) =>
    fake.listen(0, '127.0.0.1', () => {
      fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
      ok();
    })
  );
}

/** A port nothing listens on (bound, then released). */
function closedPort(): Promise<number> {
  const s = createServer();
  return new Promise((ok) =>
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => ok(port));
    })
  );
}

// ---------------------------------------------------------------- minimal MCP client

class StdioClient {
  readonly child: ChildProcessWithoutNullStreams;
  readonly received: any[] = [];
  readonly badLines: string[] = [];
  stderr = '';
  private buf = '';
  private nextId = 1;
  private waiting = new Map<number, (msg: any) => void>();

  constructor(baseUrl: string) {
    this.child = spawn(process.execPath, [tsxCli, serverPath], {
      cwd: root,
      env: { ...process.env, FAIRTICK_URL: baseUrl },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => {
      this.buf += chunk;
      let i: number;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        let msg: any;
        try {
          msg = JSON.parse(line);
        } catch {
          this.badLines.push(line);
          continue;
        }
        this.received.push(msg);
        const w = this.waiting.get(msg.id);
        if (w) {
          this.waiting.delete(msg.id);
          w(msg);
        }
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (c: string) => (this.stderr += c));
  }

  request(method: string, params?: unknown): Promise<any> {
    const id = this.nextId++;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`No reply to ${method}. stderr: ${this.stderr}`)), 20_000);
      this.waiting.set(id, (msg) => {
        clearTimeout(timer);
        ok(msg);
      });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })}\n`);
    });
  }

  notify(method: string): void {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<{ isError?: boolean; text: string; summary: string; data: any }> {
    const reply = await this.request('tools/call', { name, arguments: args });
    expect(reply.error).toBeUndefined();
    const { content, isError } = reply.result;
    expect(content).toHaveLength(1);
    expect(content[0].type).toBe('text');
    const text: string = content[0].text;
    const nl = text.indexOf('\n');
    return { isError, text, summary: nl < 0 ? text : text.slice(0, nl), data: nl < 0 ? null : JSON.parse(text.slice(nl + 1)) };
  }

  close(): Promise<number | null> {
    if (this.child.exitCode !== null) return Promise.resolve(this.child.exitCode);
    return new Promise((ok) => {
      const kill = setTimeout(() => this.child.kill(), 5_000);
      this.child.once('exit', (code) => {
        clearTimeout(kill);
        ok(code);
      });
      this.child.stdin.end();
    });
  }
}

// ---------------------------------------------------------------- tests

describe('Fairtick MCP server (stdio)', () => {
  let client: StdioClient;

  beforeAll(async () => {
    await startFake();
    client = new StdioClient(fakeUrl);
  });

  afterAll(async () => {
    await client?.close();
    await new Promise((ok) => fake?.close(ok));
  });

  it('initializes, echoing the client protocol version', async () => {
    const reply = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '0' },
    });
    expect(reply.result.protocolVersion).toBe('2025-03-26');
    expect(reply.result.capabilities).toEqual({ tools: {} });
    expect(reply.result.serverInfo.name).toBe('fairtick');
    client.notify('notifications/initialized'); // must not get a reply

    const bare = await client.request('initialize', {});
    expect(bare.result.protocolVersion).toBe('2025-06-18');
    expect((await client.request('ping')).result).toEqual({});
  }, 30_000);

  it('lists four read-only tools', async () => {
    const reply = await client.request('tools/list');
    const tools = reply.result.tools as any[];
    expect(tools.map((t) => t.name)).toEqual(['list_markets', 'get_market', 'lag_summary', 'scorecard']);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      expect(t.description.length).toBeGreaterThan(40);
      expect(t.annotations.readOnlyHint).toBe(true);
    }
  });

  it('list_markets returns live markets with fair value, quotes and edge after fee', async () => {
    const all = await client.call('list_markets');
    expect(all.isError).toBeUndefined();
    expect(all.data.markets.map((m: any) => m.eventId)).toEqual(['EV-BTC-5', 'EV-ETH-5', 'EV-BTC-15']); // closed SOL market left out
    expect(all.summary).toMatch(/^3 live markets; .*best: BTC 5m Up \+9\.3 pts/);

    const btc = await client.call('list_markets', { asset: 'BTC', horizon: '5m' });
    expect(btc.data.markets).toEqual([
      {
        eventId: 'EV-BTC-5',
        asset: 'btc',
        horizon: '5m',
        secsLeft: 59,
        priceToBeat: 46351.195,
        price: 46428.505,
        moveBps: 16.7,
        fairUp: 0.779,
        upBid: 0.66,
        upAsk: 0.67,
        downBid: 0.33,
        downAsk: 0.34,
        edgeUp: 0.093,
        edgeDown: -0.134,
      },
    ]);
    expect(btc.summary).toContain('BTC 5m, 59 s left');
    expect(btc.summary).toContain('Up looks underpriced');
    expect(btc.summary).toContain("edge after Jupiter's fee: Up +9.3 pts, Down -13.4 pts");

    const bad = await client.call('list_markets', { asset: 'pepe' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('Unknown asset');
  });

  it('get_market finds the current market and downsamples its history to 60 points', async () => {
    const r = await client.call('get_market', { asset: 'btc', horizon: '5m' });
    expect(r.isError).toBeUndefined();
    expect(r.data.market).toMatchObject({ eventId: 'EV-BTC-5', status: 'live', fairUp: 0.779 });
    expect(r.data.samples.columns).toEqual(['secsLeft', 'fairUp', 'upBid', 'upAsk', 'price']);
    expect(r.data.samples.recorded).toBe(240);
    expect(r.data.samples.rows).toHaveLength(60);
    expect(r.data.samples.rows[0]).toEqual([299, 0.7, 0.6, 0.62, 46400]);
    expect(r.data.samples.rows.at(-1)).toEqual([60, 0.7, 0.6, 0.62, 46639]);
    expect(r.data.gapStats).toEqual({ seconds: 240, meanGap: 0.09, meanAbsGap: 0.09, shareOver5pts: 1 });
    expect(r.summary).toContain('5+ pts apart 100.0% of the time');
  });

  it('lag_summary and scorecard pass their parameters through', async () => {
    const l = await client.call('lag_summary', { hours: 2, asset: 'eth' });
    expect(l.data.lagSec).toEqual({ median: 5.2, p75: 11.1, p90: 20.6 });
    expect(l.summary).toContain('median 5.2 s');
    expect(requests.some((q) => q.url === '/api/lag/summary?hours=2&asset=eth')).toBe(true);

    const s = await client.call('scorecard');
    expect(s.summary).toContain('2688 resolved markets');
    expect(s.summary).toContain('before the final minute 0.1546 vs 0.1549');
    expect(s.data.disagreements.fairCloserShare).toBe(0.584);
    expect(requests.some((q) => q.url === '/api/scorecard?hours=24')).toBe(true);
  });

  it('answers protocol errors and never calls anything but read-only GET endpoints', async () => {
    expect((await client.request('resources/list')).error.code).toBe(-32601);
    expect((await client.request('tools/call', { name: 'place_order', arguments: {} })).error.code).toBe(-32602);

    expect(requests.length).toBeGreaterThan(0);
    for (const q of requests) {
      expect(q.method).toBe('GET');
      expect(q.url).toMatch(/^\/api\/(state|markets\/[^/]+\/samples|lag\/summary|scorecard)(\?|$)/);
    }
    // Every stdout line was a JSON-RPC reply to one of our requests: no logs, no reply to the notification.
    expect(client.badLines).toEqual([]);
    expect(client.received.every((m) => m.jsonrpc === '2.0' && typeof m.id === 'number')).toBe(true);
  });

  it('tells the user to start Fairtick when it cannot be reached', async () => {
    const offline = new StdioClient(`http://127.0.0.1:${await closedPort()}`);
    try {
      await offline.request('initialize', { protocolVersion: '2025-06-18' });
      const r = await offline.call('scorecard', { hours: 6 });
      expect(r.isError).toBe(true);
      expect(r.text).toContain('npm run serve');
    } finally {
      expect(await offline.close()).toBe(0);
    }
  }, 30_000);
});
