// Fairtick fair odds: a small read-only badge on Jupiter Prediction pages.
//
// It reads only this tab's address (and, as a fallback, the tab title). It never clicks
// or reads the page's buttons, wallets, cookies or storage, and makes no network calls:
// the background service worker fetches from the local Fairtick server.
(() => {
  if (globalThis.__fairtickBadgeLoaded) return;
  globalThis.__fairtickBadgeLoaded = true;

  const F = globalThis.FairtickShared;
  const FETCH_EVERY_S = 3;

  let state = null;
  let dismissed = false;
  let timer = null;
  let tick = 0;
  let lastHref = location.href;
  let titleAtNav = null; // title when the address last changed inside the page (null = first load)
  let host = null;
  let body = null;

  // ---- what is this tab showing?

  function pageContext() {
    let parts = [];
    try {
      parts = new URL(location.href).pathname.split('/').filter(Boolean);
    } catch {
      return { onPrediction: false, seg: null };
    }
    const i = parts.indexOf('prediction');
    if (i < 0) return { onPrediction: false, seg: null };
    let seg = parts[i + 1] || null;
    try {
      seg = seg ? decodeURIComponent(seg) : null;
    } catch {
      // keep it as it is
    }
    return { onPrediction: true, seg };
  }

  /** Jupiter event pages live at /prediction/<eventId>, e.g. /prediction/POLY-1523545. */
  const looksLikeEventId = (seg) => Boolean(seg) && /\d/.test(seg) && /^[A-Za-z]+-[A-Za-z0-9-]+$/.test(seg);

  function identify(ctx) {
    const seg = ctx.seg ? ctx.seg.toLowerCase() : null;
    if (seg) {
      const m = state.markets.find(
        (x) => x.eventId.toLowerCase() === seg || x.upMarketId.toLowerCase() === seg || x.downMarketId.toLowerCase() === seg
      );
      if (m) return m;
    }
    // Fallback: Jupiter titles an event tab "<event title> Odds & Predictions | Jupiter".
    // Skip it while the title may still belong to the previous page.
    const title = document.title || '';
    if (title && (titleAtNav === null || title !== titleAtNav)) {
      const m = state.markets.find((x) => x.title.length > 10 && title.startsWith(x.title));
      if (m) return m;
    }
    return null;
  }

  // ---- DOM (closed shadow root, so the page's styles and scripts stay out)

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else node.setAttribute(k, v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  const CSS = `
    .card { width: 276px; box-sizing: border-box; background: #191919; color: #efefef; border: 1px solid rgba(255,255,255,0.18);
      border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,0.45); padding: 10px 12px 9px;
      font: 12.5px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums; text-align: left; }
    .head { display: flex; align-items: center; gap: 7px; margin-bottom: 6px; }
    .head svg { width: 18px; height: 18px; flex: none; }
    .head b { font-size: 13px; }
    .head .ctx { color: #9c9c9c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .x { margin-left: auto; flex: none; width: 22px; height: 22px; border: 0; border-radius: 6px; background: transparent;
      color: #9c9c9c; font: 16px/1 system-ui, sans-serif; cursor: pointer; padding: 0; }
    .x:hover { background: #2a2a2a; color: #efefef; }
    .big { font-size: 22px; font-weight: 700; line-height: 1.15; }
    .label { color: #9c9c9c; font-size: 11.5px; }
    .line { display: flex; justify-content: space-between; gap: 8px; margin-top: 4px; }
    .line span:last-child { text-align: right; }
    .pos { color: #338ced; font-weight: 650; }
    .neg { color: #eb6263; font-weight: 650; }
    .muted { color: #737373; }
    .warn { color: #fbb315; font-size: 11.5px; margin-top: 3px; }
    .note { color: #9c9c9c; margin-bottom: 4px; }
    .list { margin: 2px 0 0; padding: 0; list-style: none; }
    .list li { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; border-top: 1px solid rgba(255,255,255,0.08); }
    .list li:first-child { border-top: 0; }
    a.open { display: inline-block; margin-top: 8px; color: #338ced; text-decoration: none; font-weight: 600; cursor: pointer; }
    a.open:hover { text-decoration: underline; }
    .gap { margin-top: 3px; }
    .foot { margin-top: 7px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.1); color: #737373; font-size: 10.5px; }
  `;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function mark() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 32 32');
    svg.setAttribute('aria-hidden', 'true');
    const parts = [
      ['rect', { width: '32', height: '32', rx: '8', fill: '#2a2a2a' }],
      ['path', { d: 'M7 17.5l5.5 5.5', stroke: '#e76624', 'stroke-width': '3.5', 'stroke-linecap': 'round' }],
      ['path', { d: 'M12.5 23L25 9', stroke: '#338ced', 'stroke-width': '3.5', 'stroke-linecap': 'round' }],
    ];
    for (const [tag, attrs] of parts) {
      const n = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      svg.append(n);
    }
    return svg;
  }

  let headCtx = null;

  function ensureHost() {
    if (host) {
      if (!host.isConnected) (document.body || document.documentElement).append(host);
      return;
    }
    host = document.createElement('fairtick-badge');
    for (const [k, v] of Object.entries({
      all: 'initial',
      position: 'fixed',
      right: '16px',
      bottom: '16px',
      'z-index': '2147483646',
      display: 'block',
    })) {
      host.style.setProperty(k, v, 'important');
    }
    const shadow = host.attachShadow({ mode: 'closed' });
    const close = el('button', { class: 'x', type: 'button', title: 'Hide until this page reloads', 'aria-label': 'Dismiss' }, '×');
    close.addEventListener('click', dismiss);
    headCtx = el('span', { class: 'ctx' }, 'fair odds');
    body = el('div', { class: 'body' });
    // A constructed style sheet is not inline CSS, so a strict page policy cannot block it.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
    shadow.append(
      el(
        'div',
        { class: 'card', role: 'complementary', 'aria-label': 'Fairtick fair odds' },
        el('div', { class: 'head' }, mark(), el('b', {}, 'Fairtick'), headCtx, close),
        body,
        el('div', { class: 'foot' }, F.DISCLAIMER)
      )
    );
    (document.body || document.documentElement).append(host);
  }

  function openLink(text, eventId) {
    const a = el('a', { class: 'open', href: 'http://127.0.0.1:8787/' }, text);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      send({ type: 'fairtick:open', eventId: eventId || undefined });
    });
    return a;
  }

  function topEdgesBlock(now, heading) {
    const top = F.topEdges(state, now, 3);
    const ages = top.map(({ m }) => F.quoteAge(m, now)).filter((a) => a != null);
    const staleS = ages.length && Math.min(...ages) > F.STALE_S ? Math.round(Math.min(...ages)) : null;
    const items = top.map(({ m, best }) =>
      el(
        'li',
        { title: m.title },
        el('span', {}, `${F.symbol(m.asset)} ${m.horizon} · ${best.side} side`),
        el('span', {}, el('span', { class: best.edge >= 0 ? 'pos' : 'neg' }, F.pts(best.edge)), el('span', { class: 'muted' }, ` · ${F.countdown(m.closeSec - now)}`))
      )
    );
    return [
      el('div', { class: 'label' }, heading),
      items.length ? el('ul', { class: 'list' }, items) : el('div', { class: 'muted' }, 'No priced markets outside the final minute right now.'),
      el('div', { class: 'label gap' }, "Edge after Jupiter's estimated fee · final minute excluded"),
      staleS != null ? el('div', { class: 'warn' }, `Jupiter quotes are ${staleS}s old; edges may be out of date.`) : null,
      openLink('Open Fairtick ↗'),
    ].filter(Boolean); // replaceChildren would turn null into text
  }

  function render() {
    if (dismissed) return;
    const ctx = pageContext();
    if (!ctx.onPrediction) {
      if (host) host.style.setProperty('display', 'none', 'important');
      return;
    }
    ensureHost();
    host.style.setProperty('display', 'block', 'important');

    if (!state) {
      headCtx.textContent = 'fair odds';
      body.replaceChildren(el('div', { class: 'muted' }, 'Connecting to your local Fairtick…'));
      return;
    }
    if (!state.ok) {
      headCtx.textContent = 'fair odds';
      body.replaceChildren(el('div', {}, state.slow ? F.SLOW : F.OFFLINE));
      return;
    }

    const now = F.serverNow(state);
    const m = identify(ctx);

    if (m && m.status === 'live' && m.closeSec > now) {
      const left = m.closeSec - now;
      const best = F.betterSide(m);
      let edgeLine;
      if (m.fairUp == null) edgeLine = el('span', { class: 'muted' }, 'warming up');
      else if (!best) edgeLine = el('span', { class: 'muted' }, 'no ask');
      else if (left < F.FINAL_MINUTE)
        edgeLine = el('span', { class: 'muted', title: "In the final minute the market can see the oracle's running average." }, 'final minute: not reliable');
      else edgeLine = el('span', {}, el('span', { class: best.edge >= 0 ? 'pos' : 'neg' }, F.pts(best.edge)), ` · ${best.side} side`);

      const qAge = F.quoteAge(m, now);
      const stale = qAge != null && qAge > F.STALE_S;
      headCtx.textContent = `· ${F.symbol(m.asset)} ${m.horizon} · ${F.countdown(left)} left`;
      body.replaceChildren(
        el('div', { class: 'label' }, "Fairtick's fair chance of Up"),
        el('div', { class: 'big' }, m.fairUp == null ? 'warming up' : F.pct(m.fairUp)),
        el('div', { class: 'line' }, el('span', { class: 'label' }, stale ? `Market ask · ${Math.round(qAge)}s old` : 'Market ask'), el('span', {}, `Up ${F.cents(m.upAsk)} · Down ${F.cents(m.downAsk)}`)),
        el('div', { class: 'line' }, el('span', { class: 'label' }, 'Edge after fee'), edgeLine),
        openLink('Open in Fairtick ↗', m.eventId)
      );
      return;
    }

    headCtx.textContent = 'fair odds';
    if (m) {
      const settled = m.result ? `Settled ${m.result === 'up' ? 'Up' : 'Down'}.` : 'Waiting for the result.';
      body.replaceChildren(
        el('div', { class: 'note' }, `${F.symbol(m.asset)} ${m.horizon} has closed. ${settled}`),
        ...topEdgesBlock(now, 'Top edges right now')
      );
    } else if (looksLikeEventId(ctx.seg)) {
      body.replaceChildren(
        el('div', { class: 'note' }, 'Fairtick has no live price for this market. It prices the 5- and 15-minute crypto Up/Down markets.'),
        ...topEdgesBlock(now, 'Top edges right now')
      );
    } else {
      body.replaceChildren(...topEdgesBlock(now, 'Top edges right now'));
    }
  }

  // ---- data, via the background service worker

  function contextAlive() {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  async function send(msg) {
    if (!contextAlive()) return stop();
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch {
      if (!contextAlive()) stop(); // the extension was reloaded or removed
      return null;
    }
  }

  async function refresh() {
    const res = await send({ type: 'fairtick:state' });
    if (dismissed) return;
    state = res && typeof res === 'object' && 'ok' in res ? res : { ok: false };
    render();
  }

  function onTick() {
    if (dismissed) return;
    tick++;
    if (location.href !== lastHref) {
      lastHref = location.href;
      titleAtNav = document.title;
      render();
      if (pageContext().onPrediction && !document.hidden) refresh();
      return;
    }
    if (!pageContext().onPrediction || document.hidden) return;
    if (tick % FETCH_EVERY_S === 0) refresh();
    else render();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (host) host.remove();
    return null;
  }

  function dismiss() {
    dismissed = true;
    stop();
  }

  render();
  refresh();
  timer = setInterval(onTick, 1000);
})();
