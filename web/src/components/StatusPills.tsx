import type { Snapshot } from '../../../shared/types';
import { DEMO } from '../api';
import { clock } from '../format';

export function StatusPills({ snap, connected }: { snap: Snapshot | null; connected: boolean }) {
  if (!snap) {
    return (
      <span className="pill">
        <i className="dot warn" /> {DEMO ? 'Loading the recording…' : 'Connecting…'}
      </span>
    );
  }
  // The demo replays a recording: judge freshness by the recorded clock, not today's.
  const now = DEMO ? snap.ts : Math.max(snap.ts, Date.now());
  if (DEMO) {
    return (
      <span className="pill" title="Replaying a recording of the live app, one snapshot per second">
        <i className="dot ok" /> Replay · {clock(snap.ts)} PT
      </span>
    );
  }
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
