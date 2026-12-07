// Assets that Jupiter Prediction lists as 5- and 15-minute "Up or Down" markets.
// The id is the event's `subcategory` in the Jupiter API.

export type AssetId = 'btc' | 'eth' | 'sol' | 'xrp' | 'doge' | 'bnb' | 'hype';

export interface AssetInfo {
  id: AssetId;
  symbol: string;
  name: string;
  /** Coinbase Exchange product id. */
  coinbase: string;
  /** Pyth price feed id (hex, no 0x). */
  pyth: string;
  /** Prior annualized volatility used until the live estimate warms up. */
  priorAnnVol: number;
  /**
   * Standard deviation (in basis points) of the mismatch between our price feed's
   * 60-second average and the Chainlink TWAP stream that settles the market.
   * Constant offsets cancel (start and end use the same feed), so this only has to
   * cover noise. Wider for thinner books.
   */
  basisBps: number;
  /** Price decimals for display. */
  decimals: number;
}

export const ASSETS: Record<AssetId, AssetInfo> = {
  btc: {
    id: 'btc', symbol: 'BTC', name: 'Bitcoin', coinbase: 'BTC-USD',
    pyth: 'e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
    priorAnnVol: 0.45, basisBps: 0.6, decimals: 2,
  },
  eth: {
    id: 'eth', symbol: 'ETH', name: 'Ethereum', coinbase: 'ETH-USD',
    pyth: 'ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
    priorAnnVol: 0.6, basisBps: 0.8, decimals: 2,
  },
  sol: {
    id: 'sol', symbol: 'SOL', name: 'Solana', coinbase: 'SOL-USD',
    pyth: 'ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
    priorAnnVol: 0.75, basisBps: 1.2, decimals: 3,
  },
  xrp: {
    id: 'xrp', symbol: 'XRP', name: 'XRP', coinbase: 'XRP-USD',
    pyth: 'ec5d399846a9209f3fe5881d70aae9268c94339ff9817e8d18ff19fa05eea1c8',
    priorAnnVol: 0.7, basisBps: 1.5, decimals: 4,
  },
  doge: {
    id: 'doge', symbol: 'DOGE', name: 'Dogecoin', coinbase: 'DOGE-USD',
    pyth: 'dcef50dd0a4cd2dcc17e45df1676dcb336a11a61c69df7a0299b0150c672d25c',
    priorAnnVol: 0.85, basisBps: 2, decimals: 5,
  },
  bnb: {
    id: 'bnb', symbol: 'BNB', name: 'BNB', coinbase: 'BNB-USD',
    pyth: '2f95862b045670cd22bee3114c39763a4a08beeb663b145d283c31d7d1101c4f',
    priorAnnVol: 0.5, basisBps: 1.5, decimals: 2,
  },
  hype: {
    id: 'hype', symbol: 'HYPE', name: 'Hyperliquid', coinbase: 'HYPE-USD',
    pyth: '4279e31cc369bbcc2faf022b382b080e32a8e689ff20fbc530d2a603eb6cd98b',
    priorAnnVol: 0.95, basisBps: 2.5, decimals: 3,
  },
};

export const ASSET_IDS = Object.keys(ASSETS) as AssetId[];

export function isAssetId(x: string): x is AssetId {
  return Object.prototype.hasOwnProperty.call(ASSETS, x);
}

/** Seconds in a 365-day year, used to convert per-second volatility to annualized. */
export const SECONDS_PER_YEAR = 365 * 24 * 3600;

export function annToPerSqrtSec(annVol: number): number {
  return annVol / Math.sqrt(SECONDS_PER_YEAR);
}

export function perSqrtSecToAnn(sigma: number): number {
  return sigma * Math.sqrt(SECONDS_PER_YEAR);
}
