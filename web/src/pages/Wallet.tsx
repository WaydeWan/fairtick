import { useMemo, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { VersionedTransaction } from '@solana/web3.js';
import { ASSETS } from '../../../shared/assets';
import type { PositionView, Snapshot } from '../../../shared/types';
import { api, useJson } from '../api';
import { cents, pct, usd } from '../format';

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function Wallet({ snap }: { snap: Snapshot | null }) {
  const { publicKey } = useWallet();
  const [input, setInput] = useState('');
  const [watched, setWatched] = useState<string | null>(null);
  const [inputErr, setInputErr] = useState<string | null>(null);
  const owner = publicKey?.toBase58() ?? watched;
  const { data, error, loading } = useJson<{ owner: string; positions: PositionView[] }>(
    owner ? `/api/positions?owner=${owner}` : null,
    20_000
  );
  const positions = data?.owner === owner ? data.positions : [];

  const watch = () => {
    const v = input.trim();
    if (!BASE58.test(v)) {
      setInputErr('That is not a Solana address.');
      return;
    }
    setInputErr(null);
    setWatched(v);
  };

  return (
    <div className="stack">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Wallet</h1>
          <p>
            Connect a Solana wallet (or paste any address) to see its Jupiter Prediction positions next to Fairtick's fair value. Read-only:
            connecting only shares your public address; nothing is signed.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <WalletMultiButton />
          <span className="muted">or watch an address</span>
          <input
            className="input"
            style={{ width: 420, maxWidth: '100%' }}
            placeholder="Solana address"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && watch()}
          />
          <button className="btn" onClick={watch}>
            Watch
          </button>
          {watched && !publicKey && (
            <button
              className="btn ghost"
              onClick={() => {
                setWatched(null);
                setInput('');
              }}
            >
              Clear
            </button>
          )}
          {inputErr && <span className="error">{inputErr}</span>}
        </div>
        {owner && (
          <p className="muted small" style={{ marginBottom: 0 }}>
            Showing {publicKey ? 'connected wallet' : 'watched address'} <span className="num">{short(owner)}</span>
          </p>
        )}
      </div>

      <div className="card flush" style={{ opacity: loading && data ? 0.75 : 1 }}>
        <div className="card-head" style={{ padding: '14px 18px 0' }}>
          <h2>Open positions</h2>
          <span className="muted small">from the Jupiter Prediction API · refreshes every 20 s</span>
        </div>
        <div className="table-scroll"><table className="data">
          <thead>
            <tr>
              <th>Market</th>
              <th>Outcome</th>
              <th className="r">Contracts</th>
              <th className="r">Avg price</th>
              <th className="r">Mark</th>
              <th className="r">Fairtick fair</th>
              <th className="r">Value</th>
              <th>Claim</th>
            </tr>
          </thead>
          <tbody>
            {!owner && (
              <tr>
                <td colSpan={8} className="empty">
                  Connect a wallet or watch an address to load positions.
                </td>
              </tr>
            )}
            {owner && error && (
              <tr>
                <td colSpan={8} className="empty error">
                  {error}
                </td>
              </tr>
            )}
            {owner && !error && data?.owner === owner && positions.length === 0 && (
              <tr>
                <td colSpan={8} className="empty">
                  No open Jupiter Prediction positions for this address.
                </td>
              </tr>
            )}
            {positions.map((p) => (
              <tr key={p.pubkey || p.marketId + p.outcome}>
                <td>
                  {p.title}
                  {p.eventId && p.fair != null && (
                    <a className="sub" href={`#/market/${encodeURIComponent(p.eventId)}`}>
                      open in Fairtick →
                    </a>
                  )}
                </td>
                <td>{p.outcome}</td>
                <td className="r">{p.contracts.toFixed(2)}</td>
                <td className="r">{cents(p.avgPriceUsd)}</td>
                <td className="r">{cents(p.markPriceUsd)}</td>
                <td className="r">{p.fair != null ? pct(p.fair) : <span className="faint">not tracked</span>}</td>
                <td className="r">{usd(p.valueUsd)}</td>
                <td>{p.claimable ? 'Claimable' : <span className="muted">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>

      <OrderBuilder snap={snap} />
    </div>
  );
}

/** Off unless the server runs with ENABLE_ORDER_BUILDER=true. Builds an UNSIGNED transaction for the user's wallet. */
function OrderBuilder({ snap }: { snap: Snapshot | null }) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const enabled = snap?.features.orderBuilder ?? false;
  const live = useMemo(() => (snap?.markets ?? []).filter((m) => m.status === 'live' && m.closeSec - snap!.ts / 1000 > 20), [snap]);
  const [eventId, setEventId] = useState('');
  const [side, setSide] = useState<'up' | 'down'>('up');
  const [size, setSize] = useState('5');
  const [built, setBuilt] = useState<{ transaction: string | null; order: any } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  if (!enabled) {
    return (
      <div className="notice small">
        Live order builder: <b>off</b>. Fairtick runs paper fills only. When a developer enables it (ENABLE_ORDER_BUILDER=true), Fairtick can ask
        Jupiter for an unsigned order transaction that you review and sign in your own wallet — Fairtick never holds keys, signs or sends.
      </div>
    );
  }

  const build = async () => {
    setMsg(null);
    setBuilt(null);
    if (!publicKey) return setMsg('Connect a wallet first.');
    try {
      const out = await api<{ transaction: string | null; order: any }>('/api/orders/unsigned', {
        method: 'POST',
        body: JSON.stringify({ owner: publicKey.toBase58(), eventId, side, sizeUsd: Number(size) }),
      });
      setBuilt(out);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  const sign = async () => {
    if (!built?.transaction) return;
    try {
      const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(built.transaction), (c) => c.charCodeAt(0)));
      // The wallet shows the transaction and asks the user to approve it.
      const sig = await sendTransaction(tx, connection);
      setMsg(`Submitted by your wallet: ${sig}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <h2>Live order builder</h2>
        <span className="muted small">unsigned transaction · you sign in your wallet</span>
      </div>
      <div className="form">
        <div className="field">
          <label>Market</label>
          <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">Choose…</option>
            {live.map((m) => (
              <option key={m.eventId} value={m.eventId}>
                {ASSETS[m.asset].symbol} {m.horizon} · {m.title}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Side</label>
          <div className="seg">
            <button className={side === 'up' ? 'on' : ''} onClick={() => setSide('up')}>
              Up
            </button>
            <button className={side === 'down' ? 'on' : ''} onClick={() => setSide('down')}>
              Down
            </button>
          </div>
        </div>
        <div className="field">
          <label>USDC to spend (min $5)</label>
          <input value={size} onChange={(e) => setSize(e.target.value)} />
        </div>
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" onClick={build} disabled={!eventId}>
          Build unsigned transaction
        </button>
        {built?.transaction && (
          <button className="btn primary" onClick={sign}>
            Review &amp; sign in wallet
          </button>
        )}
        {msg && <span className="muted">{msg}</span>}
      </div>
      {built?.order && (
        <p className="muted small">
          Estimated fee {usd(Number(built.order.estimatedTotalFeeUsd) / 1e6)} · max fill price {cents(Number(built.order.maxBuyPriceUsd) / 1e6)}
        </p>
      )}
    </div>
  );
}

function short(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}
