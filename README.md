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
4. Use Trade for a simulated bracket or Advanced paper orders in strict replay. Review the corresponding journal. Use **Review** for exploratory session analytics. Open Research to test a trading rule on visible replay candles or an independent historical range. Small samples, repeated searches and overlapping features can mislead.
5. Settings changes theme, candle colors and linked layouts. Heikin Ashi changes display only. Use PNG for a chart snapshot and CSV for tabular exports.

Shortcuts outside form fields include I for indicators, H for a horizontal line, T for a trend line, F for Fibonacci, Esc to cancel and Delete for an unlocked selection. In Replay use Space to play or pause and arrows to step, with Shift for ten bars. Strict mode permits forward steps only. In Live use Ctrl+K for symbol search, Ctrl+Z and Ctrl+Shift+Z for drawing undo and redo.

## Reading Research results

Open **Research → Signal backtest**. **Research dataset** prefers the current market from the discovered 1m futures folders, then BTCUSDT (if present), otherwise the replay window. Use **Refresh datasets** after copying new files; the first option still selects the replay window. To compare with an external backtest, select the matching imported or local Parquet dataset, timeframe, and start and end dates (UTC, inclusive days), then click **Load history**. All complete candles in the range are available up to 100,000 aggregated bars, rather than the 1,200-bar replay chart window. The coverage counter reports missing or incomplete buckets, and dates outside actual dataset bounds are rejected in the UI. Incomplete backtests are explicitly marked. Import missing markets from Data. Independent historical research may reveal prices beyond the replay clock but does not move the replay cursor, change orders, or replace the replay dataset. It is not available in blind review. Trade and drawing analytics remain session-specific.

Pick a study and read the BUY and SELL conditions beside its method link. For example, Local level Kalman with Price crossover marks a close crossing above the filter as BUY and a cross below as SELL. The filter window counts historical candles. Higher Q/R makes the filter react faster. Use **Show signals on chart** (or **Apply rule to charts** in historical mode) to share the rule and indicator settings with the chart. Live uses its own candles. Direction, exit and cost controls belong to the simulation.

[Backtest example](docs/screens/strategy.png) · [Chart markers](docs/screens/arrows.png) · [Default rules and references](docs/SIGNAL_RULES.csv)

Markers record decisions at candle close. The simulation enters at the next open and holds one position at a time. By default the opposite signal closes it at the next open and can reverse it if direction permits. Select a timed exit for a fixed holding period. On 15m, one bar runs from entry open to that candle's close, four bars span one hour. With a stop or target the trade may finish earlier. A remaining open position is excluded from closed-trade statistics but included in marked return and 1× equity diagnostics.

Avg net is the mean return of closed trades after costs. A fee of 0.05% applies separately to entry and exit. Net sum adds equally sized trade returns in percentage points without compounding. The legacy additive drawdown measures closed-trade percentage-point decline; the marked equity drawdown and adverse OHLC estimate additionally account for ongoing positions. These measures are not interchangeable. Expand the trade history to audit fills and the metric guide for examples. Standard Trade analytics uses gross USDT and advanced paper journals use net USDT per exit.

**Forward returns** is a collapsed diagnostic below the backtest. It ranks each reading against 30–250 previous valid readings of the same indicator and measures hypothetical long returns. The optional second study only measures similarity. Neither comparison feeds strategy results.

## Sources and storage

- Live uses Binance USD-M [klines](https://developers.binance.com/docs/derivatives/usds-margined-futures/market-data/rest-api/Kline-Candlestick-Data) and [market streams](https://developers.binance.com/en/docs/catalog/core-trading-derivatives-trading-usd-s-m-futures/api/ws-streams/market). Initial REST requests fetch up to 499 candles. Earlier bars adds bounded pages. The stream reconnects after interruptions and backs off on rate limits. Regional availability, connectivity and provider limits apply. Stale data disables live fills. Cached bars are for viewing only. Switching away stops live monitoring.
- For offline practice after installation, use the synthetic dataset or import [Binance USD-M 1m archives](https://data.binance.vision/) as CSV or ZIP. Expected columns begin with open time in milliseconds, open, high, low, close and volume. The daily downloader needs internet. Check gaps before using results. Synthetic prices are artificial.
- Local monthly futures OHLCV is discovered automatically in `data/futures/<SYMBOL>/1m/YYYY-MM.parquet` (Crypto Research Lab layout) or `data/resampled/<SYMBOL>/15m/YYYY-MM.parquet` (resampled futures), or `data/index/<SYMBOL>/YYYY-MM.parquet` (15m OHLCV, optionally inside a `15m/` subdirectory). Both require `open_time` (UTC timestamp or epoch milliseconds), open, high, low, close and volume. Binance index-price files (`event_time`, no volume) are **not** trading candles and are excluded. Legacy `raw/<SYMBOL>_15m.parquet` still works.
- Optional PowerShell setting for an external dataset: `$env:CRL_FUTURES_DIR = "D:\Workspace\AI\crypto-research-lab\data\futures"` before starting Flask. `CRL_RESAMPLED_DIR` and `CRL_INDEX_DIR` can similarly point to external 15m OHLCV directories. Only compatible multiples of the base interval are available. Research reads current 1m futures monthly Parquet directly, inspecting footer date bounds and decoding only months that overlap the requested range. Starting an actual replay still materializes a SQLite snapshot; changed files create a new identity without moving existing replay cursors. Other local datasets retain SQLite loading on first use. Source files are never modified. Click Refresh datasets (or reload) after adding months. The app cannot recover intrabar paths from OHLCV.
- SQLite stores replay sessions, standard trades and replay drawings. Live drawings, preferences, recent market cache and advanced paper journals use browser storage. Clearing site data can erase those records. Export before resetting. Back up local databases while the server is stopped.

## Simulation assumptions

Standard replay brackets use observed cursor prices for manual fills, draggable TP/SL and gross P&L. Legacy next-open orders retain their stored mode. Automatic checks start after entry. Advanced paper orders in Live and Strict share a separate engine and keep separate journals. Use quantity or risk sizing, market, limit or stop orders, split targets, partial exits, trailing or break-even. Enter fees per side and slippage per fill in percent. A 0.05% fee costs 0.10% for entry and exit at unchanged price. Forward returns use a flat two-sided deduction. Paper orders and signal tests charge on each fill value. Review net results separately from standard trades.

Live can only act on observed updates. It cannot fill missed moves while offline. Strict replay uses subsequent underlying base bars. Gaps can fill at the open. A stop takes priority when both exits are reachable in one bar. Intrabar pending entries defer exit checks to avoid using earlier price movement. These approximations omit order queue, true spread, funding and exchange liquidation.

See [test results, screenshots and remaining work](docs/IMPLEMENTATION_STATUS.md), [research notes](docs/INDICATOR_RESEARCH.md) and [candidate catalog](docs/candidates.csv). Code is MIT licensed. Third-party data and libraries retain their terms.

### Offline CPU strategy optimizer (VS Code Jupyter)

Open `notebooks/strategy_optimizer_offline.ipynb` in VS Code with a Python/Jupyter kernel. Install Node.js 18+ and run `python -m pip install -r notebooks/requirements.txt` once while online. Run all cells offline with the same `data/futures/<PAIR>/1m/YYYY-MM.parquet` folders used by Research; no server, API keys or download required. The notebook uses the current Replay Lab rule engine and a dated market-cap snapshot for the top 50 eligible pairs (strictly above $100M, stablecoins excluded). Missing target pairs are listed in missing_local.csv and skipped, not replaced by lower-ranked pairs. Edit the first configuration cell for custom paths and search settings. Checkpointed results and the ZIP are under `data/strategy_optimizer/`. Match the reported final dates and settings, not the full training history, when checking candidates in Research.

### Download futures OHLCV 1m (same target universe as the offline notebook)

From the Replay Lab root, after installing backend requirements:

```powershell
python -m backend.futures_download plan --missing-only
python -m backend.futures_download download
```

The plan works offline and lists missing target pairs; file count is not a completeness audit. Download uses the same dated market-cap snapshot and defaults to 2023-01-01 through 2026-12-01 UTC (end exclusive). It checks every requested local partition, skips complete ranges, and requests only missing dates for existing partial files. New pairs use checksum-verified Binance public monthly/daily archives. Rows are merged by minute without replacing existing observations; malformed or duplicate local partitions are rejected rather than silently changed. Download only missing pair folders with `download --missing-only`, or use `--symbols BTCUSDT ETHUSDT --start 2026-11-25 --end 2026-12-01`. No index, mark, funding, resampling, or API key. Missing archive days are reported; current UTC day is excluded. The destination defaults to `data/futures` (override with `--root` pointing to the futures folder itself). After download, refresh Research datasets. Complete downloads before starting a long optimizer run, since changes to source files invalidate the checkpoint fingerprint.

Research's Apply rule to charts also persists direction, exit mode, holding, costs and TP/SL. The active indicator's settings on Live/Replay can edit these and switch between raw decisions and simulated entry/exit markers. Results depend on the chart's current symbol, timeframe, and visible history rather than copying Research's historical period; no actual orders are placed.

Research can import `research_presets.json` from an optimizer result folder. Select a candidate and press Load history. It fills the pair, timeframe, UTC dates, period, direction, exit and costs, then checks closed trade count, additive net and net at twice the costs against the notebook. A mismatch, changed setting, incomplete date range or absent local market is shown in the same Signal backtest menu. The import is local to the browser session.

The default optimizer now explores ten externally sourced strategies. See [source evidence and rule differences](docs/EDGE_EVIDENCE.md). Set AUDIT_116=True only if you also want the original rules audited. The default grid searches 5m through 1d, and Optuna uses training data only.


### Research integrity and funding

The existing Research menu includes 800 preceding warm-up bars (excluded from trades), marked open P&L, unlevered compounded equity, candle-close equity drawdown, adverse OHLC drawdown estimate, MAE, stop-based R and a month-matched random-decision baseline. Read [Research audit](docs/RESEARCH_AUDIT.md) for assumptions and the BTC comparison. Legacy imported presets keep their original zero warm-up and no funding.

Optional online preparation (does not redownload OHLCV or existing funding files):

```powershell
python -m backend.funding --start 2023-01 --end 2026-12
```

Funding files are separate from 1m data: `data/funding/<PAIR>/YYYY-MM.csv` or Research Lab Parquet with compatible funding-rate columns. The notebook and Research use local rates, with prior closed timeframe price as a mark-price proxy; missing coverage is flagged. No liquidation simulation. The cost-first optimizer screens positive **marked** return after double fee/slippage and both additive and equity drawdown limits. Funding itself is not doubled. Output separates economic screening from the conservative statistical screen; logged N includes both simulations per attempted variant (including retries). CSCV is a fixed-grid diagnostic, not independent validation. For the already inspected 2026 sample, results stay exploratory. Configure a genuinely unseen six-month final period via `SEALED_HOLDOUT_START`; the notebook writes a local project cutoff that Research reads, and the optional `CRL_HOLDOUT_START` environment variable can also set a cutoff. Already inspected dates through November 2026 are rejected as sealed dates. These are local workflow guards, not a security boundary. Optional numerical audit: install TA-Lib, run `python scripts/check_talib.py`.

The default BTC fixed source-execution comparison runs separately in the notebook and exports `source_execution.csv` (minute fills, one vs three fixed slots, community re-entry/time exits and Freqtrade ROI/stop schedule approximations). Set `SOURCE_AUDIT_PAIRS=["ALL"]` for all selected local pairs or `[]` to disable. This is source-rule sensitivity, not exact reproduction or a selectable chart preset.

### Production research protocol (December 2026)

Research process only; no strategy is approved for live capital. The existing offline notebook now defaults to the runnable external-source exploration batch; the discovery/freeze gate remains a separate production mode. The original optimizer is retained in explicit exploratory mode. See [protocol and limitations](docs/research/PRODUCTION_PROTOCOL.md), [source leads](docs/research/discovery_leads.jsonl), [legacy provenance](docs/research/legacy_provenance.csv) and [prior negative results](docs/research/negative_results.md). Current phase: discovery, not frozen or confirmed.

### Run external-source research directly

Open `notebooks/strategy_optimizer_offline.ipynb` and Run All (default `RESEARCH_MODE="source_batch"`). Runs 25 fixed source-linked configurations using available local futures data, cost stress and resumable pair checkpoints. See [source batch](docs/research/SOURCE_BATCH.md). Research only; 274 leads are not 274 verified strategies.
