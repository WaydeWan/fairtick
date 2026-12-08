import { useEffect, useState } from 'react';
import type { DemoMeta } from '../../../shared/demo';
import { demoJson } from '../api';

const when = (ms: number, withDate: boolean) =>
  new Date(ms).toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles',
    ...(withDate ? { month: 'short', day: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });

/** Top-of-page note in the recorded demo: what is being replayed and where to start. */
export function DemoBanner() {
  const [meta, setMeta] = useState<DemoMeta | null>(null);
  useEffect(() => {
    void demoJson<DemoMeta>('meta.json').then(setMeta).catch(() => setMeta(null));
  }, []);
  return (
    <div className="demo-banner" role="note">
      <b>Recorded demo.</b>{' '}
      {meta ? (
        <>
          This page replays Fairtick running live on {when(meta.replayFrom, true)}–{when(meta.replayTo, false)} PT, one snapshot a second,
          in a loop. Lag Lab and the scorecard use the whole recording ({when(meta.recordingFrom, true)} to {when(meta.recordingTo, true)} PT,{' '}
          {meta.resolvedMarkets.toLocaleString('en-US')} resolved markets).
        </>
      ) : (
        'This page replays a recording of Fairtick running live.'
      )}{' '}
      Nothing here is live and nothing is traded. Start with the <a href="#/challenge">30-second challenge</a> or the{' '}
      <a href="#/findings">three findings</a>. Code:{' '}
      <a href="https://github.com/WaydeWan/fairtick" target="_blank" rel="noreferrer">
        github.com/WaydeWan/fairtick
      </a>
      .
    </div>
  );
}
