import type { PriceSource } from './types';
import { CoinbaseSource } from './coinbase';
import { PythSource } from './pyth';

/**
 * Pick the model's price source. To add another (for example a CoinGecko WebSocket
 * source), implement PriceSource and add a case here.
 */
export function createPriceSource(name: 'coinbase' | 'pyth', opts: { pythApiKey: string }): PriceSource {
  switch (name) {
    case 'pyth':
      return new PythSource(opts.pythApiKey);
    case 'coinbase':
    default:
      return new CoinbaseSource();
  }
}
