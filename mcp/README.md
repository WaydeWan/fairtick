# Fairtick MCP server

This is a small MCP server for Fairtick. With it, an AI agent (Claude Code, Claude Desktop or any MCP client) can ask Fairtick about Jupiter Prediction's 5- and 15-minute crypto Up/Down markets.

It is read-only and local. It only sends GET requests to your own Fairtick server (`http://127.0.0.1:8787` by default). It never trades: no tool places, builds or signs an order. It does not read `.env`.

## Before you start

1. Run `npm install` in the Fairtick repo. The server needs no extra packages.
2. Start Fairtick with `npm run serve`. If Fairtick is not running, every tool says so and asks you to start it.
3. To use a Fairtick server at another address, set `FAIRTICK_URL`.

The MCP server speaks newline-delimited JSON-RPC 2.0 on stdin and stdout (the MCP stdio transport). It logs to stderr only. You can start it by hand with `npx tsx mcp/server.ts`.

## Add it to Claude Code

Run this from the Fairtick repo, so `npx` finds the repo's `tsx`:

```sh
claude mcp add fairtick -- npx tsx /path/to/fairtick/mcp/server.ts
```

On native Windows, Claude Code needs `cmd /c` in front of `npx`:

```sh
claude mcp add fairtick -- cmd /c npx tsx C:/path/to/fairtick/mcp/server.ts
```

Add `-e FAIRTICK_URL=http://host:port` before the `--` for a different Fairtick address. Check it with `claude mcp list`, or `/mcp` inside a session.

## Add it to Claude Desktop

Open `claude_desktop_config.json`. It is in `%APPDATA%\Claude\` on Windows and `~/Library/Application Support/Claude/` on macOS. Add:

```json
{
  "mcpServers": {
    "fairtick": {
      "command": "node",
      "args": ["/path/to/fairtick/node_modules/tsx/dist/cli.mjs", "/path/to/fairtick/mcp/server.ts"],
      "env": { "FAIRTICK_URL": "http://127.0.0.1:8787" }
    }
  }
}
```

This calls `tsx` by its full path, so it works whatever folder Desktop starts in. On Windows, use forward slashes (`C:/path/to/fairtick/...`). On Node 22.18 or newer, `"args": ["/path/to/fairtick/mcp/server.ts"]` also works. Restart Claude Desktop after you save.

## Tools

Each tool returns one plain-English line, then compact JSON. Prices and chances are between 0 and 1 (USD per $1 payout). Edge is fair chance minus ask minus Jupiter's fee, per contract: 0.03 means 3 points.

| Tool | What it gives | Reads |
| --- | --- | --- |
| `list_markets` | Live markets: seconds left, price to beat vs current price, Fairtick's fair chance of Up, bid/ask for Up and Down, edge after Jupiter's fee for each side. Optional `asset`, `horizon`. | `GET /api/state` |
| `get_market` | One market, by `eventId` or by `asset` + `horizon` (the current one). Adds volatility, phase, how far fair and market have been apart, and up to 60 recent fair-vs-market samples. | `GET /api/state`, `GET /api/markets/:eventId/samples` |
| `lag_summary` | How long the market takes to follow sharp moves in fair value: median, p75 and p90 lag, how often fair and market are 5+ points apart, per asset and horizon. Optional `hours` (default 6), `asset`, `horizon`. | `GET /api/lag/summary` |
| `scorecard` | How well fair value predicted resolved markets compared with the market price (Brier scores). Optional `hours` (default 24). | `GET /api/scorecard` |

## Questions an agent can answer

- "Is BTC 5m Up fairly priced right now?" The agent calls `get_market` with `asset: btc`, `horizon: 5m`.
- "Over the last day, was Fairtick's fair value more accurate than the market price?" The agent calls `scorecard`.

## Real output

From a live smoke test on 2026-12-08 at 16:48 UTC, against Fairtick on `127.0.0.1:8787`. JSON is trimmed (`...`).

```text
initialize  -> protocolVersion 2025-06-18, serverInfo name "fairtick", capabilities {"tools":{}}
tools/list  -> list_markets, get_market, lag_summary, scorecard

list_markets {}
14 live markets; 11 of 28 sides have a positive edge after Jupiter's fee; best: BNB 5m Down +32.2 pts (fair 0.637 vs ask 0.3, 111 s left).
{"asOf":"2026-12-08T16:48:08.563Z","note":"...","markets":[...,{"eventId":"POLY-1523589","asset":"btc","horizon":"5m","secsLeft":111,"priceToBeat":46397.971,"price":46411.195,"moveBps":2.9,"fairUp":0.621,"upBid":0.65,"upAsk":0.66,"downBid":0.34,"downAsk":0.35,"edgeUp":-0.055,"edgeDown":0.014},...]}

get_market {"asset":"btc","horizon":"5m"}
BTC 5m, 111 s left: price 46406.34 vs 46397.971 to beat (+1.8 bps); fair chance of Up 57.8% vs Up bid/ask 0.65/0.66: Up looks overpriced (fair is 7.2 pts below the bid); edge after Jupiter's fee: Up -9.8 pts, Down +5.6 pts. Over 37 recorded seconds, fair minus market mid averaged +1.8 pts and was 5+ pts apart 59.5% of the time.

scorecard {}
Last 24 h, 2679 resolved markets. Brier score (lower is better), Fairtick vs market: before the final minute 0.1544 vs 0.1547, final minute 0.0498 vs 0.0439, 2 s after sharp moves 0.2171 vs 0.2236. When they were 5+ pts apart, the outcome was closer to Fairtick 58.6% of the time (3220 of 5497).
```

## Test

```sh
npx vitest run test/mcp.test.ts
```

The test starts the MCP server against a small fake Fairtick server. It does not need Fairtick running.
