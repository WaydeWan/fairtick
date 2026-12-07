import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TailModel } from '../shared/fairOdds';

// Load .env from the project root if present. Values are never printed.
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // A malformed .env should not crash the server; defaults apply.
  }
}

function str(name: string, fallback = ''): string {
  const v = process.env[name];
  return v == null || v.trim() === '' ? fallback : v.trim();
}

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && process.env[name]?.trim() !== '' ? v : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = str(name).toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes') return true;
  if (v === 'false' || v === '0' || v === 'no') return false;
  return fallback;
}

const jupiterKey = str('JUPITER_API_KEY');
const tails = str('TAIL_MODEL', 't4');

export const config = {
  port: num('PORT', 8787),
  dataDir: resolve(process.cwd(), str('DATA_DIR', 'data')),
  jupiter: {
    baseUrl: str('JUPITER_BASE_URL', 'https://api.jup.ag/prediction/v1'),
    apiKey: jupiterKey,
    /** Documented limits: 0.5 req/s keyless, 1 req/s on the free plan. We stay 10% under. */
    requestsPerSec: jupiterKey ? 0.9 : 0.45,
  },
  priceSource: (str('PRICE_SOURCE', 'coinbase').toLowerCase() === 'pyth' ? 'pyth' : 'coinbase') as 'coinbase' | 'pyth',
  pythApiKey: str('PYTH_API_KEY'),
  openai: {
    apiKey: str('OPENAI_API_KEY'),
    model: str('OPENAI_MODEL', 'gpt-5-mini'),
    baseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, ''),
  },
  tails: (tails === 'normal' ? 'normal' : 't4') as TailModel,
  lagThreshold: num('LAG_THRESHOLD_PP', 8) / 100,
  orderBuilder: bool('ENABLE_ORDER_BUILDER', false),
  solanaRpcUrl: str('SOLANA_RPC_URL', 'https://api.mainnet-beta.solana.com'),
};

export type Config = typeof config;
