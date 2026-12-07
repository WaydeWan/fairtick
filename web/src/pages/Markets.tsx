import { useMemo, useState } from 'react';
import { ASSETS } from '../../../shared/assets';
import type { MarketView, Snapshot } from '../../../shared/types';
import type { Trail } from '../App';
import { go } from '../App';
import { Sparkline } from '../charts/Sparkline';
import { EdgeBar } from '../components/EdgeBar';
import { bps, cents, countdown, pct, price, pts, windowLabel } from '../format';

/** Seconds before the close in which the market can see the oracle's running average better than Fairtick. */
const FINAL_MINUTE = 60;

type HFilter = 'all' | '5m' | '15m';

export function Markets({ snap, trail }: { snap: Snapshot | null; trail: Trail }) {
  const [horizon, setHorizon] = useState<HFilter>('all');
  const [byEdge, setByEdge] = useState(false);
  const now = (snap?.ts ?? Date.now()) / 1000;

  const live = useMemo(
    () => (snap?.markets ?? []).filter((m) => m.status === 'live' && m.closeSec > now && (horizon === 'all' || m.horizon === horizon)),
    [snap, now, horizon]
  );

  const best = useMemo(() => {
    let b: { m: MarketView; side: 'Up' | 'Down'; edge: number } | null = null;
    for (const m of live) {
      // In the final minute the market can see the oracle's running average; Fairtick's edge there is not reliable.
      if (m.closeSec - now < FINAL_MINUTE) continue;
      if (m.edgeUp != null && (!b || m.edgeUp > b.edge)) b = { m, side: 'Up', edge: m.edgeUp };
      if (m.edgeDown != null && (!b || m.edgeDown > b.edge)) b = { m, side: 'Down', edge: m.edgeDown };
    }
    return b;
  }, [live, now]);

  const priced = live.filter((m) => m.fair);
  const gaps = priced.map((m) => (mid(m) != null ? Math.abs(m.fair!.pUp - mid(m)!) : null)).filter((g): g is number => g != null);
  const avgGap = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : null;

  const groups: { key: '5m' | '15m'; title: string; rows: MarketView[] }[] = (['5m', '15m'] as const)
    .map((h) => ({
      key: h,
      title: h === '5m' ? '5-minute markets' : '15-minute markets',
      rows: live
        .filter((m) => m.horizon === h)
        .sort((a, b) =>
          byEdge ? bestEdge(b) - bestEdge(a) : a.closeSec - b.closeSec || ASSETS[a.asset].symbol.localeCompare(ASSETS[b.asset].symbol)
        ),
    }))
    .filter((g) => g.rows.length);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Live Up/Down markets</h1>
          <p>
            Jupiter Prediction's crypto markets settle on Chainlink's 60-second average price. Fairtick prices each one from the live
            price, the time left and volatility, then compares that fair chance of Up with what the market charges — after fees.
          </p>
        </div>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="label">Live markets</div>
          <div className="value">{live.length || '–'}</div>
          <div className="note">{priced.length} priced by the model</div>
        </div>
        <div className="tile">
          <div className="label">Best edge right now</div>
          <div className="value">{best ? pts(best.edge) : '–'}</div>
          <div className="note">
            {best ? `${ASSETS[best.m.asset].symbol} ${best.m.horizon} · buy ${best.side}` : 'after estimated fees'} · final minute excluded
          </div>
        </div>
        <div className="tile">
          <div className="label">Average gap, fair vs market</div>
          <div className="value">{avgGap != null && Number.isFinite(avgGap) ? `${(avgGap * 100).toFixed(1)} pts` : '–'}</div>
          <div className="note">|fair Up − market mid|</div>
        </div>
      </div>

      <div className="filters">
        <div className="seg" role="group" aria-label="Horizon">
          {(['all', '5m', '15m'] as const).map((h) => (
            <button key={h} className={horizon === h ? 'on' : ''} onClick={() => setHorizon(h)}>
              {h === 'all' ? 'All' : h}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Sort">
          <button className={!byEdge ? 'on' : ''} onClick={() => setByEdge(false)}>
            By close time
          </button>
          <button className={byEdge ? 'on' : ''} onClick={() => setByEdge(true)}>
            By edge
          </button>
        </div>
        <div className="spacer" />
        <div className="legend" style={{ margin: 0 }}>
          <span>
            <i className="key" style={{ background: 'var(--fair)' }} />
            Fair Up
          </span>
          <span>
            <i className="key" style={{ background: 'var(--market)' }} />
            Market mid
          </span>
          <span className="faint">last 2 min</span>
        </div>
      </div>

      {!snap && <div className="card empty">Connecting to the Fairtick server…</div>}
      {snap && groups.length === 0 && <div className="card empty">No live markets right now. Jupiter lists new windows every 5 minutes.</div>}

      <div className="stack">
        {groups.map((g) => (
          <section key={g.key} className="card flush">
            <div className="card-head" style={{ padding: '14px 18px 0' }}>
              <h2>{g.title}</h2>
              <span className="muted small">{windowLabel(g.rows[0].beginSec, g.rows[0].closeSec)}</span>
            </div>
            <div className="table-scroll"><table className="data">
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Time left</th>
                  <th className="r">Price to beat</th>
                  <th className="r">Price now</th>
                  <th className="r">Market Up</th>
                  <th className="r">Fair Up</th>
                  <th className="r">Edge · buy Up</th>
                  <th className="r">Edge · buy Down</th>
                  <th className="r">Fair vs market</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((m) => (
                  <Row key={m.eventId} m={m} now={now} trail={trail} />
                ))}
              </tbody>
            </table></div>
          </section>
        ))}
      </div>
    </div>
  );
}

function Row({ m, now, trail }: { m: MarketView; now: number; trail: Trail }) {
  const a = ASSETS[m.asset];
  const left = m.closeSec - now;
  const total = m.closeSec - m.beginSec;
  const tr = trail.get(m.eventId);
  return (
    <tr className="click" onClick={() => go(`/market/${encodeURIComponent(m.eventId)}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && go(`/market/${encodeURIComponent(m.eventId)}`)}>
      <td>
        <div className="asset">
          <span className="asset-badge">{a.symbol}</span>
          <span>
            {a.name}
            <span className="sub">
              {m.horizon} · {m.fair ? phaseLabel(m.fair.phase) : 'warming up'}
            </span>
          </span>
        </div>
      </td>
      <td className="num">
        {countdown(left)}
        <div className="tbar">
          <i style={{ width: `${Math.max(0, Math.min(100, (left / total) * 100))}%` }} />
        </div>
      </td>
      <td className="r">{m.startRef != null ? price(m.asset, m.startRef) : <span className="faint">warming up</span>}</td>
      <td className="r">
        {price(m.asset, m.spot)}
        <span className="sub">{m.fair ? bps(m.fair.distanceBps) : ''}</span>
      </td>
      <td className="r nowrap">
        {cents(m.up.bid)} / {cents(m.up.ask)}
        <span className="sub">bid / ask</span>
      </td>
      <td className="r" style={{ fontWeight: 650 }}>
        {m.fair ? pct(m.fair.pUp) : '–'}
      </td>
      <td className="r">
        <EdgeBar edge={m.edgeUp} />
      </td>
      <td className="r">
        <EdgeBar edge={m.edgeDown} />
      </td>
      <td className="r">
        <Sparkline a={tr?.fair ?? []} b={tr?.mid ?? []} colorA="var(--fair)" colorB="var(--market)" />
      </td>
    </tr>
  );
}

export function phaseLabel(p: string): string {
  return p === 'pre-twap' ? 'trading' : p === 'in-twap' ? 'closing average' : 'settling';
}

function mid(m: MarketView): number | null {
  return m.up.bid != null && m.up.ask != null ? (m.up.bid + m.up.ask) / 2 : null;
}

function bestEdge(m: MarketView): number {
  return Math.max(m.edgeUp ?? -1, m.edgeDown ?? -1);
}
