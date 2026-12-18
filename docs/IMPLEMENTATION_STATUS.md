# Workstation checkpoint · 18 December 2026

Baseline 344bd50. The main workflow runs locally. No external keys or order submission. See [startup and fill rules](../README.md).

## Chart workspace update

Live and Replay open with the chart expanded. The drawing strip, view controls and study legend are separate. Replay analytics open on demand. The market picker queries public USD-M exchangeInfo for trading USDT perpetual symbols compatible with the feed. Watchlist scanning is separate from plotting. Search prioritizes exact study IDs. Pending replay creation and resume cannot redirect the user after switching to Live.

Real feed smoke test in Chromium with a test proxy showed BTCUSDT updates, EMA and RSI. The market picker listed 499 eligible pairs during this run. Availability changes. New browser fixtures verify plotted RSI pixels before and after reload, removal and re-adding, pair selection, mobile drawing menu width and a delayed session response during navigation. Visual checks used browser viewports, without a physical Android device.

## Implemented

- Live, Replay, Research, Data and Settings routes. Binance USD-M REST and WebSocket with reconnect, stale state, bounded history, cached view, manual watchlist scans and active-chart close alerts. Live drawings support undo and redo.
- SQLite replay with UTC selection, blind starts, bookmarks, speed and step controls, strict cutoff and exploratory sessions. Added daily archive import and compatible extra intervals. One, two or four charts, five main display types, PNG/CSV, themes, templates and multiple study panes.
- Preserved 16 studies including sweep, displacement and confluence. Fixed VWMA volume window. Added 100 OHLCV calculations in ten batches of ten. Zero remaining to implement against the numeric target. [Registry with exact IDs](../frontend/src/studies.js), [250 candidates and provisional scores](candidates.csv), [references and limitations](INDICATOR_RESEARCH.md). Run `node scripts/catalog.mjs` to regenerate. The other 150 are candidates only.
- Shared advanced paper execution in Live and Strict with separate journals, sizing, fees, slippage, partial exits and export. Standard replay keeps earlier rules. Research evaluates non-overlapping forward horizons, correlation, quantiles and chronological splits separately.

## Verification

Linux, Python 3.12.16, Node 24.24, headless Chromium. Baseline passed 50 backend and 19 frontend tests and built. Initial npm ci lacked a lockfile. Generated a public-registry lock with npm install and verified a clean cached install using npm ci --offline --no-audit.

```sh
python -m pytest backend/tests -q
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=2
```

Final run passed 54 backend, 129 Node and 25 Playwright tests. One pytest plugin deprecation warning. Vite built a 582.50 kB JS chunk (188.91 kB gzip) with a size warning. Playwright used CHROMIUM_PATH=/tmp/chromium for the available headless binary. Browser tests include drawings, alerts, reload, stale feed and reconnect, strict sessions, orders, charts, navigation and mobile sizing. Feed and archive fixtures simulate network behavior. Study checks include frozen vectors, warm-up, prefix stability and input edge cases. These do not independently validate every formula.

Separate public smoke test received 499 BTCUSDT REST candles (HTTP 200, observed used-weight header 2) and a 15m kline over wss://fstream.binance.com/market/ws/btcusdt@kline_15m. Chromium needed a test-only certificate exception for the environment proxy. Application TLS checks are unchanged. No production outage or exchange fill was tested.

Screenshots with viewport width matching document width in Chromium

- 1366×768 [before](screens/before.png) · [replay](screens/replay.png) · [live](screens/live.png)
- 1920×1080 [before](screens/before-wide.png) · [live](screens/wide.png) · [earlier four-chart layout](screens/quad.png)
- 390×844 [before](screens/before-mobile.png) · [live](screens/mobile.png)
- 820×1024 [before](screens/before-tablet.png) · [live](screens/tablet.png)

## Performance samples

Run from the repository root. Synthetic inputs only. These are local observations with small samples.

- `python -m scripts.benchmark` measured SQLite replay step plus candle read on 100,000 bars. Six-sample medians at 1m, 15m and 1h fell from 348.33, 247.04 and 241.24 ms to 16.15, 45.21 and 71.45 ms after limiting the SQL read. Parity tests include partial periods.
- `node scripts/benchmark.mjs` measured ten lightweight studies over 1,200 bars, 120 iterations. Median/p95 changed from 4.66/8.20 to 5.33/7.74 ms. Sampled JS heap was 31, 24, 34 and 27 MiB.
- Before the last SQL optimization, Chromium at 1366×768 on two synthetic 100,000-bar datasets with ten studies recorded median/p95 animation frame intervals of 16.7/16.8 ms across 99 pan/zoom samples. Click to orders response took a median 209 ms over ten steps and 651 ms across six new-session symbol switches. Heap samples were 33.7, 32.4 and 43.2 MiB. This short run cannot establish sustained frame rate or memory stability on target hardware.

## Required follow-up

1. Next test independent numerical fixtures for the first ten registry IDs against separately derived values, including zero denominators and a new forming bar. Run `node --test frontend/src/studies.test.js` and repeat across all ten batches. Independent replication remains open for all 100. Audit mathematical redundancy on real multi-regime samples. Source mapping and scoring remain partial and provisional.
2. Complete market structure controls, drawing tools (channel, arrow, text and freehand), replay-wide undo/redo, independent multi-symbol layouts. Verify touch gestures on Android and repeat measurements on an 8 GB Windows i3.
3. Extend the shared order engine to exploratory runs without changing old records. Finish draggable advanced entries, fee tiers, excursion accounting and setup/session/template breakdowns. Reconcile advanced equity against fills under gaps and partial exits.
4. Expand alert presets, sound and background monitoring. Today changing chart or leaving Live stops monitoring. Extend sensitivity and walk-forward reporting, multiple-testing controls and uncertainty estimates.

## Conditional backlog

Additional venues, derivatives, true order flow, historical depth, macro context, unconventional bar types and scripting remain deferred pending a concrete free data source and workflow. OHLCV proxies cannot reconstruct historical queues or liquidation maps.
