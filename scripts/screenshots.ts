// Takes the README screenshots from a running Fairtick server with a headless
// Edge/Chrome over the DevTools protocol (no extra dependencies).
//
// Usage: npm run build && npm start   (in one terminal)
//        npx tsx scripts/screenshots.ts [--base http://127.0.0.1:8787] [--browser <path>]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = arg('base', 'http://127.0.0.1:8787');
const outDir = resolve(process.cwd(), 'docs', 'screenshots');
const candidates = [
  arg('browser', ''),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const browserPath = candidates.find((p) => existsSync(p));
if (!browserPath) {
  console.error('No Edge or Chrome found; pass --browser <path>.');
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'fairtick-shots-'));
const proc = spawn(
  browserPath,
  ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore' }
);

async function pageSocketUrl(): Promise<string> {
  for (let i = 0; i < 50; i++) {
    try {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  throw new Error('browser did not start');
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const ws = new WebSocket(await pageSocketUrl());
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let nextId = 1;
  const pending = new Map<number, (v: any) => void>();
  ws.onmessage = (e) => {
    const msg = JSON.parse(String(e.data));
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)!(msg.result ?? msg.error);
      pending.delete(msg.id);
    }
  };
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((r) => {
      const id = nextId++;
      pending.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression: string) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const shoot = async (name: string, hash: string, opts: { wait?: number; before?: string; fullPage?: boolean } = {}) => {
    await send('Page.navigate', { url: `${base}/${hash}` });
    await sleep(opts.wait ?? 5000);
    if (opts.before) {
      await evaluate(opts.before);
      await sleep(2500);
    }
    let clip: Record<string, number> | undefined;
    if (opts.fullPage) {
      const h = Number(await evaluate('document.documentElement.scrollHeight')) || 900;
      clip = { x: 0, y: 0, width: 1440, height: Math.min(h, 4000), scale: 1 };
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!opts.fullPage, ...(clip ? { clip } : {}) });
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
    console.log(`saved docs/screenshots/${name}.png`);
  };

  const state = (await (await fetch(`${base}/api/state`)).json()) as { markets: { eventId: string; asset: string; horizon: string; status: string; closeSec: number }[] };
  const now = Date.now() / 1000;
  const detail =
    state.markets.find((m) => m.status === 'live' && m.asset === 'btc' && m.horizon === '15m' && m.closeSec - now > 240) ??
    state.markets.find((m) => m.status === 'live' && m.closeSec - now > 120);

  await shoot('markets', '#/markets');
  if (detail) await shoot('market-detail', `#/market/${encodeURIComponent(detail.eventId)}`, { wait: 6000 });
  await shoot('lag-lab', '#/lag', { wait: 6000, fullPage: true });
  await shoot('rules', '#/rules');
  await shoot('assistant', '#/markets', {
    before: `(() => {
      const ask = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Ask AI');
      ask && ask.click();
      return new Promise((r) => setTimeout(() => {
        const s = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('How accurate'));
        s && s.click();
        // Wait for the answer (a model can take a while), at most a minute.
        const t0 = Date.now();
        const poll = () => (!document.body.innerText.includes('Thinking') || Date.now() - t0 > 60000 ? r(true) : setTimeout(poll, 500));
        setTimeout(poll, 1000);
      }, 500));
    })()`,
  });
  await shoot('wallet', '#/wallet');
  ws.close();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => proc.kill());
