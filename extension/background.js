// Fairtick fair odds: background service worker.
// The only place that makes network calls. It reads GET /api/state from the local
// Fairtick server and nothing else. It never trades, signs or sends data anywhere.

const BASES = ['http://127.0.0.1:8787', 'http://localhost:8787'];
/** Answers are shared for this long, so the popup and any open tabs make at most one request. */
const CACHE_MS = 1500;
const TIMEOUT_MS = 8000;
/** If the server is alive but slow, keep showing the last good answer for this long. */
const STALE_OK_MS = 30_000;

let preferred = 0;
let cache = null; // { at, value }
let lastGood = null;
let inflight = null;

/** Keep only what the popup and the badge show. */
function trim(snap) {
  const markets = (Array.isArray(snap && snap.markets) ? snap.markets : []).map((m) => ({
    eventId: String(m.eventId),
    asset: String(m.asset),
    horizon: String(m.horizon),
    title: String(m.title || ''),
    beginSec: Number(m.beginSec),
    closeSec: Number(m.closeSec),
    status: String(m.status),
    result: m.result === 'up' || m.result === 'down' ? m.result : null,
    upMarketId: String(m.upMarketId || ''),
    downMarketId: String(m.downMarketId || ''),
    upAsk: num(m.up && m.up.ask),
    downAsk: num(m.down && m.down.ask),
    fairUp: m.fair ? num(m.fair.pUp) : null,
    phase: m.fair ? String(m.fair.phase || '') : null,
    edgeUp: num(m.edgeUp),
    edgeDown: num(m.edgeDown),
    quoteTs: num(m.quoteTs),
  }));
  return { ts: Number(snap && snap.ts) || Date.now(), markets };
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

async function loadState() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (inflight) return inflight;
  inflight = (async () => {
    let lastError = 'unreachable';
    let slow = false;
    for (let k = 0; k < BASES.length && !slow; k++) {
      const i = (preferred + k) % BASES.length;
      try {
        const res = await fetch(`${BASES[i]}/api/state`, {
          cache: 'no-store',
          credentials: 'omit',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const snap = await res.json();
        preferred = i;
        const value = { ok: true, base: BASES[i], receivedAt: Date.now(), ...trim(snap) };
        cache = { at: Date.now(), value };
        lastGood = value;
        return value;
      } catch (e) {
        lastError = e && e.message ? e.message : String(e);
        // A timeout means the server is there but busy: don't also try the other address.
        slow = Boolean(e && (e.name === 'TimeoutError' || e.name === 'AbortError'));
      }
    }
    const value =
      slow && lastGood && Date.now() - lastGood.receivedAt < STALE_OK_MS ? lastGood : { ok: false, slow, error: lastError };
    cache = { at: Date.now(), value };
    return value;
  })();
  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

/** Opens the local Fairtick web app, optionally on one market. Only ever local URLs. */
function openFairtick(eventId) {
  const base = (cache && cache.value && cache.value.base) || BASES[preferred];
  const id = typeof eventId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(eventId) ? eventId : null;
  const url = id ? `${base}/#/market/${encodeURIComponent(id)}` : `${base}/`;
  return chrome.tabs.create({ url });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only this extension's own popup and content script can reach this listener.
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return false;
  if (msg.type === 'fairtick:state') {
    loadState().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
    return true; // answer asynchronously
  }
  if (msg.type === 'fairtick:open') {
    openFairtick(msg.eventId).then(
      () => sendResponse({ ok: true }),
      () => sendResponse({ ok: false })
    );
    return true;
  }
  return false;
});
