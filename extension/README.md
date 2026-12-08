# Fairtick fair odds (Chrome extension)

This extension shows Fairtick's fair odds where you trade on Jupiter Prediction.
It only shows numbers. It never trades.

## What it does

- **Toolbar popup.** Lists the live 5- and 15-minute crypto Up/Down markets.
  For each one you see the time left, Fairtick's fair chance of Up,
  the market's Up and Down ask in cents, and the edge of the better side after Jupiter's fee.
  It refreshes every 2 seconds while open.
- **Badge on Jupiter.** On `jup.ag/prediction` pages, a small badge sits in the bottom-right corner.
  On a market's own page (for example `jup.ag/prediction/POLY-1523545`) it shows Fairtick's fair chance of Up for that market.
  On other prediction pages it shows the top three edges and a link to your local Fairtick.
  Click × to hide it until the page reloads.

Edge means fair chance minus ask minus Jupiter's estimated fee, in percentage points.
In a market's final minute the edge is shown in grey and left out of the top edges,
because the market can then see the oracle's running average better than Fairtick.

Every number is a paper estimate from your local Fairtick. It is not advice.

## It needs Fairtick running

The extension reads from the Fairtick server on your own computer (`http://127.0.0.1:8787`).
In the fairtick folder, run:

```
npm run serve
```

If the server is not running, the popup and the badge say so.
If Fairtick's last Jupiter quotes are more than 15 seconds old, they say that too.

## How to load it

1. Open `chrome://extensions` (or `edge://extensions` in Microsoft Edge).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this `extension` folder.
4. Pin "Fairtick fair odds" to the toolbar and click it.

There is no build step and nothing to install.

## What it never does

- It never places, builds or signs orders, and never touches a wallet.
- It never clicks or reads Jupiter's buttons, and never reads Jupiter's cookies or storage.
- On Jupiter it reads only the page address (and the tab title as a fallback) to tell which market you are viewing.
- It sends nothing anywhere. Its only network call is reading `/api/state` from your local Fairtick.

It asks for no browser permissions beyond access to `127.0.0.1:8787`, `localhost:8787`
and Jupiter's prediction pages (for the badge).

## Files

- `manifest.json`: the extension's settings (Manifest V3).
- `background.js`: the only part that talks to the network. It reads your local Fairtick.
- `popup.html`, `popup.css`, `popup.js`: the toolbar popup.
- `content.js`: the badge on Jupiter's prediction pages.
- `shared.js`: number formatting shared by the popup and the badge.
