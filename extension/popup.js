// Fairtick fair odds popup: the live Up/Down markets from the local Fairtick server.
// Read-only. Data comes from the background service worker; nothing here trades.
(() => {
  const F = globalThis.FairtickShared;
  const REFRESH_MS = 2000;

  const main = document.getElementById('main');
  const status = document.getElementById('status');
  const statusText = document.getElementById('status-text');
  let state = null;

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

  const clockPT = (sec) =>
    new Date(sec * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Los_Angeles' });

  /** Edge of the better side after the fee, in points: "+4.4 Down". Grey in the final minute. */
  function edgeCell(m, left) {
    if (m.fairUp == null) return el('td', {}, el('span', { class: 'muted' }, 'warming up'));
    const best = F.betterSide(m);
    if (!best) return el('td', {}, el('span', { class: 'muted' }, 'no ask'));
    const value = F.pts(best.edge).replace(' pts', '');
    if (left < F.FINAL_MINUTE) {
      return el(
        'td',
        { class: 'muted', title: "Final minute: the market can see the oracle's running average, so Fairtick's edge is not reliable." },
        value,
        el('span', { class: 'side' }, best.side)
      );
    }
    return el(
      'td',
      { title: `${F.pts(best.edge)} for ${best.side}: fair chance minus ask minus Jupiter's estimated fee` },
      el('span', { class: best.edge >= 0 ? 'pos' : 'neg' }, value),
      el('span', { class: 'side' }, best.side)
    );
  }

  function row(m, now) {
    const left = m.closeSec - now;
    return el(
      'tr',
      { title: m.title },
      el('td', {}, el('span', { class: 'sym' }, F.symbol(m.asset)), el('span', { class: 'tag' }, m.horizon)),
      el('td', {}, F.countdown(left)),
      el('td', { class: 'fair' }, m.fairUp == null ? el('span', { class: 'muted' }, '–') : F.pct(m.fairUp)),
      el('td', {}, F.cents(m.upAsk)),
      el('td', {}, F.cents(m.downAsk)),
      edgeCell(m, left)
    );
  }

  function render() {
    if (!state) return;
    if (!state.ok) {
      status.className = 'status off';
      statusText.textContent = state.slow ? 'waiting' : 'offline';
      main.replaceChildren(el('p', { class: 'offline' }, state.slow ? F.SLOW : F.OFFLINE));
      return;
    }
    const now = F.serverNow(state);
    const age = Math.max(0, Math.round((Date.now() - state.receivedAt) / 1000));
    const live = F.liveMarkets(state, now);
    const ages = live.map((m) => F.quoteAge(m, now)).filter((a) => a != null);
    const quoteAge = ages.length ? Math.min(...ages) : null;
    if (quoteAge != null && quoteAge > F.STALE_S) {
      // Fairtick answers, but its last Jupiter quotes are old: say so instead of looking live.
      status.className = 'status warn';
      statusText.textContent = `Jupiter quotes ${Math.round(quoteAge)}s old`;
    } else {
      status.className = 'status live';
      statusText.textContent = age <= 1 ? 'live' : `updated ${age}s ago`;
    }
    if (!live.length) {
      main.replaceChildren(el('p', { class: 'empty' }, 'No live markets right now. Jupiter lists new windows every 5 minutes.'));
      return;
    }

    const parts = [];
    const [top] = F.topEdges(state, now, 1);
    parts.push(
      el(
        'div',
        { class: 'summary' },
        el('span', { class: 'label' }, 'Best edge now '),
        el(
          'span',
          { class: 'value' },
          top ? `${F.symbol(top.m.asset)} ${top.m.horizon} · ${top.best.side} · ${F.pts(top.best.edge)}` : '–'
        ),
        el('div', { class: 'note' }, "Edge = fair chance − ask − Jupiter's fee, in points. Final minute excluded (grey)."),
        quoteAge != null && quoteAge > F.STALE_S
          ? el('div', { class: 'warn-note' }, `Fairtick's last Jupiter quotes are ${Math.round(quoteAge)}s old, so these edges may be out of date.`)
          : null
      )
    );

    for (const h of ['5m', '15m']) {
      const rows = live
        .filter((m) => m.horizon === h)
        .sort((a, b) => a.closeSec - b.closeSec || F.symbol(a.asset).localeCompare(F.symbol(b.asset)));
      if (!rows.length) continue;
      parts.push(
        el(
          'section',
          {},
          el(
            'div',
            { class: 'sec-head' },
            el('h2', {}, h === '5m' ? '5-minute markets' : '15-minute markets'),
            el('span', {}, `${clockPT(rows[0].beginSec)}–${clockPT(rows[0].closeSec)} PT`)
          ),
          el(
            'table',
            {},
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', {}, 'Market'),
                el('th', {}, 'Left'),
                el('th', { title: "Fairtick's fair chance that the price ends Up" }, 'Fair Up'),
                el('th', { title: 'Price to buy Up (ask), in cents' }, 'Up ask'),
                el('th', { title: 'Price to buy Down (ask), in cents' }, 'Down ask'),
                el('th', { title: "Edge of the better side after Jupiter's estimated fee, in percentage points" }, 'Edge after fee')
              )
            ),
            el('tbody', {}, rows.map((m) => row(m, now)))
          )
        )
      );
    }
    main.replaceChildren(...parts);
  }

  async function refresh() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'fairtick:state' });
      state = res && typeof res === 'object' ? res : { ok: false };
    } catch {
      state = { ok: false };
    }
    render();
  }

  document.getElementById('open').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.sendMessage({ type: 'fairtick:open' }).finally(() => window.close());
  });

  refresh();
  setInterval(refresh, REFRESH_MS);
  setInterval(render, 1000);
})();
