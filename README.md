# Crypto Replay Lab

Local crypto charts, historical practice and research. React, Vite, Lightweight Charts, Flask and SQLite. No subscription, exchange login, API key or real orders.

![Live BTCUSDT chart](docs/screens/live.png)

[Market picker](docs/screens/pairs.png) · [Indicators](docs/screens/studies.png) · [Drawing tools](docs/screens/tools.png) · [Mobile](docs/screens/mobile.png)

## Windows PowerShell

Install Git, Python 3.11+ and a current Node.js LTS. For a fresh checkout run these commands once.

```powershell
git clone https://github.com/Zedd443/crypto-replay-lab.git
cd crypto-replay-lab
```

For an existing checkout use `git pull --ff-only` from the project root. Keep any local edits safe. Start both terminals in that root.

**Terminal 1**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m backend.app
```

**Terminal 2**

```powershell
cd frontend
npm ci
npm run dev
```

Open [Live](http://127.0.0.1:5173/#/live) or [Replay](http://127.0.0.1:5173/#/replay). On later runs start the backend and Vite again. Repeat dependency installation after dependency changes. Keep the same browser origin for saved preferences and live records. Keep both services on loopback. The API on port 5000 has no public authentication.

## Walkthrough

1. In Live click the pair or press Ctrl+K. Select a Binance USDT perpetual or search by coin. Star up to 20 pairs. If the directory fails to load, the menu offers suggested pairs and saved symbols. Check the feed status before using a chart.
   - Open **Indicators** or press I. Tick a study to plot it. Its row identifies a price overlay, lower pane or event marker. Click the sliders to configure it or click its chart legend to edit. The legend reports missing values and marks older valid samples. A forming bar can change.
   - Open **Watchlist**, choose a scanner study and use **Scan** to compare closed bars or **Show on chart** to plot it. **Alerts** and **Trade** each have a separate panel. Keep this Live instrument and interval open for alert checks. Desktop notifications require permission.
2. In Data import history. In Replay select the dataset and start a new strict session at a UTC time or a random point. The initial synthetic example is exploratory. Strict sessions block rewind and ghost previews. Start a separate run to try again. Rewinding exploratory sessions flags contamination.
3. Step in the selected interval. At 1× playback waits one second per step plus processing time. Changing interval preserves the UTC cursor. A partial higher bar uses only available base candles. Companion charts show closed intervals for the same symbol. Weekly panels need weeks of history.
4. Use Trade for a simulated bracket or Advanced paper orders in strict replay. Review the corresponding journal. Use **Review** for exploratory session analytics. In Research inspect forward returns separately at 1, 3, 5, 10, 20 or 50 bars. Small samples, repeated searches and overlapping features can mislead.
5. Settings changes theme, candle colors and linked layouts. Heikin Ashi changes display only. Use PNG for a chart snapshot and CSV for tabular exports.

Shortcuts outside form fields include I for indicators, H for a horizontal line, T for a trend line, F for Fibonacci, Esc to cancel and Delete for an unlocked selection. In Replay use Space to play or pause and arrows to step, with Shift for ten bars. Strict mode permits forward steps only. In Live use Ctrl+K for symbol search, Ctrl+Z and Ctrl+Shift+Z for drawing undo and redo.

## Reading Research results

[Forward returns](docs/screens/forward.png) tests a single study on closed candles from the replay session. The optional second study measures similarity only. Lookback controls how much history goes into the reading. Holding controls how many future bars are measured. Five bars at 15m cover 1h 15m from the next open. The top and bottom groups both measure long returns. Select an entry group to inspect its win rate, average, additive sum, profit factor and maximum drawdown.

[Signal backtest](docs/screens/signal.png) allows earlier exits with stops and targets. Its drawdown uses net returns ordered by exit bar. Overlapping signals are possible. Return sums and drops are percentage points without compounding. Standard Trade analytics shows gross USDT, while advanced paper journals show net USDT per exit. Expand the metric guide for worked examples.

## Sources and storage

- Live uses Binance USD-M [klines](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Kline-Candlestick-Data) and [market streams](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/ws-streams/market). Initial REST requests fetch up to 499 candles. Earlier bars adds bounded pages. The stream reconnects after interruptions and backs off on rate limits. Regional availability, connectivity and provider limits apply. Stale data disables live fills. Cached bars are for viewing only. Switching away stops live monitoring.
- For offline practice after installation, use the synthetic dataset or import [Binance USD-M 1m archives](https://data.binance.vision/) as CSV or ZIP. Expected columns begin with open time in milliseconds, open, high, low, close and volume. The daily downloader needs internet. Check gaps before using results. Synthetic prices are artificial.
- Place read-only `<SYMBOL>_15m.parquet` files in `raw/` and start a new replay to load into SQLite. Only compatible multiples of the source interval are available. The app cannot recover intrabar paths from OHLCV.
- SQLite stores replay sessions, standard trades and replay drawings. Live drawings, preferences, recent market cache and advanced paper journals use browser storage. Clearing site data can erase those records. Export before resetting. Back up local databases while the server is stopped.

## Simulation assumptions

Standard replay brackets use observed cursor prices for manual fills, draggable TP/SL and gross P&L. Legacy next-open orders retain their stored mode. Automatic checks start after entry. Advanced paper orders in Live and Strict share a separate engine and keep separate journals. Use quantity or risk sizing, market, limit or stop orders, split targets, partial exits, trailing or break-even. Enter fees per side and slippage per fill in percent. A 0.05% fee costs 0.10% for entry and exit at unchanged price. Forward returns use a flat two-sided deduction. Paper orders and signal tests charge on each fill value. Review net results separately from standard trades.

Live can only act on observed updates. It cannot fill missed moves while offline. Strict replay uses subsequent underlying base bars. Gaps can fill at the open. A stop takes priority when both exits are reachable in one bar. Intrabar pending entries defer exit checks to avoid using earlier price movement. These approximations omit order queue, true spread, funding and exchange liquidation.

See [test results, screenshots and remaining work](docs/IMPLEMENTATION_STATUS.md), [research notes](docs/INDICATOR_RESEARCH.md) and [candidate catalog](docs/candidates.csv). Code is MIT licensed. Third-party data and libraries retain their terms.
