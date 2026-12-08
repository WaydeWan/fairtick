import { useEffect, useState } from 'react';
import { ASSETS, type AssetId } from '../../../shared/assets';
import { demoFile, type DemoFindings } from '../../../shared/demo';
import type { Scorecard } from '../../../shared/types';
import { demoJson } from '../api';

const day = (ms: number) =>
  new Date(ms).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const sym = (a: string) => (a in ASSETS ? ASSETS[a as AssetId].symbol : a.toUpperCase());

/** Three things the recording shows, computed by scripts/demo-export.ts from the local database. */
export function Findings() {
  const [f, setF] = useState<DemoFindings | null>(null);
  const [sc, setSc] = useState<Scorecard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    demoJson<DemoFindings>('findings.json').then(setF, (e: Error) => setErr(e.message));
    // The 72-hour scorecard covers the whole recording; it is optional here.
    demoJson<Scorecard>(demoFile('/api/scorecard?hours=72')).then(setSc, () => setSc(null));
  }, []);
  if (err) return <div className="notice">{err}</div>;
  if (!f) return <div className="notice">Loading…</div>;

  const lag = f.lagByAsset;
  const slow = lag[0];
  const fast = lag[lag.length - 1];
  const maxLag = Math.max(...lag.map((x) => x.medianLagSec), 1);
  const cal = f.calibration;
  const st = f.settlement;
  const usdPerBp = st.btcUsdPerBp;
  const dis = sc?.disagreements;
  const disShare = dis && dis.n >= 100 ? dis.fairCloser / dis.n : null;
  const sidesWithFair = disShare != null && disShare > 0.5;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Three findings from the recording</h1>
          <p>
            From {day(f.window.from)} to {day(f.window.to)} PT, Fairtick recorded every live Jupiter Prediction Up/Down market once a second.
            These numbers come straight from that recording.
          </p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2>1. Some coins' quotes lag more than others</h2>
        </div>
        {slow && fast && (
          <p className="muted" style={{ marginTop: 0 }}>
            After a sharp move in fair value, the market's quote for {sym(slow.asset)} took a median {slow.medianLagSec} s to cover half of it;
            for {sym(fast.asset)} it took {fast.medianLagSec} s. Slower quotes leave stale prices on the book for longer.
          </p>
        )}
        <div className="bars">
          {lag.map((x) => (
            <div className="bar-row" key={x.asset}>
              <span className="bar-label">{sym(x.asset)}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${(100 * x.medianLagSec) / maxLag}%` }} />
              </span>
              <span className="bar-val">{x.medianLagSec.toFixed(1)} s</span>
              <span className="muted small">{x.events.toLocaleString('en-US')} moves</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2>
            2.{' '}
            {sidesWithFair
              ? 'When the two disagree, the result sides with Fairtick more often'
              : cal.maxGapPts <= 5
                ? "Fairtick's probabilities mean what they say"
                : "How Fairtick's probabilities compare with what happened"}
          </h2>
        </div>
        {sidesWithFair && dis && (
          <p style={{ marginTop: 0 }}>
            At {dis.n.toLocaleString('en-US')} checkpoints in the recording, Fairtick's fair chance and the market's price were 5 points or more
            apart. The result landed closer to Fairtick {dis.fairCloser.toLocaleString('en-US')} times ({(100 * disShare!).toFixed(1)}%).
          </p>
        )}
        <p className="muted" style={{ marginTop: sidesWithFair ? undefined : 0 }}>
          {sidesWithFair ? 'Overall, both are close to the line. ' : ''}We grouped {cal.total.toLocaleString('en-US')} checkpoints (
          {cal.checkpoints}) by predicted chance of Up, then counted how often Up actually won. On the dashed line, "70%" wins 70% of the time.
          In every group with at least 50 checkpoints, Fairtick was within {cal.maxGapPts} points
          {cal.maxGapMarketPts != null ? ` and the market's own price within ${cal.maxGapMarketPts}` : ''}.
        </p>
        <Reliability f={f} />
      </div>

      <div className="card">
        <div className="card-head">
          <h2>3. Every settlement disagreement was a coin flip</h2>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Jupiter settles each market on a 60-second average of the oracle price. Fairtick rebuilt that average from its own feed and matched{' '}
          {st.agree.toLocaleString('en-US')} of {st.checked.toLocaleString('en-US')} official results (
          {st.checked ? ((100 * st.agree) / st.checked).toFixed(1) : '–'}%).
          {st.misses > 0 && st.maxMissBps != null && st.medianMissBps != null && (
            <>
              {' '}
              The other {st.misses} were all on a knife edge: the median was {st.medianMissBps.toFixed(2)} basis points from the line and the
              widest {st.maxMissBps.toFixed(2)}
              {usdPerBp ? ` (on Bitcoin, ${usdPerBp >= 1 ? `$${(usdPerBp * st.medianMissBps).toFixed(2)} and $${(usdPerBp * st.maxMissBps).toFixed(2)}` : 'cents'})` : ''}
              ; {st.within2Bps} of {st.misses} were within 2 basis points. Fairtick's price feed (Coinbase) and the oracle Jupiter settles on
              can differ by that much, so these are effectively ties rather than misses of the rule.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Reliability diagram: predicted chance (x) vs how often Up won (y), Fairtick in blue, market in orange. */
function Reliability({ f }: { f: DemoFindings }) {
  const W = 420;
  const H = 300;
  const m = { l: 44, r: 12, t: 10, b: 34 };
  const x = (p: number) => m.l + p * (W - m.l - m.r);
  const y = (p: number) => H - m.b - p * (H - m.t - m.b);
  const bins = f.calibration.bins.filter((b) => b.n >= 20);
  const mk = f.calibration.bins.filter((b) => b.nMarket >= 20 && b.meanMarket != null && b.upRateMarket != null);
  const r = (n: number) => Math.max(3, Math.min(9, Math.sqrt(n) / 4));
  return (
    <div>
      <div className="legend">
        <span>
          <i className="swatch" style={{ background: 'var(--fair)' }} />
          Fairtick fair value
        </span>
        <span>
          <i className="swatch" style={{ background: 'var(--market)' }} />
          Market price (mid)
        </span>
        <span className="muted">Dot size: number of checkpoints</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: 560 }} role="img" aria-label="Predicted chance of Up versus how often Up won">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
            <text x={m.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">
              {Math.round(t * 100)}%
            </text>
            <text x={x(t)} y={H - m.b + 16} textAnchor="middle" fontSize="11" fill="var(--ink-3)">
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="var(--axis)" strokeDasharray="4 4" />
        <text x={x(0.5)} y={H - 2} textAnchor="middle" fontSize="11" fill="var(--ink-2)">
          Predicted chance of Up
        </text>
        <text x={12} y={y(0.5)} textAnchor="middle" fontSize="11" fill="var(--ink-2)" transform={`rotate(-90 12 ${y(0.5)})`}>
          How often Up won
        </text>
        {mk.map((b) => (
          <circle key={`m${b.lo}`} cx={x(b.meanMarket!)} cy={y(b.upRateMarket!)} r={r(b.nMarket)} fill="var(--market)" fillOpacity={0.75} stroke="var(--surface)" strokeWidth={2}>
            <title>{`Market ${Math.round(b.meanMarket! * 100)}%: Up won ${(b.upRateMarket! * 100).toFixed(1)}% of ${b.nMarket}`}</title>
          </circle>
        ))}
        {bins.map((b) => (
          <circle key={`f${b.lo}`} cx={x(b.meanFair)} cy={y(b.upRate)} r={r(b.n)} fill="var(--fair)" stroke="var(--surface)" strokeWidth={2}>
            <title>{`Fairtick ${Math.round(b.meanFair * 100)}%: Up won ${(b.upRate * 100).toFixed(1)}% of ${b.n}`}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}
