// Fairtick fair odds: helpers shared by the popup and the Jupiter badge.
// Formatting matches the Fairtick web app (web/src/format.ts).
(() => {
  /** In the final minute the market can see the oracle's running average; Fairtick's edge there is not reliable. */
  const FINAL_MINUTE = 60;

  const SYMBOLS = { btc: 'BTC', eth: 'ETH', sol: 'SOL', xrp: 'XRP', doge: 'DOGE', bnb: 'BNB', hype: 'HYPE' };
  const symbol = (asset) => SYMBOLS[asset] || String(asset || '?').toUpperCase();

  const ok = (x) => typeof x === 'number' && Number.isFinite(x);

  const pct = (p, d = 1) => (ok(p) ? `${(p * 100).toFixed(d)}%` : '–');

  /** 0.57 -> "57¢", 0.995 -> "99.5¢". */
  const cents = (x) => {
    if (!ok(x)) return '–';
    const c = x * 100;
    return Math.abs(c - Math.round(c)) < 0.05 ? `${Math.round(c)}¢` : `${c.toFixed(1)}¢`;
  };

  /** 0.045 -> "+4.5 pts". */
  const pts = (x, d = 1) => (ok(x) ? `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)} pts` : '–');

  const countdown = (secs) => {
    if (!ok(secs)) return '–';
    if (secs <= 0) return '0:00';
    const s = Math.floor(secs);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  /** Server time now (seconds), from the snapshot's clock plus local time elapsed since it arrived. */
  const serverNow = (state) => (state.ts + (Date.now() - (state.receivedAt || Date.now()))) / 1000;

  /** The side with the larger edge after the fee, or null when neither side has an ask. */
  const betterSide = (m) => {
    const up = ok(m.edgeUp) ? m.edgeUp : null;
    const down = ok(m.edgeDown) ? m.edgeDown : null;
    if (up == null && down == null) return null;
    if (down == null || (up != null && up >= down)) return { side: 'Up', edge: up };
    return { side: 'Down', edge: down };
  };

  /** Seconds since Fairtick last got this market's quote from Jupiter, or null. */
  const quoteAge = (m, now) => (ok(m.quoteTs) ? Math.max(0, now - m.quoteTs / 1000) : null);
  /** Quotes older than this are flagged as stale. */
  const STALE_S = 15;

  const liveMarkets = (state, now) => state.markets.filter((m) => m.status === 'live' && m.closeSec > now);

  /** Best edges right now, final minute and unpriced markets excluded (as on the app's Markets page). */
  const topEdges = (state, now, n = 3) =>
    liveMarkets(state, now)
      .filter((m) => m.fairUp != null && m.closeSec - now >= FINAL_MINUTE)
      .map((m) => ({ m, best: betterSide(m) }))
      .filter((x) => x.best)
      .sort((a, b) => b.best.edge - a.best.edge)
      .slice(0, n);

  const OFFLINE = "Fairtick isn't running. Start it with npm run serve in the fairtick folder.";
  const SLOW = 'Fairtick is running but slow to answer. Retrying…';
  const DISCLAIMER = 'Paper estimate from your local Fairtick. Not advice.';

  globalThis.FairtickShared = {
    FINAL_MINUTE,
    OFFLINE,
    SLOW,
    DISCLAIMER,
    symbol,
    pct,
    cents,
    pts,
    countdown,
    serverNow,
    betterSide,
    quoteAge,
    STALE_S,
    liveMarkets,
    topEdges,
  };
})();
