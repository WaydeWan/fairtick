import { useEffect, useMemo, useRef, useState } from 'react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import type { MarketView, PaperFill, Snapshot } from '../../shared/types';
import { DEMO, DEMO_READONLY, useLive } from './api';
import { Assistant } from './components/Assistant';
import { DemoBanner } from './components/DemoBanner';
import { Logo } from './components/Logo';
import { StatusPills } from './components/StatusPills';
import { cents, pts } from './format';
import { Challenge } from './pages/Challenge';
import { Findings } from './pages/Findings';
import { LagLab } from './pages/LagLab';
import { MarketDetail } from './pages/MarketDetail';
import { Markets } from './pages/Markets';
import { Rules } from './pages/Rules';
import { Wallet } from './pages/Wallet';
import { ASSETS } from '../../shared/assets';

export type Route =
  | { page: 'markets' }
  | { page: 'market'; eventId: string }
  | { page: 'lag' }
  | { page: 'rules' }
  | { page: 'wallet' }
  | { page: 'findings' }
  | { page: 'challenge' };

function parseHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 'market' && b) return { page: 'market', eventId: decodeURIComponent(b) };
  if (a === 'lag') return { page: 'lag' };
  if (a === 'rules') return { page: 'rules' };
  if (a === 'wallet') return { page: 'wallet' };
  if (DEMO && a === 'findings') return { page: 'findings' };
  if (DEMO && a === 'challenge') return { page: 'challenge' };
  return { page: 'markets' };
}

export const go = (path: string) => {
  window.location.hash = path;
};

/** Short rolling history per market (fair and market mid), built from the live stream. */
export type Trail = Map<string, { fair: (number | null)[]; mid: (number | null)[] }>;
const TRAIL_LEN = 120;

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const { snap, connected, fills, fillTick } = useLive();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const trail = useRef<Trail>(new Map());
  const [toast, setToast] = useState<PaperFill | null>(null);

  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // The demo replay loops: start the rolling history again when it does.
  useEffect(() => {
    const reset = () => trail.current.clear();
    window.addEventListener('fairtick-demo-loop', reset);
    return () => window.removeEventListener('fairtick-demo-loop', reset);
  }, []);

  useEffect(() => {
    if (!snap) return;
    const t = trail.current;
    const live = new Set<string>();
    for (const m of snap.markets) {
      live.add(m.eventId);
      const e = t.get(m.eventId) ?? { fair: [], mid: [] };
      e.fair.push(m.fair ? m.fair.pUp : null);
      e.mid.push(m.up.bid != null && m.up.ask != null ? (m.up.bid + m.up.ask) / 2 : null);
      if (e.fair.length > TRAIL_LEN) e.fair.shift();
      if (e.mid.length > TRAIL_LEN) e.mid.shift();
      t.set(m.eventId, e);
    }
    for (const k of [...t.keys()]) if (!live.has(k)) t.delete(k);
  }, [snap]);

  useEffect(() => {
    if (!fills.length || fillTick === 0) return;
    const f = fills[0];
    if (f.result) return; // settlement updates are not news
    setToast(f);
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [fillTick, fills]);

  const selected: MarketView | null = useMemo(() => {
    if (route.page !== 'market' || !snap) return null;
    return snap.markets.find((m) => m.eventId === route.eventId) ?? null;
  }, [route, snap]);

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#/markets">
          <Logo />
          Fairtick
          <small>fair odds for 5- &amp; 15-min markets</small>
        </a>
        <nav className="nav">
          <a href="#/markets" className={route.page === 'markets' || route.page === 'market' ? 'active' : ''}>
            Markets
          </a>
          <a href="#/lag" className={route.page === 'lag' ? 'active' : ''}>
            Lag Lab
          </a>
          <a href="#/rules" className={route.page === 'rules' ? 'active' : ''}>
            Rules &amp; paper fills
          </a>
          {DEMO ? (
            <>
              <a href="#/findings" className={route.page === 'findings' ? 'active' : ''}>
                Findings
              </a>
              <a href="#/challenge" className={route.page === 'challenge' ? 'active' : ''}>
                30-second challenge
              </a>
            </>
          ) : (
            <a href="#/wallet" className={route.page === 'wallet' ? 'active' : ''}>
              Wallet
            </a>
          )}
        </nav>
        <div className="spacer" />
        <StatusPills snap={snap} connected={connected} />
        {!DEMO && (
          <>
            <button className="btn" onClick={() => setAssistantOpen((v) => !v)} aria-expanded={assistantOpen}>
              Ask AI
            </button>
            <WalletMultiButton />
          </>
        )}
      </header>

      {DEMO && <DemoBanner />}

      <main className="main">
        {route.page === 'markets' && <Markets snap={snap} trail={trail.current} />}
        {route.page === 'market' && (
          <MarketDetail eventId={route.eventId} market={selected} snap={snap} onAsk={() => setAssistantOpen(true)} />
        )}
        {route.page === 'lag' && <LagLab snap={snap} />}
        {route.page === 'rules' && <Rules snap={snap} fillTick={fillTick} />}
        {route.page === 'wallet' && <Wallet snap={snap} />}
        {route.page === 'findings' && <Findings />}
        {route.page === 'challenge' && <Challenge />}
      </main>

      <footer className="footer">
        Fairtick shows model estimates, not advice. Paper fills are simulated; nothing is traded. Prices: Jupiter Prediction API ·{' '}
        {snap ? (snap.model.priceSource === 'pyth' ? 'Pyth Hermes' : 'Coinbase Exchange') : '…'}. Times in Pacific Time.
      </footer>

      {assistantOpen && !DEMO && <Assistant market={selected} snap={snap} onClose={() => setAssistantOpen(false)} />}
      {assistantOpen && DEMO && (
        <div className="toast" role="status" onClick={() => setAssistantOpen(false)}>
          <b>Assistant</b>
          <div className="muted small">{DEMO_READONLY}</div>
        </div>
      )}

      {toast && !(DEMO && (route.page === 'challenge' || route.page === 'findings')) && (
        <div className="toast" role="status">
          <b>Paper fill</b> · {ASSETS[toast.asset].symbol} {toast.horizon} {toast.side === 'up' ? 'Up' : 'Down'} · {toast.contracts} @{' '}
          {cents(toast.price)} · edge {pts(toast.edgeAtFill)}
          <div className="muted small">Rule: {toast.ruleName}</div>
        </div>
      )}
    </div>
  );
}

export type { Snapshot };
