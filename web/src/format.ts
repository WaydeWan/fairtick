import { ASSETS, type AssetId } from '../../shared/assets';

export const pct = (p: number | null | undefined, d = 1) => (p == null || !Number.isFinite(p) ? '–' : `${(p * 100).toFixed(d)}%`);

/** Contract price in cents: 0.57 -> "57¢", 0.995 -> "99.5¢". */
export const cents = (x: number | null | undefined) => {
  if (x == null || !Number.isFinite(x)) return '–';
  const c = x * 100;
  return Math.abs(c - Math.round(c)) < 0.05 ? `${Math.round(c)}¢` : `${c.toFixed(1)}¢`;
};

/** Edge in probability points: 0.045 -> "+4.5 pts". */
export const pts = (x: number | null | undefined, d = 1) =>
  x == null || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)} pts`;

export const usd = (x: number | null | undefined, d = 2) =>
  x == null || !Number.isFinite(x) ? '–' : `$${x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;

export const price = (asset: AssetId, x: number | null | undefined) => usd(x, ASSETS[asset].decimals);

export const bps = (x: number | null | undefined, d = 1) =>
  x == null || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)} bps`;

export const countdown = (secs: number) => {
  if (!Number.isFinite(secs)) return '–';
  if (secs <= 0) return '0:00';
  const s = Math.floor(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const seconds = (ms: number | null | undefined, d = 1) => {
  if (ms == null || !Number.isFinite(ms)) return '–';
  const s = (ms / 1000).toFixed(d);
  return `${Number(s) === 0 ? (0).toFixed(d) : s} s`; // no "-0.0 s"
};

export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'America/Los_Angeles' });

export const clockShort = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Los_Angeles' });

export const windowLabel = (beginSec: number, closeSec: number) => `${clockShort(beginSec * 1000)}–${clockShort(closeSec * 1000)} PT`;

export const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(0)}K` : n.toLocaleString('en-US'));
