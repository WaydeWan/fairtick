import { useEffect, useRef, useState } from 'react';
import { ASSETS } from '../../../shared/assets';
import type { AssistantReply, MarketView, Snapshot } from '../../../shared/types';
import { api } from '../api';

interface Msg {
  q: string;
  a?: string;
  src?: string;
  err?: string;
}

export function Assistant({ market, snap, onClose }: { market: MarketView | null; snap: Snapshot | null; onClose: () => void }) {
  const [eventId, setEventId] = useState(market?.eventId ?? '');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (market) setEventId(market.eventId);
  }, [market?.eventId]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs]);

  const live = (snap?.markets ?? []).filter((m) => m.status === 'live');
  const selected = live.find((m) => m.eventId === eventId) ?? null;

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setInput('');
    setBusy(true);
    setMsgs((m) => [...m, { q: question }]);
    try {
      const r = await api<AssistantReply>('/api/assistant', {
        method: 'POST',
        body: JSON.stringify({ question, eventId: selected?.eventId ?? null }),
      });
      setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, a: r.answer, src: r.source } : x)));
    } catch (e) {
      setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, err: e instanceof Error ? e.message : String(e) } : x)));
    } finally {
      setBusy(false);
    }
  };

  const suggestions = selected
    ? ['Why is the fair value where it is?', 'Is the market lagging the price right now?', 'What would move this probability the most?']
    : [
        'Summarize the lag data',
        'Which live market has the biggest edge right now?',
        'How accurate is the fair value so far?',
        'How does Fairtick compute fair odds?',
      ];

  return (
    <aside className="drawer" aria-label="AI assistant">
      <div className="drawer-head">
        <h2>Ask Fairtick</h2>
        <span className="muted small">{snap?.features.assistant === 'openai' ? 'OpenAI' : 'built-in explanations'}</span>
        <div className="spacer" />
        <button className="btn ghost small" onClick={onClose} aria-label="Close assistant">
          Close
        </button>
      </div>
      <div className="drawer-body" ref={bodyRef}>
        <div className="field">
          <label htmlFor="ctx">Market in context</label>
          <select id="ctx" className="input" value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">No specific market</option>
            {live.map((m) => (
              <option key={m.eventId} value={m.eventId}>
                {ASSETS[m.asset].symbol} {m.horizon} · {m.title}
              </option>
            ))}
          </select>
        </div>
        {msgs.length === 0 && (
          <p className="muted small" style={{ margin: 0 }}>
            The assistant sees the same numbers as the page: the fair-value breakdown, quotes, fees, and the lag statistics. It explains; it does not
            tell you what to trade.
          </p>
        )}
        {msgs.map((m, i) => (
          <div key={i} className="stack" style={{ gap: 8 }}>
            <div className="msg q">{m.q}</div>
            {m.a && (
              <div className="msg a">
                {m.a}
                <span className="src" title={m.src}>
                  {sourceLabel(m.src)}
                </span>
              </div>
            )}
            {m.err && <div className="msg a error">{m.err}</div>}
            {!m.a && !m.err && <div className="muted small">Thinking…</div>}
          </div>
        ))}
      </div>
      <div className="drawer-foot">
        <div className="suggest">
          {suggestions.map((s) => (
            <button key={s} onClick={() => void ask(s)} disabled={busy}>
              {s}
            </button>
          ))}
        </div>
        <div className="row">
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Ask about a market or the lag data…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void ask(input)}
          />
          <button className="btn primary" onClick={() => void ask(input)} disabled={busy || !input.trim()}>
            Ask
          </button>
        </div>
      </div>
    </aside>
  );
}

/** "openai:gpt-5-mini" -> "OpenAI · gpt-5-mini"; any built-in answer -> "built-in answer" (the reason stays in the tooltip). */
function sourceLabel(src: string | undefined): string {
  if (!src) return '';
  if (src.startsWith('openai:')) return `OpenAI · ${src.slice(7)}`;
  return 'built-in answer';
}