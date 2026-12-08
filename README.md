# Fairtick

**Fair odds and lag tracking for Jupiter Prediction's 5- and 15-minute crypto markets on Solana.**

Every few minutes Jupiter Prediction opens a new "Bitcoin Up or Down" market (and the same for ETH, SOL, XRP, DOGE, BNB and HYPE). Fairtick prices each one from first principles — the settlement rule, the live price, the time left and short-horizon volatility — puts that fair chance of Up next to what the market charges after fees, and measures how long the market's quotes take to catch up when the price jumps. It also keeps score: on every market that resolves, it checks whether its fair value or the market's own price was closer.

Nothing is traded. Rules produce paper fills; wallet views are read-only.

![Live board](docs/screenshots/markets.png)

> Built from scratch during the Solana Foundation **Perps & Prediction Markets** hackathon, **December 6–8, 2026** (first commit 2026-12-06 19:10 PT). See [Built during the hackathon](#built-during-the-hackathon).

**Try it in your browser, nothing to install: [recorded demo](https://waydewan.github.io/fairtick/).** It replays the live app from a recording, has a [30-second challenge](https://waydewan.github.io/fairtick/#/challenge) built from the biggest price jumps of the recording, and [three findings](https://waydewan.github.io/fairtick/#/findings) from the data. Nothing there is live and nothing is traded.

Fairtick also goes where people already are: a read-only [MCP server](mcp/README.md) lets AI agents ask it for fair odds, lag and the scorecard, and a [Chrome extension](extension/README.md) shows Fairtick's fair chance next to Jupiter Prediction's markets.

---

## The problem

Short crypto markets look simple — will BTC be higher at 7:45 than at 7:30? — but the price you pay comes from a thin order book that moves every few seconds, and the settlement rule is more subtle than "price at close vs price at open": the market resolves on **Chainlink's 60-second average price (TWAP) at the end of the window versus the 60-second average at the start**. Working out whether 64¢ for "Up" is cheap or expensive means doing that math, with fees, while the clock runs.

Nobody shows a fair price for these markets, and nobody measures how stale the quotes are. Fairtick does both, in the open, and grades itself.

## Who it is for

- **Traders on Jupiter Prediction** who want a second opinion before they click: is this price fair, and is the quote lagging the move that just happened?
- **Market makers and quants** who want a transparent reference model and a record of how quickly quotes react.
- **Anyone studying prediction-market efficiency**: Fairtick records every second of every market to a local SQLite file.

## What it does

| | |
|---|---|
| **Live board** | Every live Up/Down market with time left, price to beat, current price, bid/ask, fair chance of Up, edge after fees for buying Up or Down, and a two-minute sparkline of fair vs market. |
| **Market detail** | The fair-value breakdown step by step (opening average, expected closing average, volatility, uncertainty left, tails, fee), fair vs market chart with the bid–ask band, price vs the price to beat, and the official settlement rule. |
| **Lag Lab** | Times how long the market takes to cover half of each sharp fair-value move, the lagged correlation of market changes with fair changes, a per-asset table, and the most recent moves. |
| **Scorecard** | On resolved markets: whether Fairtick's own feed reproduces the official result, and the Brier score of the fair value vs the market mid at fixed times before the close and 2 seconds after each sharp move. |
| **Rules & paper fills** | "Buy Up when the edge after fees is at least 5 points and the price is at most 85¢" — checked on every market update, filled on paper against Jupiter's live order book, one fill per rule per window. |
| **Wallet (read-only)** | Connect any Solana wallet (Wallet Standard) or paste a public address to see Jupiter Prediction positions next to Fairtick's fair value. Nothing is signed. |
| **Ask Fairtick** | An assistant that explains a market's fair value and edge, summarizes the lag data and the scorecard. Uses OpenAI when a key is set; otherwise answers with built-in explanations from the same numbers. |
| **MCP server for AI agents** | Four read-only tools (`list_markets`, `get_market`, `lag_summary`, `scorecard`) so Claude or any MCP client can ask your local Fairtick for fair odds, lag and the scorecard. |
| **Chrome extension** | A toolbar popup with every live market's fair chance and edge, and a badge on Jupiter Prediction's own market pages with Fairtick's fair chance for that market. |
| **Recorded demo** | A static replay of the live app for GitHub Pages, with a 30-second challenge built from the biggest price jumps in the recording and three findings from the data. |

| Market detail | Lag Lab and scorecard |
|---|---|
| ![Market detail](docs/screenshots/market-detail.png) | ![Lag Lab](docs/screenshots/lag-lab.png) |
| **Rules & paper fills** | **Ask Fairtick** |
| ![Rules](docs/screenshots/rules.png) | ![Assistant](docs/screenshots/assistant.png) |
| **Chrome extension on a Jupiter Prediction market** | **Extension popup** |
| ![Extension badge on Jupiter Prediction](docs/screenshots/extension-badge.png) | ![Extension popup](docs/screenshots/extension-popup.png) |

## How it works

### Settlement rule

Each market's rules (read from the Jupiter API) say it resolves **Up** if Chainlink's 60-second TWAP at the end of the window is greater than or equal to the 60-second TWAP at the beginning. Fairtick treats "the TWAP at time *t*" as the average over *[t − 60 s, t]* and rebuilds both averages from its own exchange feed. Over the first full day of recording, that reproduced the official result on 2,646 of 2,695 resolved markets (98.2%); the misses were near ties (see [What the recording shows so far](#what-the-recording-shows-so-far)).

### Fair chance of Up

With current price *S*, the opening average *K* (the price to beat), *τ* seconds left and the averaging window *w* = 60 s, under a driftless random walk:

- **Before the closing average starts** (*τ ≥ w*): the closing average is centred on *S*; its variance is that of *τ − 2w/3* seconds of price movement (averaging trims 40 seconds' worth).
- **During the closing average** (*τ < w*): part of the average is already locked in. Expected closing average = *((w − τ)·A + τ·S) / w*, where *A* is the average observed so far; variance equals *τ³ / (3w²)* seconds of movement.
- The distance from *K* is divided by the standard deviation (movement plus a small per-asset buffer for the gap between our feed and Chainlink) and mapped to a probability with a fat-tailed Student-t curve (4 degrees of freedom, scaled to unit variance; a normal curve is an option).

**Volatility** blends a fast estimate (exponentially weighted 15-second moves, 10-minute half-life) 50/50 with two hours of 1-minute candles, with a floor at half a long-run prior per asset.

**Edge** = fair probability − ask − estimated fee. The fee estimate, *0.07 × contracts × p × (1 − p)* rounded up to the cent, matches every row of Jupiter's published fee table. Fairtick also reports the volatility the market's own price implies.

### Lag measurement

A "sharp move" is a change of at least 8 points in the fair chance of Up within 10 seconds. Its time is when the fair value crosses the midpoint of the move; the market has "caught up" when its mid covers half of the move. Fairtick also correlates each second's fair-value change with the market's change from 5 seconds before to 20 seconds after (the peak shows the typical delay), and counts the share of seconds the quote sat 5+ points from fair. Quotes are polled every 2.2 s without an API key (1.1 s with one), so lags are measured to about that resolution.

### What the recording shows so far

From the first full day of recording (December 6, 2026, 19:18 PT to December 7, 19:20 PT; 2,695 resolved markets, 385 per asset):

- **Settlement reproduced:** 2,646 of 2,695 (98.2%). The 49 misses were near ties: our closing average was a median of 1.0 bps from the opening one, and never more than 6.2 bps, close enough for an exchange feed and Chainlink's oracle to land on opposite sides. 19 of the 49 were BNB.
- **Lag:** 21,276 sharp fair-value moves; the market covered half of the move in a median of **4.8 s** (90th percentile 18.1 s); 2,256 moves (11%) were not followed within 45 s. Market changes correlate best with fair changes **4 s** earlier.
- **Right after sharp moves the fair value is closer:** 2 seconds after each move (with more than a minute left), the Brier score was **0.215 for the fair value vs 0.223 for the quote** over 19,729 moves.
- **Otherwise it is a tie, and the final minute belongs to the market:** at fixed checkpoints before the final minute the two score about the same (0.1535 vs 0.1527 over 12,225 checkpoints). In the final minute the market is sharper (0.049 vs 0.042): there it can see the oracle's running average better than any exchange feed. So rules stop 60 s before the close by default, and the board's "best edge" ignores the final minute.
- **Other model settings would not change the picture:** re-pricing the day with a normal curve instead of the fat-tailed one (`npm run reprice`) scores slightly better on both measures, by 0.001 to 0.002, too small a difference to change the default on one day of data.

In other words: a gap between Fairtick and the market is a reason to look, not proof of an edge. Where the two differed by 5 points or more at a checkpoint, the outcome was closer to the fair value 54% of the time (2,807 of 5,176), and the gap means most in the seconds after a sharp move. The scorecard is there so you can see how that changes as data accumulates (`npm run calibration` prints the same report). These numbers come from a single day and will move.

## Why Solana

- **Jupiter Prediction lives on Solana.** Deposits are USDC on Solana, positions belong to a Solana public key, and Jupiter's API returns each order as a Solana transaction for the user's own wallet to sign. That is what makes Fairtick's read-only design possible: a public key is enough to show positions, and a wallet connection never gives Fairtick anything to sign with.
- **Short markets need cheap, fast settlement.** A 5-minute market with $5 tickets only works if an order costs a fraction of a cent and lands in about a second. On Solana it does, so the interesting question becomes the one Fairtick answers: is the price right, and how fast does it adjust?
- **Wallet Standard.** Fairtick uses `@solana/wallet-adapter` with Wallet Standard auto-detection, so any installed Solana wallet works without per-wallet code.
- **Pyth.** The price source is a swappable interface; besides Coinbase's public feed, Fairtick can stream prices from Pyth Hermes (needs a Pyth API key).

## Architecture

```mermaid
flowchart LR
  CB["Coinbase WebSocket<br/>(or Pyth Hermes)"] -->|ticks| PB["Price book<br/>per-second prices, averages, volatility"]
  JUP["Jupiter Prediction API"] -->|"live markets and quotes, every 2.2 s"| ENG["Live engine<br/>fair odds and edges every second"]
  PB --> ENG
  ENG --> LAG["Lag detector"]
  ENG --> PAPER["Paper trader<br/>rules to simulated fills"]
  ENG --> DB[("SQLite<br/>samples, markets, lag events, rules, fills")]
  LAG --> DB
  PAPER --> DB
  DB --> STATS["Lag stats and scorecard"]
  ENG -->|"server-sent events"| WEB["React app"]
  STATS --> WEB
  WEB -->|"public key"| POS["Positions via Jupiter API"]
  WEB -.->|"optional, off by default: unsigned order"| WALLET["User's Solana wallet signs"]
```

- **Server** (`server/`): Node.js and Express. Polls Jupiter's events endpoint within its rate limit, keeps a per-second price book from the price source, computes fair odds every second, records everything to SQLite (`node:sqlite`, no native build), detects lag events, runs paper rules, and streams snapshots to the browser over server-sent events.
- **Shared model** (`shared/`): the fair-odds model, fee estimate and statistics, with unit tests.
- **Web app** (`web/`): React and Vite, hand-drawn SVG charts, hash routing.
- **Scripts** (`scripts/`): the calibration report and the README screenshots.

To add a price source (a CoinGecko module is planned next), implement `PriceSource` in `server/feeds/types.ts` and register it in `server/feeds/registry.ts`; the model, lag recorder and scorecard do not change.

## Run it locally

Requirements: **Node.js 24** (developed and tested on 24.15; 22.13 or newer should work) and npm. No database or build tools to install.

```bash
git clone https://github.com/WaydeWan/fairtick.git
cd fairtick
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm run dev                 # API on :8787 and the web app on http://127.0.0.1:5173
```

Or run a single production server: `npm run serve` (builds the web app, then serves everything on http://127.0.0.1:8787).

Fairtick works with no keys at all. Optional settings in `.env` (values in `.env` override variables already set in your shell):

| Variable | Default | What it does |
|---|---|---|
| `JUPITER_API_KEY` | empty | Free key from [developers.jup.ag](https://developers.jup.ag/portal): quotes every 1.1 s instead of 2.2 s. |
| `OPENAI_API_KEY` | empty | Lets the assistant answer with OpenAI; without it the built-in explanations answer. |
| `OPENAI_MODEL` | `gpt-6.2-sol` | Model for the assistant. |
| `PRICE_SOURCE` | `coinbase` | `coinbase` (public, keyless) or `pyth` (needs `PYTH_API_KEY`). |
| `TAIL_MODEL` | `t4` | `t4` (fat tails) or `normal`. |
| `LAG_THRESHOLD_PP` | `8` | Size of a "sharp" fair move, in points. |
| `ENABLE_ORDER_BUILDER` | `false` | See [Safety](#safety). |
| `PORT` | `8787` | API port. |

Other commands: `npm test` (unit tests), `npm run typecheck`, `npm run calibration` (scorecard report from the local recording), `npm run reprice` (re-prices the recording with other volatility and tail settings and scores each), `npm run screenshots` (regenerates `docs/screenshots` from a running server with a headless Edge or Chrome).

The recording lives in `data/fairtick.db` (git-ignored). Leave the server running for an hour or more to fill Lag Lab and the scorecard.

**AI agents and the browser.** `npm run mcp` starts the read-only MCP server (setup for Claude Code and Claude Desktop in [mcp/README.md](mcp/README.md)). The Chrome extension in `extension/` loads unpacked; see [extension/README.md](extension/README.md). Both read your local Fairtick server and never trade.

**Rebuild the recorded demo.** With the server running, `npm run demo:export` records two minutes of the live stream and saves every view the pages ask for, plus the findings and the challenge, into `demo-data/` (paper fills are saved without outcomes). `npm run demo:build` turns that into `dist-demo/`, a static site that replays it; the hosted copy is the `gh-pages` branch.

## Safety

- **Paper only by default.** Rules record simulated fills against the live order book. No keys, no signing, no funds.
- **Read-only wallet.** Connecting a wallet shares its public key; Fairtick never asks for a signature.
- **Order builder off.** With `ENABLE_ORDER_BUILDER=true`, the wallet page can ask Jupiter's API for an *unsigned* order transaction that you review and sign in your own wallet. Fairtick never holds keys and never signs or sends anything itself. Jupiter rejects buy orders from some regions (for example the US); check that you are allowed to trade before enabling it. This path is not part of the demo.
- **Keys stay local.** API keys are read from the git-ignored `.env` and are never logged.

## Limitations

- Quote freshness is limited by Jupiter's API rate limit (2.2 s keyless, 1.1 s with a free key); there is no streaming endpoint.
- Settlement uses Chainlink's TWAP stream, which Fairtick cannot read; it rebuilds the averages from Coinbase (or Pyth). In the final minute the market is better informed than Fairtick, and the scorecard shows it.
- The volatility model is deliberately simple. Each sample stores the volatility used, so recordings can be re-priced offline to test other settings.
- The fee formula is inferred from Jupiter's published fee table, not from documentation of the formula itself.
- The Pyth source is implemented but was not exercised end to end during the hackathon (it needs a key).

## Project layout

```
server/            API, live engine, price feeds, Jupiter client, storage, assistant
  engine/          live.ts (engine), lag.ts, lagStats.ts, paper.ts, scorecard.ts
  feeds/           coinbase.ts, pyth.ts, priceBook.ts, registry.ts
  jupiter/         client.ts (rate-limited queue), normalize.ts
shared/            fairOdds.ts, fees.ts, stats.ts, assets.ts, types.ts, demo.ts
web/src/           React app: pages/, components/, charts/ (Findings and Challenge are demo pages)
mcp/               read-only MCP server for AI agents
extension/         Chrome extension: fair odds next to Jupiter Prediction
scripts/           calibration.ts, reprice.ts, screenshots.ts, demo-export.ts
test/              unit tests for the model, fees, lag detector and MCP server
```

## Built during the hackathon

All code, text and images in this repository were written from scratch during the Solana Foundation Perps & Prediction Markets hackathon, between December 6 and December 8, 2026. The git history is the record: the first commit is from 2026-12-06 19:10 PT. Nothing was copied from earlier projects. The open-source libraries below are used as published.

## Open-source libraries and data sources

| Library | License | Used for |
|---|---|---|
| [React](https://react.dev) and React DOM | MIT | Web app |
| [Vite](https://vite.dev) and @vitejs/plugin-react | MIT | Dev server and build |
| [TypeScript](https://www.typescriptlang.org) | Apache-2.0 | Types |
| [Express](https://expressjs.com) | MIT | HTTP API |
| [tsx](https://tsx.is) | MIT | Running TypeScript on Node.js |
| [Vitest](https://vitest.dev) | MIT | Unit tests |
| [concurrently](https://github.com/open-cli-tools/concurrently) | MIT | Running server and web together |
| [@solana/wallet-adapter](https://github.com/anza-xyz/wallet-adapter) (base, react, react-ui) | Apache-2.0 | Wallet connection |
| [@solana/web3.js](https://github.com/solana-foundation/solana-web3.js) | MIT | Transactions for the optional order builder |
| [buffer](https://github.com/feross/buffer) | MIT | Browser Buffer polyfill |
| @types/node, @types/react, @types/react-dom, @types/express | MIT | Type definitions |

Data: [Jupiter Prediction API](https://dev.jup.ag) (markets, quotes, order books, positions), [Coinbase Exchange](https://docs.cdp.coinbase.com/exchange) public market data (prices, candles, trades), optionally [Pyth Hermes](https://docs.pyth.network) and the [OpenAI API](https://platform.openai.com).

## License

MIT — see [LICENSE](LICENSE).
