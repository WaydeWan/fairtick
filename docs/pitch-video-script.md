# Pitch video script (3 minutes)

About 420 spoken words. Record the screen at 1440×900 or larger with `npm run dev` running (or `npm run serve`), after the server has recorded for a few hours so Lag Lab and the scorecard are full. Read numbers from the screen; the bracketed ones are from the first full day of recording (December 6–7).

Do not open the wallet order builder, do not turn on "Show settled outcomes", and do not show any real trade.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:20 | Markets board, live countdowns ticking | "Every five minutes, Jupiter Prediction opens a new market: will Bitcoin be up or down at the close? Same for ETH, SOL, XRP, DOGE, BNB and HYPE. Thousands of these a day, on Solana. But nobody tells you what a fair price is." |
| 0:20–0:50 | Hover a row; point at Market Up bid/ask and Fair Up | "The rule is subtle. A market resolves Up if Chainlink's 60-second average price at the end is at or above the 60-second average at the start. The order book is thin, quotes move every few seconds, and there is a fee on every contract. Is 64 cents for Up cheap? You have seconds to decide." |
| 0:50–1:20 | Click a 15-minute market; show the breakdown card and the fair vs market chart | "Fairtick prices every live market from first principles: the price to beat, the live price, the time left and short-term volatility, with the averaging built in. Here's the whole calculation, line by line, next to what the market charges after fees." |
| 1:20–1:50 | Lag Lab: tiles, catch-up histogram, recent sharp moves | "When the price jumps, the fair value moves at once. The market follows later. Fairtick times every sharp move: so far the market covers half of it in a median of [4.8] seconds, and sometimes much longer." |
| 1:50–2:15 | Scroll to the scorecard | "And Fairtick grades itself on every resolved market. Two seconds after a sharp move, before the quote catches up, the fair value is closer to the outcome than the market's price. The rest of the time they're neck and neck, and in the final minute the market wins, because it can see the oracle's running average. So we say that out loud, and rules skip the final minute by default." |
| 2:15–2:35 | Rules page: create "Any market, 5-pt edge"; a paper fill toast appears | "You can write rules — buy Up when the edge after fees is at least five points and the price is under 85 cents — and Fairtick fills them on paper against Jupiter's live order book. No keys, no funds." |
| 2:35–2:50 | Wallet page (connect button), then Ask AI with "How accurate is the fair value so far?" | "Connect any Solana wallet, read-only, to see your positions next to the fair value. And ask the assistant to explain any market, the lag, or the scorecard." |
| 2:50–3:00 | Back to the board | "Fairtick: a fair price, a stopwatch and a scorecard for Solana's fastest prediction markets. Built from scratch during this hackathon, open source." |

## Shot list

1. Markets board (full screen), 10 seconds of ticking countdowns.
2. Market detail for a 15-minute market with several minutes left.
3. Lag Lab, then scroll to the scorecard.
4. Rules page: create a rule; wait for a paper-fill toast (rules fire within a minute or two when markets are active).
5. Wallet page with the "Select Wallet" button (do not paste anyone else's address on camera).
6. Assistant drawer with one question answered.
