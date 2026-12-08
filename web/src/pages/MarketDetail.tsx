import { useMemo } from 'react';
import { ASSETS } from '../../../shared/assets';
import { feePerContract } from '../../../shared/fees';
import type { MarketView, SamplePoint, Snapshot } from '../../../shared/types';
import { go } from '../App';
import { DEMO, useJson } from '../api';
import { LineChart } from '../charts/LineChart';
import { EdgeBar } from '../components/EdgeBar';
import { bps, cents, clock, countdown, pct, price, pts, usd, windowLabel } from '../format';
import { phaseLabel } from './Markets';

export function MarketDetail({
  eventId,
  market,
  snap,
  onAsk,
}: {
  eventId: string;
  market: MarketView | null;
  snap: Snapshot | null;
  onAsk: () => void;
}) {
  const live = market?.status === 'live';
  const { data } = useJson<{ points: SamplePoint[] }>(`/api/markets/${encodeURIComponent(eventId)}/samples`, live && !DEMO ? 2000 : 0);
  // The demo replays a recording: show the history only up to the replayed moment.
  const replayTs = DEMO ? snap?.ts ?? null : null;
  const points = useMemo(() => {
    const all = data?.points ?? [];
    return replayTs == null ? all : all.filter((p) => p.t <= replayTs);
  }, [data, replayTs]);

  const chart = useMemo(() => {
    const fair = points.map((p) => ({ x: p.t, y: p.fair }));
    const mid = points.map((p) => ({ x: p.t, y: p.upBid != null && p.upAsk != null ? (p.upBid + p.upAsk) / 2 : null }));
    const band = points.map((p) => ({ x: p.t, lo: p.upBid, hi: p.upAsk }));
    const spot = points.map((p) => ({ x: p.t, y: p.spot }));
    return { fair, mid, band, spot };
  }, [points]);

  if (!market) {
    return (
      <div className="card empty">
        {snap ? 'This market is no longer live.' : 'Loading…'}{' '}
        <a href="#/markets" className="muted">
          Back to markets
        </a>
      </div>
    );
  }

  const m = market;
  const a = ASSETS[m.asset];
  const now = (snap?.ts ?? Date.now()) / 1000;
  const f = m.fair;
  const upMid = m.up.bid != null && m.up.ask != null ? (m.up.bid + m.up.ask) / 2 : null;
  const xDomain: [number, number] = [m.beginSec * 1000, m.closeSec * 1000];

  const prefillRule = () => {
    sessionStorage.setItem('fairtick.rulePrefill', JSON.stringify({ assets: [m.asset], horizons: [m.horizon] }));
    go('/rules');
  };

  return (
    <div className="stack">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <a href="#/markets" className="muted small" style={{ textDecoration: 'none' }}>
            ← Markets
          </a>
          <h1 style={{ marginTop: 6 }}>
            {a.name} Up or Down · {m.horizon}
          </h1>
          <p>
            {windowLabel(m.beginSec, m.closeSec)} · {countdown(m.closeSec - now)} left ·{' '}
            <span className="badge">{f ? phaseLabel(f.phase) : 'warming up'}</span>
          </p>
        </div>
        <div className="spacer" />
        {!DEMO && (
          <button className="btn" onClick={onAsk}>
            Ask AI about this market
          </button>
        )}
        <button className="btn" onClick={prefillRule}>
          Make a rule
        </button>
      </div>

      <div className="card">
        <div className="hero">
          <div>
            <div className="cap">
              <i className="key" style={{ background: 'var(--fair)' }} />
              Fair chance of Up
            </div>
            <div className="big">{f ? pct(f.pUp) : '–'}</div>
          </div>
          <div>
            <div className="cap">
              <i className="key" style={{ background: 'var(--market)' }} />
              Market Up (bid / ask)
            </div>
            <div style={{ fontSize: 28, fontWeight: 600 }} className="num">
              {cents(m.up.bid)} / {cents(m.up.ask)}
            </div>
          </div>
          <div>
            <div className="cap">Edge · buy Up</div>
            <EdgeBar edge={m.edgeUp} />
          </div>
          <div>
            <div className="cap">Edge · buy Down</div>
            <EdgeBar edge={m.edgeDown} />
          </div>
          <div className="spacer" />
          <div className="muted small" style={{ maxWidth: 300 }}>
            Edge = fair probability − ask − estimated fee (7% × price × (1 − price) per contract, matching Jupiter's fee table).
          </div>
        </div>
      </div>

      <div className="grid3">
        <div className="card">
          <div className="card-head">
            <h2>Fair Up vs market</h2>
            <span className="muted small">every second since the window opened</span>
          </div>
          <LineChart
            ariaLabel="Fair probability of Up and the market's Up price over the window"
            series={[
              { id: 'fair', label: 'Fair Up', color: 'var(--fair)', points: chart.fair, endDot: true },
              { id: 'mid', label: 'Market mid', color: 'var(--market)', points: chart.mid, endDot: true },
            ]}
            band={{ id: 'ba', label: 'Market bid–ask', color: 'var(--market)', points: chart.band }}
            stepSeries={['mid']}
            yDomain={[0, 1]}
            xDomain={xDomain}
            yFormat={(v) => pct(v, 0)}
            xFormat={clock}
            height={280}
            legend={
              <div className="legend">
                <span>
                  <i className="key" style={{ background: 'var(--fair)' }} />
                  Fair Up
                </span>
                <span>
                  <i className="key" style={{ background: 'var(--market)' }} />
                  Market mid
                </span>
                <span>
                  <i className="swatch" style={{ background: 'var(--market)', opacity: 0.25 }} />
                  Market bid–ask
                </span>
              </div>
            }
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h2>How the fair value is built</h2>
          </div>
          {!f || m.startRef == null ? (
            <p className="muted">
              Waiting for the opening 60-second average. Fairtick builds it from its own price feed (or recent trades if the server
              started mid-window).
            </p>
          ) : (
            <dl className="kv">
              <dt>Price to beat (opening 60-s average)</dt>
              <dd>
                {price(m.asset, m.startRef)}
                <span className="faint">{m.startRefSource === 'backfill' ? 'from trades' : 'live'}</span>
              </dd>
              <dt>Price now ({snap?.model.priceSource === 'pyth' ? 'Pyth' : 'Coinbase'})</dt>
              <dd>{price(m.asset, m.spot)}</dd>
              <dt>Expected closing average</dt>
              <dd>
                {price(m.asset, f.expectedEnd)}
                <span className="faint">{bps(f.distanceBps)}</span>
              </dd>
              <dt>Time left · phase</dt>
              <dd>
                {countdown(f.secsLeft)} · {phaseLabel(f.phase)}
              </dd>
              <dt>Volatility (annualized)</dt>
              <dd>
                {pct(m.sigmaAnn, 0)} measured
                <span className="faint">{m.impliedVolAnn != null ? `${pct(m.impliedVolAnn, 0)} implied` : ''}</span>
              </dd>
              <dt>Uncertainty left (1 sd)</dt>
              <dd>
                {usd(f.sd, a.decimals)}
                <span className="faint">≈ {Math.round(f.effHorizonSec)} s of moves</span>
              </dd>
              <dt>Feed vs Chainlink buffer</dt>
              <dd>{a.basisBps} bps</dd>
              <dt>Distance in sd (z)</dt>
              <dd>{Number.isFinite(f.z) ? f.z.toFixed(2) : '–'}</dd>
              <dt>Tail model</dt>
              <dd>{snap?.model.tails === 'normal' ? 'Normal' : 'Student-t, 4 d.o.f.'}</dd>
              <dt style={{ color: 'var(--ink)' }}>Fair chance of Up</dt>
              <dd style={{ fontWeight: 650 }}>{pct(f.pUp)}</dd>
              <dt>Market mid · fee at ask</dt>
              <dd>
                {pct(upMid)}
                <span className="faint">{m.up.ask != null ? `${usd(feePerContract(m.up.ask), 3)}/contract` : ''}</span>
              </dd>
              <dt>Edge after fee</dt>
              <dd>
                Up {pts(m.edgeUp)} · Down {pts(m.edgeDown)}
              </dd>
            </dl>
          )}
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <div className="card-head">
            <h2>{a.symbol} price vs the price to beat</h2>
            <span className="muted small">{snap?.model.priceSource === 'pyth' ? 'Pyth' : 'Coinbase'} mid, sampled each second</span>
          </div>
          <LineChart
            ariaLabel={`${a.symbol} price during the window with the price to beat`}
            series={[{ id: 'spot', label: `${a.symbol} price`, color: 'var(--spot)', points: chart.spot, endDot: true }]}
            refLines={m.startRef != null ? [{ y: m.startRef, label: `Price to beat ${price(m.asset, m.startRef)}` }] : []}
            xDomain={xDomain}
            yFormat={(v) => price(m.asset, v)}
            xFormat={clock}
            height={220}
          />
        </div>
        <div className="card">
          <div className="card-head">
            <h2>Settlement rule</h2>
            <span className="muted small">from the Jupiter API</span>
          </div>
          <p className="muted" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
            {m.rules || '–'}
          </p>
          <p className="faint small" style={{ marginBottom: 0 }}>
            Fairtick reads "the 60-second TWAP at" a time as the average over the 60 seconds before it. Market ids: {m.upMarketId} (Up),{' '}
            {m.downMarketId} (Down).
          </p>
        </div>
      </div>
    </div>
  );
}
