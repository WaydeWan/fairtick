import { useState } from 'react';
import { ASSETS, ASSET_IDS, type AssetId } from '../../../shared/assets';
import type { LagSummary, Snapshot } from '../../../shared/types';
import { go } from '../App';
import { useJson } from '../api';
import { BarChart } from '../charts/BarChart';
import { LineChart } from '../charts/LineChart';
import { clock, pct, seconds } from '../format';

const RANGES = [
  { h: 1, label: 'Last hour' },
  { h: 6, label: '6 hours' },
  { h: 24, label: '24 hours' },
  { h: 72, label: '3 days' },
];

export function LagLab({ snap }: { snap: Snapshot | null }) {
  const [hours, setHours] = useState(24);
  const [asset, setAsset] = useState<AssetId | ''>('');
  const [horizon, setHorizon] = useState<'' | '5m' | '15m'>('');
  const q = `/api/lag/summary?hours=${hours}${asset ? `&asset=${asset}` : ''}${horizon ? `&horizon=${horizon}` : ''}`;
  const { data: s, loading } = useJson<LagSummary>(q, 20_000);
  const { data: cfg } = useJson<{ lagThreshold: number }>('/api/config');
  const thresholdPts = Math.round((cfg?.lagThreshold ?? 0.08) * 100);

  const bars = (s?.histogram ?? []).map((b, i) => ({
    key: String(i),
    label: Number.isFinite(b.lo) ? (Number.isFinite(b.hi) ? `${b.lo}` : `${b.lo}+`) : `<${b.hi}`,
    value: b.count,
    detail: Number.isFinite(b.lo) && Number.isFinite(b.hi) ? `${b.lo} to ${b.hi} s` : Number.isFinite(b.lo) ? `${b.lo} s or more` : `under ${b.hi} s (market moved first)`,
  }));
  const xc = (s?.xcorr ?? []).filter((p) => Number.isFinite(p.corr)).map((p) => ({ x: p.lag, y: p.corr }));
  const poll = (s?.pollIntervalMs ?? snap?.jupiter.pollIntervalMs ?? 2200) / 1000;

  return (
    <div style={{ opacity: loading && s ? 0.75 : 1, transition: 'opacity .2s' }}>
      <div className="page-head">
        <div>
          <h1>Lag Lab</h1>
          <p>
            When the price jumps, the fair chance of Up moves at once; the market quote follows later. Fairtick records both every second and
            times how long the market takes to cover half of each sharp fair move (≥ {thresholdPts} points within 10 s).
          </p>
        </div>
      </div>

      <div className="filters">
        <div className="seg" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.h} className={hours === r.h ? 'on' : ''} onClick={() => setHours(r.h)}>
              {r.label}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label="Asset">
          <button className={`chip ${asset === '' ? 'on' : ''}`} onClick={() => setAsset('')}>
            All assets
          </button>
          {ASSET_IDS.map((a) => (
            <button key={a} className={`chip ${asset === a ? 'on' : ''}`} onClick={() => setAsset(a)}>
              {ASSETS[a].symbol}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Horizon">
          {(['', '5m', '15m'] as const).map((h) => (
            <button key={h || 'all'} className={horizon === h ? 'on' : ''} onClick={() => setHorizon(h)}>
              {h || 'Both'}
            </button>
          ))}
        </div>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="label">Median catch-up time</div>
          <div className="value">{seconds(s?.medianLagMs)}</div>
          <div className="note">market covers half the fair move</div>
        </div>
        <div className="tile">
          <div className="label">90th percentile</div>
          <div className="value">{seconds(s?.p90LagMs)}</div>
          <div className="note">75th: {seconds(s?.p75LagMs)}</div>
        </div>
        <div className="tile">
          <div className="label">Sharp fair moves</div>
          <div className="value">{s ? s.events.toLocaleString('en-US') : '–'}</div>
          <div className="note">{s ? `${s.caught} followed · ${s.expired} never followed (45 s)` : ''}</div>
        </div>
        <div className="tile">
          <div className="label">Seconds mispriced ≥ 5 pts</div>
          <div className="value">{pct(s?.mispricedShare)}</div>
          <div className="note">{s ? `of ${s.samples.toLocaleString('en-US')} sampled seconds` : ''}</div>
        </div>
        <div className="tile">
          <div className="label">Best-correlated delay</div>
          <div className="value">{s?.peakLagSec != null ? `${s.peakLagSec} s` : '–'}</div>
          <div className="note">across all seconds, not just jumps</div>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <div className="card-head">
            <h2>Catch-up time</h2>
            <span className="muted small">seconds from the fair move to the market's half-way point</span>
          </div>
          {s && s.caught > 0 ? (
            <BarChart bars={bars} color="var(--fair)" ariaLabel="Histogram of market catch-up times in seconds" />
          ) : (
            <div className="empty">No followed moves in this range yet.</div>
          )}
        </div>
        <div className="card">
          <div className="card-head">
            <h2>When does the market move?</h2>
            <span className="muted small">correlation of market changes with fair changes N seconds earlier</span>
          </div>
          {xc.length > 1 ? (
            <LineChart
              ariaLabel="Correlation between fair-value changes and later market changes by delay"
              series={[{ id: 'xc', label: 'Correlation', color: 'var(--fair)', points: xc }]}
              xFormat={(x) => `${x} s`}
              yFormat={(v) => v.toFixed(2)}
              height={220}
              markers={s?.peakLagSec != null ? [{ x: s.peakLagSec, label: `Peak at ${s.peakLagSec} s` }] : []}
            />
          ) : (
            <div className="empty">Not enough samples yet.</div>
          )}
        </div>
      </div>

      <div className="grid2" style={{ marginTop: 16 }}>
        <div className="card flush">
          <div className="card-head" style={{ padding: '14px 18px 0' }}>
            <h2>By asset and window</h2>
          </div>
          <div className="table-scroll"><table className="data">
            <thead>
              <tr>
                <th>Market</th>
                <th className="r">Sharp moves</th>
                <th className="r">Median catch-up</th>
                <th className="r">Mispriced ≥ 5 pts</th>
              </tr>
            </thead>
            <tbody>
              {(s?.byAsset ?? []).map((g) => (
                <tr key={`${g.asset}${g.horizon}`}>
                  <td>
                    {ASSETS[g.asset].symbol} <span className="muted">{g.horizon}</span>
                  </td>
                  <td className="r">{g.events}</td>
                  <td className="r">{seconds(g.medianLagMs)}</td>
                  <td className="r">{pct(g.mispricedShare)}</td>
                </tr>
              ))}
              {s && s.byAsset.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty">
                    Nothing recorded in this range yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table></div>
        </div>
        <div className="card flush">
          <div className="card-head" style={{ padding: '14px 18px 0' }}>
            <h2>Recent sharp moves</h2>
          </div>
          <div className="table-scroll"><table className="data">
            <thead>
              <tr>
                <th>Time</th>
                <th>Market</th>
                <th className="r">Fair moved</th>
                <th className="r">Market before</th>
                <th className="r">Catch-up</th>
              </tr>
            </thead>
            <tbody>
              {(s?.recent ?? []).slice(0, 12).map((e) => (
                <tr key={e.id} className="click" onClick={() => go(`/market/${encodeURIComponent(e.eventId)}`)}>
                  <td className="nowrap">{clock(e.t0)}</td>
                  <td>
                    {ASSETS[e.asset]?.symbol ?? e.asset} <span className="muted">{e.horizon}</span>
                  </td>
                  <td className="r nowrap">
                    {pct(e.fairFrom, 0)} → {pct(e.fairTo, 0)}
                  </td>
                  <td className="r">{pct(e.mktFrom, 0)}</td>
                  <td className="r">
                    {e.status === 'caught' ? seconds(e.lagMs) : e.status === 'open' ? <span className="muted">waiting</span> : <span className="muted">not followed</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      </div>

      <p className="faint small" style={{ marginTop: 16 }}>
        Market quotes are polled every {poll.toFixed(1)} s (the Jupiter API's {snap?.jupiter.keyed ? 'free-key' : 'keyless'} rate limit), so
        catch-up times are measured to about that resolution. Negative times mean the market moved before Fairtick's fair value did.
      </p>
    </div>
  );
}
