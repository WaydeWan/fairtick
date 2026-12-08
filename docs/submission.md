# Submission copy (draft)

Numbers are from the first full day of recording (December 6, 2026, 19:18 PT to December 7, 19:20 PT). The submission form on the hackathon site holds this text and the links below.

## Project name

Fairtick

## One-line description

Fair odds, lag tracking and a public scorecard for Jupiter Prediction's 5- and 15-minute crypto Up/Down markets on Solana.

## Short description (about 50 words)

Fairtick prices every live Jupiter Prediction "Up or Down" crypto market from its settlement rule (Chainlink's 60-second average at the end vs the start), the live price, time left and volatility. It shows the edge after fees, times how long quotes lag sharp moves, runs paper rules against the live order book, and grades itself on every resolved market.

## Long description

**The problem.** Jupiter Prediction opens a new 5- and 15-minute "Up or Down" market for BTC, ETH, SOL, XRP, DOGE, BNB and HYPE every few minutes. The price you pay comes from a thin order book, and the settlement rule is subtle: a market resolves Up if Chainlink's 60-second average price at the end of the window is at or above the 60-second average at the start. Deciding whether 64¢ is cheap means doing that math, with fees, while the clock runs. Nobody shows a fair price for these markets, and nobody measures how stale the quotes are.

**Try it.** A recorded demo runs in any browser with nothing to install: https://waydewan.github.io/fairtick/ . It replays the live app, has a 30-second challenge built from the biggest price jumps of the recording (guess the fair chance before the market's quote catches up), and three findings from the data. One of them: over the 37-hour recording, whenever Fairtick and the market's price were 5 points or more apart, the result landed closer to Fairtick 56.5% of the time (4,760 of 8,420 checkpoints).

**What Fairtick does.**
- A live board of every Up/Down market: price to beat, current price, bid/ask, Fairtick's fair chance of Up, and the edge after Jupiter's fee for buying either side.
- A market page that shows how the fair value is built, step by step, with fair vs market charts.
- Lag Lab: every sharp fair-value move is timed until the market covers half of it (median 4.8 s, 90th percentile 18.1 s over the first day), plus a lagged correlation of market and fair changes.
- A scorecard on resolved markets: Fairtick's own feed reproduced 2,646 of 2,695 official results (98.2%). Two seconds after a sharp move, before the quote catches up, the fair value is closer to the outcome than the quote (Brier 0.215 vs 0.223 over 19,729 moves); at other times before the final minute the two tie; in the final minute the market is sharper, because it can see the oracle's running average. So rules skip the final minute by default, and the app says so.
- Rules such as "buy Up when the edge after fees is at least 5 points and the price is at most 85¢", filled on paper against Jupiter's live order book.
- Read-only wallet positions (any Solana wallet via Wallet Standard, or a pasted address) next to Fairtick's fair value.
- An assistant that explains a market's fair value, the lag data and the scorecard in plain language.
- Fairtick where people already are: a read-only MCP server lets AI agents ask it for fair odds, lag and the scorecard, and a Chrome extension shows the fair chance next to Jupiter Prediction's markets.

**How it works.** A Node.js server polls Jupiter's Prediction API within its rate limit, streams prices from Coinbase (or Pyth), rebuilds both 60-second averages, and prices each market every second with a random-walk model that accounts for the averaging window (fat-tailed by default). Everything is recorded to SQLite, streamed to a React app, and graded when markets resolve. The fee estimate matches every row of Jupiter's published fee table.

**Why Solana.** Jupiter Prediction runs on Solana: USDC deposits, positions owned by a Solana public key, and orders returned as Solana transactions for the user's own wallet to sign. That makes Fairtick's read-only design possible — a public key is enough to show positions — and cheap, fast transactions are what make $5 trades on 5-minute markets viable in the first place.

**Safety.** Paper fills only by default. Fairtick never holds keys and never signs or sends anything; an optional builder (off by default) can request an unsigned order for the user's own wallet to review.

**Built during the hackathon.** All code, text and images were written from scratch between December 6 and 8, 2026; the git history shows the timeline. Open-source libraries are credited in the README.

## Category

Prediction markets

## Links

- Repository: https://github.com/WaydeWan/fairtick
- Recorded demo (no install): https://waydewan.github.io/fairtick/
- Pitch video (3 min): https://youtu.be/0jBLfHkhcJc
- Technical video (5 min): https://youtu.be/5hBbv2NDSds

## Tech stack

TypeScript, Node.js 24 (Express, built-in SQLite), React 19 + Vite, @solana/wallet-adapter (Wallet Standard), @solana/web3.js, Jupiter Prediction API, Coinbase Exchange market data (Pyth Hermes optional), OpenAI API (optional).
