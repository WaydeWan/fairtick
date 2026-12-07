import type { Snapshot } from '../../../shared/types';

export function StatusPills({ snap, connected }: { snap: Snapshot | null; connected: boolean }) {
  if (!snap) {
    return (
      <span className="pill">
        <i className="dot warn" /> Connecting…
      </span>
    );
  }
  const now = Math.max(snap.ts, Date.now());
  const feed = snap.feeds[0];
  const feedFresh = feed && feed.connected && feed.lastTickMs != null && now - feed.lastTickMs < 15_000;
  const pollAge = snap.jupiter.lastPollMs ? (now - snap.jupiter.lastPollMs) / 1000 : null;
  const jupOk = pollAge != null && pollAge < 15 && !snap.jupiter.error;
  return (
    <>
      <span className="pill" title={`${feed?.label ?? 'Price feed'} · ${feed?.ticksLastMin ?? 0} updates in the last minute`}>
        <i className={`dot ${!connected ? 'bad' : feedFresh ? 'ok' : 'warn'}`} />
        {feed?.id === 'pyth' ? 'Pyth' : 'Coinbase'} {feedFresh ? 'live' : 'stale'}
      </span>
      <span
        className="pill"
        title={`Jupiter Prediction API, ${snap.jupiter.keyed ? 'API key' : 'keyless'}: one request every ${(snap.jupiter.pollIntervalMs / 1000).toFixed(1)} s`}
      >
        <i className={`dot ${jupOk ? 'ok' : snap.jupiter.error ? 'bad' : 'warn'}`} />
        Jupiter {pollAge != null ? `${pollAge.toFixed(0)}s ago` : '…'}
      </span>
    </>
  );
}
