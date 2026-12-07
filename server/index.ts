import { config, secretSource } from './config';
import { PriceBook } from './feeds/priceBook';
import { createPriceSource } from './feeds/registry';
import { createApp } from './http/app';
import { JupiterClient } from './jupiter/client';
import { LagDetector, DEFAULT_LAG_OPTIONS } from './engine/lag';
import { LiveEngine } from './engine/live';
import { PaperTrader } from './engine/paper';
import { log } from './log';
import { Store } from './store/db';
import type { LagEvent } from '../shared/types';

const store = new Store(config.dataDir);
const jup = new JupiterClient(config.jupiter.baseUrl, config.jupiter.apiKey, config.jupiter.requestsPerSec);
const source = createPriceSource(config.priceSource, { pythApiKey: config.pythApiKey });
const book = new PriceBook();

let broadcast: (event: string, data: unknown) => void = () => {};

const lag = new LagDetector(
  { ...DEFAULT_LAG_OPTIONS, threshold: config.lagThreshold },
  {
    opened(e) {
      return store.insertLag(e);
    },
    closed(id: number, status: LagEvent['status'], lagMs: number | null) {
      store.updateLag(id, status, lagMs);
      broadcast('lag', { id, status, lagMs });
    },
  }
);

const engine = new LiveEngine(config, jup, source, book, store, lag);
const paper = new PaperTrader(store, jup, (fill) => broadcast('fill', fill));

engine.on('poll', (markets, now) => paper.evaluate(markets, now));
engine.on('resolved', (eventId: string, result) => {
  const settled = paper.settle(eventId, result);
  for (const f of settled) broadcast('fill', f);
});

const { app, broadcast: b } = createApp({ cfg: config, engine, store, paper, jup });
broadcast = b;

engine.start();

const server = app.listen(config.port, '127.0.0.1', () => {
  log.info(`Fairtick server on http://127.0.0.1:${config.port}`);
  log.info(
    `price source: ${source.id}; Jupiter ${
      config.jupiter.apiKey ? `with API key (from ${secretSource('JUPITER_API_KEY')})` : 'keyless'
    } (one request every ${jup.intervalMs} ms); assistant: ${
      config.openai.apiKey ? `OpenAI (${config.openai.model}, key from ${secretSource('OPENAI_API_KEY')})` : 'built-in'
    }; order builder: ${config.orderBuilder ? 'ON (unsigned transactions only)' : 'off'}`
  );
});

function shutdown() {
  log.info('shutting down');
  engine.stop();
  server.close();
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
