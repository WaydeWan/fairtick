import { useEffect, useState } from 'react';
import { ASSETS, type AssetId } from '../../../shared/assets';
import type { DemoChallengeItem } from '../../../shared/demo';
import { demoJson } from '../api';
import { LineChart } from '../charts/LineChart';
import { cents, countdown, pct } from '../format';

const sym = (a: string) => (a in ASSETS ? ASSETS[a as AssetId].symbol : a.toUpperCase());
const when = (ms: number) =>
  new Date(ms).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const signed = (x: number, d: number, unit: string) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}${unit}`;

/**
 * Five real moments from the recording: right after a sharp price move, before the market's quote
 * caught up. The visitor guesses the fair chance of Up, then sees Fairtick's number, the market's
 * delay and the outcome. Picked by the size of the move, never by how the market ended.
 */
export function Challenge() {
  const [items, setItems] = useState<DemoChallengeItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [guess, setGuess] = useState(50);
  const [locked, setLocked] = useState(false);
  const [guesses, setGuesses] = useState<number[]>([]);

  useEffect(() => {
    demoJson<DemoChallengeItem[]>('challenge.json').then(setItems, (e: Error) => setErr(e.message));
  }, []);
  useEffect(() => {
    const c = items?.[i];
    if (c) setGuess(Math.round((c.marketAtT ?? c.fairBefore) * 100));
  }, [items, i]);

  if (err) return <div className="notice">{err}</div>;
  if (!items) return <div className="notice">Loading…</div>;
  if (!items.length) return <div className="notice">No moments in this recording.</div>;

  const done = i >= items.length;
  if (done) {
    const fromFair = guesses.map((g, k) => Math.abs(g / 100 - items[k].fairAtT) * 100);
    const mktFromFair = items.filter((c) => c.marketAtT != null).map((c) => Math.abs(c.marketAtT! - c.fairAtT) * 100);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    const ups = items.filter((c) => (c.result === 'up') === c.dir > 0).length;
    return (
      <div className="card" style={{ maxWidth: 760 }}>
        <h2 style={{ marginTop: 0 }}>That's the lag</h2>
        <p>
          Your guesses were on average <b>{avg(fromFair).toFixed(1)} points</b> from Fairtick's fair value. At those same moments the market's
          quote was on average <b>{avg(mktFromFair).toFixed(1)} points</b> away: it was still pricing the old price, and took{' '}
          {items.map((c) => `${c.lagSec} s`).join(', ')} to cover half the move.
        </p>
        <p className="muted">
          In {ups} of {items.length} moments the market ended the way the move pointed. That is luck as much as skill: a 70% chance loses 3 times in
          10. Whether the fair value is right on average is what the scorecard checks, over thousands of resolved markets.
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn primary"
            onClick={() => {
              setI(0);
              setGuesses([]);
              setLocked(false);
            }}
          >
            Play again
          </button>
          <a className="btn" href="#/findings">
            See the three findings
          </a>
          <a className="btn" href="#/lag">
            Open Lag Lab and the scorecard
          </a>
        </div>
      </div>
    );
  }

  const c = items[i];
  const mktMove = c.market20s != null && c.marketAtT != null ? c.market20s - c.marketAtT : null;
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>30-second challenge: beat the market's quote</h1>
          <p>
            Five real moments from the recording, the biggest price jumps in it (one per coin), picked by size, not by how they ended. The
            price has just moved; the market's quote hasn't caught up yet. What is the fair chance of Up right now?
          </p>
        </div>
      </div>

      <div className="card" style={{ maxWidth: 860 }}>
        <div className="card-head">
          <h2>
            {i + 1} of {items.length} · {sym(c.asset)} {c.horizon === '5m' ? '5-minute' : '15-minute'} Up/Down
          </h2>
          <div className="spacer" />
          <span className="muted small">{when(c.t)} PT</span>
        </div>

        <div className="tiles">
          <div className="tile">
            <div className="label">Time left</div>
            <div className="value">{countdown(c.secsLeft)}</div>
          </div>
          <div className="tile">
            <div className="label">{sym(c.asset)} price, last 10 s</div>
            <div className="value">{c.spotMovePct != null ? signed(c.spotMovePct, 2, '%') : '–'}</div>
          </div>
          <div className="tile">
            <div className="label">Price vs price to beat</div>
            <div className="value">{c.vsStartBps != null ? signed(c.vsStartBps, 1, ' bps') : '–'}</div>
            <div className="note">Up wins if the closing average is at or above it</div>
          </div>
          <div className="tile">
            <div className="label">Market's quote for Up</div>
            <div className="value">{cents(c.marketAtT)}</div>
            <div className="note">fair value before the jump: {pct(c.fairBefore, 0)}</div>
          </div>
        </div>

        {!locked ? (
          <div className="row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <label htmlFor="guess" className="muted">
              Your fair chance of Up
            </label>
            <input id="guess" type="range" min={1} max={99} value={guess} onChange={(e) => setGuess(Number(e.target.value))} style={{ width: 280 }} />
            <b style={{ fontSize: 22, minWidth: 56 }}>{guess}%</b>
            <button
              className="btn primary"
              onClick={() => {
                setLocked(true);
                setGuesses((g) => [...g.slice(0, i), guess]);
              }}
            >
              Lock it in
            </button>
          </div>
        ) : (
          <div>
            <div className="tiles">
              <div className="tile">
                <div className="label">You said</div>
                <div className="value">{guess}%</div>
              </div>
              <div className="tile">
                <div className="label">Fairtick at that second</div>
                <div className="value" style={{ color: 'var(--fair)' }}>
                  {pct(c.fairAtT, 0)}
                </div>
              </div>
              <div className="tile">
                <div className="label">Market took</div>
                <div className="value" style={{ color: 'var(--market)' }}>
                  {c.lagSec} s
                </div>
                <div className="note">
                  to cover half the move{mktMove != null ? `; quote ${cents(c.marketAtT)} → ${cents(c.market20s)} after 20 s` : ''}
                </div>
              </div>
              <div className="tile">
                <div className="label">How it ended</div>
                <div className="value">{c.result === 'up' ? 'Up' : 'Down'}</div>
                <div className="note">one outcome; the scorecard grades thousands</div>
              </div>
            </div>
            <LineChart
              ariaLabel="Fair chance of Up and the market's price, 20 seconds before to 40 seconds after the moment"
              height={220}
              series={[
                { id: 'fair', label: 'Fairtick fair value', color: 'var(--fair)', points: c.path.map((p) => ({ x: p.s, y: p.fair })) },
                { id: 'mid', label: 'Market price (mid)', color: 'var(--market)', points: c.path.map((p) => ({ x: p.s, y: p.mid })) },
              ]}
              yDomain={[0, 1]}
              yFormat={(v) => `${Math.round(v * 100)}%`}
              xFormat={(x) => `${x >= 0 ? '+' : ''}${x} s`}
              markers={[{ x: 0, label: 'the moment' }]}
              refLines={[{ y: guess / 100, label: `your ${guess}%` }]}
              legend={
                <div className="legend">
                  <span>
                    <i className="key" style={{ background: 'var(--fair)' }} />
                    Fairtick fair value
                  </span>
                  <span>
                    <i className="key" style={{ background: 'var(--market)' }} />
                    Market price (mid)
                  </span>
                </div>
              }
            />
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="btn primary"
                onClick={() => {
                  setLocked(false);
                  setI(i + 1);
                }}
              >
                {i + 1 < items.length ? 'Next moment' : 'See how you did'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
