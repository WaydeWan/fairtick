import { useCallback, useEffect, useRef, useState } from 'react';
import { demoFile, type DemoStream } from '../../shared/demo';
import type { LagSummary, PaperFill, Rule, SamplePoint, Snapshot } from '../../shared/types';

/** True in the recorded demo build (`vite build --mode demo`): no server, saved responses only. */
export const DEMO = import.meta.env.VITE_DEMO === '1';
export const DEMO_READONLY = 'This is a recorded demo, so it is read-only. Run Fairtick on your computer to change rules, look up wallets or ask the assistant.';

/** Load a file saved by scripts/demo-export.ts. */
export async function demoJson<T>(name: string): Promise<T> {
  const res = await fetch(`demo-data/${name}`);
  if (!res.ok) throw new Error('Not part of this recording.');
  return (await res.json()) as T;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  if (DEMO) {
    if (init?.method && init.method !== 'GET') throw new Error(DEMO_READONLY);
    if (path.startsWith('/api/positions')) throw new Error(DEMO_READONLY);
    return demoJson<T>(demoFile(path));
  }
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
    if (DEMO) return playRecording(setSnap, setConnected, setFills, setFillTick);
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

/** Demo: replay the recorded stream once a second, in a loop. Returns a cleanup function. */
function playRecording(
  setSnap: (s: Snapshot) => void,
  setConnected: (c: boolean) => void,
  setFills: (f: (prev: PaperFill[]) => PaperFill[]) => void,
  setFillTick: (f: (n: number) => number) => void
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  void demoJson<DemoStream>('stream.json').then((rec) => {
    if (stopped) return;
    const snaps = rec.snapshots as Snapshot[];
    const fills = rec.fills as { ts: number; fill: PaperFill }[];
    if (!snaps.length) return;
    let i = 0;
    const step = () => {
      const s = snaps[i];
      if (i === 0) {
        window.dispatchEvent(new Event('fairtick-demo-loop'));
        setFills(() => []);
      }
      setSnap(s);
      setConnected(true);
      const prevTs = i > 0 ? snaps[i - 1].ts : -Infinity;
      for (const f of fills) {
        if (f.ts > prevTs && f.ts <= s.ts) {
          setFills((prev) => [f.fill, ...prev.filter((x) => x.id !== f.fill.id)].slice(0, 20));
          setFillTick((n) => n + 1);
        }
      }
      i = (i + 1) % snaps.length;
    };
    step();
    timer = setInterval(step, 1000);
  });
  return () => {
    stopped = true;
    if (timer) clearInterval(timer);
  };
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
