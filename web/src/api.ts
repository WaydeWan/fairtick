import { useCallback, useEffect, useRef, useState } from 'react';
import type { LagSummary, PaperFill, Rule, SamplePoint, Snapshot } from '../../shared/types';

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** Live snapshot over server-sent events, with automatic reconnect. */
export function useLive(): { snap: Snapshot | null; connected: boolean; fills: PaperFill[]; fillTick: number } {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [fills, setFills] = useState<PaperFill[]>([]);
  const [fillTick, setFillTick] = useState(0);
  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    // The server sends a snapshot every second. If the stream goes quiet (for example a dev
    // proxy keeps a dead connection open after a server restart), reconnect.
    let lastMsg = Date.now();
    const reconnect = () => {
      lastMsg = Date.now(); // give the new connection a full grace period
      setConnected(false);
      es?.close();
      if (retry) clearTimeout(retry);
      if (!closed) retry = setTimeout(open, 2000);
    };
    const open = () => {
      lastMsg = Date.now();
      es = new EventSource('/api/stream');
      es.addEventListener('open', () => setConnected(true));
      es.addEventListener('snapshot', (e) => {
        lastMsg = Date.now();
        setSnap(JSON.parse((e as MessageEvent).data));
      });
      es.addEventListener('fill', (e) => {
        const f = JSON.parse((e as MessageEvent).data) as PaperFill;
        setFills((prev) => [f, ...prev.filter((x) => x.id !== f.id)].slice(0, 20));
        setFillTick((n) => n + 1);
      });
      es.addEventListener('error', reconnect);
    };
    open();
    const watchdog = setInterval(() => {
      if (Date.now() - lastMsg > 8000) reconnect();
    }, 2000);
    return () => {
      closed = true;
      clearInterval(watchdog);
      if (retry) clearTimeout(retry);
      es?.close();
    };
  }, []);
  return { snap, connected, fills, fillTick };
}

/** Fetch JSON, optionally refreshing on an interval. Keeps the previous value while reloading. */
export function useJson<T>(path: string | null, refreshMs?: number, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const pathRef = useRef(path);
  pathRef.current = path;
  const load = useCallback(async () => {
    const p = pathRef.current;
    if (!p) return;
    setLoading(true);
    try {
      const d = await api<T>(p);
      if (pathRef.current === p) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    if (!refreshMs) return;
    const id = setInterval(() => void load(), refreshMs);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, refreshMs, load, ...deps]);
  return { data, error, loading, reload: load, setData };
}

export type { LagSummary, PaperFill, Rule, SamplePoint, Snapshot };
