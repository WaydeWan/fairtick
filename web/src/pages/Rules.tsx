import { useEffect, useState } from 'react';
import { ASSETS, ASSET_IDS, type AssetId } from '../../../shared/assets';
import type { Horizon, PaperFill, Rule, Snapshot } from '../../../shared/types';
import { api, DEMO, useJson } from '../api';
import { cents, clock, pct, pts, usd } from '../format';

interface Draft {
  name: string;
  assets: AssetId[];
  horizons: Horizon[];
  side: 'up' | 'down' | 'either';
  minEdgePts: string;
  maxPriceCents: string;
  sizeUsd: string;
  minSecsLeft: string;
  maxSecsLeft: string;
}

const EMPTY: Draft = {
  name: '',
  assets: [],
  horizons: [],
  side: 'either',
  minEdgePts: '5',
  maxPriceCents: '85',
  sizeUsd: '10',
  minSecsLeft: '60',
  maxSecsLeft: '900',
};

export function Rules({ snap, fillTick }: { snap: Snapshot | null; fillTick: number }) {
  const rules = useJson<Rule[]>('/api/rules');
  const fills = useJson<PaperFill[]>('/api/fills', 10_000, [fillTick]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showOutcomes, setShowOutcomes] = useState(false);

  useEffect(() => {
    const raw = sessionStorage.getItem('fairtick.rulePrefill');
    if (!raw) return;
    sessionStorage.removeItem('fairtick.rulePrefill');
    try {
      const p = JSON.parse(raw) as Partial<Draft>;
      setDraft((d) => ({ ...d, ...p }));
    } catch {
      /* ignore */
    }
  }, []);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async () => {
    setErr(null);
    setSaving(true);
    try {
      await api<Rule>('/api/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: draft.name,
          assets: draft.assets,
          horizons: draft.horizons,
          side: draft.side,
          minEdge: Number(draft.minEdgePts) / 100,
          maxPrice: Number(draft.maxPriceCents) / 100,
          sizeUsd: Number(draft.sizeUsd),
          minSecsLeft: Number(draft.minSecsLeft),
          maxSecsLeft: Number(draft.maxSecsLeft),
        }),
      });
      setDraft(EMPTY);
      await rules.reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const setEnabled = async (r: Rule, enabled: boolean) => {
    await api(`/api/rules/${r.id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
    await rules.reload();
  };
  const remove = async (r: Rule) => {
    await api(`/api/rules/${r.id}`, { method: 'DELETE' });
    await rules.reload();
  };

  const list = fills.data ?? [];
  const openCount = list.filter((f) => !f.result).length;

  return (
    <div className="stack">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Rules &amp; paper fills</h1>
          <p>
            Write a rule like "buy Up when the edge after fees is at least 5 points and the price is at most 85¢". Fairtick checks it on every
            market update and records a simulated fill against the live order book. Nothing is traded.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>New rule</h2>
        </div>
        <div className="form">
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>Assets (none selected = all)</label>
            <div className="chips">
              {ASSET_IDS.map((a) => (
                <button key={a} className={`chip ${draft.assets.includes(a) ? 'on' : ''}`} onClick={() => setDraft({ ...draft, assets: toggle(draft.assets, a) })}>
                  {ASSETS[a].symbol}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Window</label>
            <div className="chips">
              {(['5m', '15m'] as const).map((h) => (
                <button key={h} className={`chip ${draft.horizons.includes(h) ? 'on' : ''}`} onClick={() => setDraft({ ...draft, horizons: toggle(draft.horizons, h) })}>
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Side</label>
            <div className="seg">
              {(['either', 'up', 'down'] as const).map((s) => (
                <button key={s} className={draft.side === s ? 'on' : ''} onClick={() => setDraft({ ...draft, side: s })}>
                  {s === 'either' ? 'Either' : s === 'up' ? 'Up' : 'Down'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="minEdge">Minimum edge after fees (points)</label>
            <input id="minEdge" inputMode="decimal" value={draft.minEdgePts} onChange={(e) => setDraft({ ...draft, minEdgePts: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="maxPrice">Highest price to pay (¢)</label>
            <input id="maxPrice" inputMode="decimal" value={draft.maxPriceCents} onChange={(e) => setDraft({ ...draft, maxPriceCents: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="size">Size per fill (USD, min $5)</label>
            <input id="size" inputMode="decimal" value={draft.sizeUsd} onChange={(e) => setDraft({ ...draft, sizeUsd: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="minLeft">Only with at least … seconds left</label>
            <input id="minLeft" inputMode="numeric" value={draft.minSecsLeft} onChange={(e) => setDraft({ ...draft, minSecsLeft: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="maxLeft">… and at most … seconds left</label>
            <input id="maxLeft" inputMode="numeric" value={draft.maxSecsLeft} onChange={(e) => setDraft({ ...draft, maxSecsLeft: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="name">Name (optional)</label>
            <input id="name" value={draft.name} placeholder="e.g. BTC lag catcher" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save rule (paper)'}
          </button>
          {err && <span className="error">{err}</span>}
          <div className="spacer" />
          <span className="muted small">
            One fill per rule per market window. Fills walk Jupiter's order book; if the edge is gone by then, no fill. Rules stop at 60 s
            left by default: in the final minute the market can see the oracle's running average better than Fairtick can.
          </span>
        </div>
      </div>

      <div className="card flush">
        <div className="card-head" style={{ padding: '14px 18px 0' }}>
          <h2>Rules</h2>
          <span className="muted small">{(rules.data ?? []).filter((r) => r.enabled).length} active</span>
        </div>
        <div className="table-scroll"><table className="data">
          <thead>
            <tr>
              <th>On</th>
              <th>Rule</th>
              <th>Markets</th>
              <th className="r">Min edge</th>
              <th className="r">Max price</th>
              <th className="r">Size</th>
              <th className="r">Time left</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(rules.data ?? []).map((r) => (
              <tr key={r.id}>
                <td>
                  <button className={`switch ${r.enabled ? 'on' : ''}`} aria-label={r.enabled ? 'Disable rule' : 'Enable rule'} onClick={() => setEnabled(r, !r.enabled)} />
                </td>
                <td>{r.name}</td>
                <td className="muted">
                  {r.assets.length ? r.assets.map((a) => ASSETS[a].symbol).join(', ') : 'All assets'} · {r.horizons.length ? r.horizons.join(', ') : '5m, 15m'} ·{' '}
                  {r.side === 'either' ? 'better side' : r.side === 'up' ? 'Up' : 'Down'}
                </td>
                <td className="r">{pts(r.minEdge, 0)}</td>
                <td className="r">{cents(r.maxPrice)}</td>
                <td className="r">{usd(r.sizeUsd)}</td>
                <td className="r">
                  {r.minSecsLeft}–{r.maxSecsLeft} s
                </td>
                <td className="r">
                  <button className="btn ghost small" onClick={() => remove(r)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {rules.data && rules.data.length === 0 && (
              <tr>
                <td colSpan={8} className="empty">
                  No rules yet.
                </td>
              </tr>
            )}
          </tbody>
        </table></div>
      </div>

      <div className="card flush">
        <div className="card-head" style={{ padding: '14px 18px 0' }}>
          <h2>Paper fills</h2>
          <span className="muted small">
            {DEMO ? `${list.length} simulated (latest first)` : `${list.length} simulated · ${openCount} waiting for settlement`}
          </span>
          <div className="spacer" />
          {DEMO ? (
            <span className="muted small">Recorded demo: outcomes are not shown here.</span>
          ) : (
            <label className="row muted small" style={{ cursor: 'pointer' }}>
              <button className={`switch ${showOutcomes ? 'on' : ''}`} onClick={() => setShowOutcomes((v) => !v)} aria-label="Show settled outcomes" />
              Show settled outcomes
            </label>
          )}
        </div>
        <div className="table-scroll"><table className="data">
          <thead>
            <tr>
              <th>Time</th>
              <th>Market</th>
              <th>Side</th>
              <th className="r">Contracts</th>
              <th className="r">Avg price</th>
              <th className="r">Fee</th>
              <th className="r">Total</th>
              <th className="r">Fair at fill</th>
              <th className="r">Edge at fill</th>
              <th>Fill</th>
              {showOutcomes && <th>Outcome</th>}
              {showOutcomes && <th className="r">Payout</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((f) => (
              <tr key={f.id}>
                <td className="nowrap">{clock(f.ts)}</td>
                <td>
                  {ASSETS[f.asset].symbol} <span className="muted">{f.horizon}</span>
                  <span className="sub">{f.secsLeft}s left · {f.ruleName}</span>
                </td>
                <td>{f.side === 'up' ? 'Up' : 'Down'}</td>
                <td className="r">{f.contracts.toFixed(2)}</td>
                <td className="r">{cents(f.price)}</td>
                <td className="r">{usd(f.feeUsd)}</td>
                <td className="r">{usd(f.totalUsd)}</td>
                <td className="r">{pct(f.fairAtFill)}</td>
                <td className="r">{pts(f.edgeAtFill)}</td>
                <td className="muted">{f.fillModel === 'book' ? 'order book' : 'top of book'}</td>
                {showOutcomes && <td>{f.result ? (f.result === 'up' ? 'Up won' : 'Down won') : <span className="muted">pending</span>}</td>}
                {showOutcomes && <td className="r">{f.payoutUsd != null ? usd(f.payoutUsd) : '–'}</td>}
              </tr>
            ))}
            {fills.data && list.length === 0 && (
              <tr>
                <td colSpan={showOutcomes ? 12 : 10} className="empty">
                  No paper fills yet. {snap && snap.markets.length ? 'Rules fire when a live market meets them.' : ''}
                </td>
              </tr>
            )}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}
