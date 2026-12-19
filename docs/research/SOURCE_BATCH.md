# External-source batch — runnable first pass

Use the existing `notebooks/strategy_optimizer_offline.ipynb`, default `RESEARCH_MODE="source_batch"`. Open in VS Code and Run All. No API or new download; dependencies and Node 18+ need to be installed once. The original optimizer and preregistration gate remain available as separate modes.

The catalog `source_batch.json` contains **25 fixed configurations from six source families**, not 274 reviewed strategies. Five newly extracted source families cover close-based Donchian trend, MACD/daily gate, UTC seasonality, short-horizon reversal, and session-lag momentum/reversal. Two OBV variations are existing reference controls. Each source includes rule summary and deviations; none is represented as an exact published performance replication. The source rules, timeframe, holding and execution are fixed before local testing. All 2023–2026 results are exploratory. The 274 leads remain a discovery backlog, not 274 executable strategies.

The default uses the dated top-50 USD-M perpetual snapshot (market cap >USD100M, no stablecoins); this universe is historically biased. Missing pairs appear in universe.csv; there is no backfill/download. Read monthly 1m OHLCV, aggregate complete UTC 15m/1h/4h/1d bars; use the longest continuous complete-day segment by coverage alone, with up to 400 days of previous data. A minimum year of continuous evaluated history is required by default. Some signals have less warm-up if the available archive is shorter. All decisions use closed bars, next-open entries, the same Replay Lab execution engine, one position per strategy/pair, no leverage or live orders. Daily marked equity and adverse OHLC drawdown are estimated and liquidation is not modeled.

S0 fee 0.05%, slip 0.01% per fill; S1 both doubled; S2 fee doubled/slip tripled for 15m. Funding from local CSV/Parquet when complete, using prior hourly close as price proxy. Incomplete funding makes results diagnostic, excludes them from economic eligibility, and applies no partial funding. No hidden data substitution.

Output under `data/source_research/<run hash>/`: 
- `ranking.csv`: sort by economically eligible pair count, count profitable under stressed execution costs, years positive, then median annualized stressed return. Only common completed pair coverage is compared. Insolvent/invalid return cases are retained in denominators and penalized; medians use valid returns only. This is **not** a simulated portfolio or inferred true edge.
- `results_by_pair.csv`: net compound return %, marked additive pp, fee, gross after slippage, funding, DD, trade count, win rate, average trade return, holding, Sharpe, PF and calendar-year stability, plus all cost scenarios.
- `top3_by_coin.csv`: diagnostic per-coin candidate shortlist, not confirmation.
- `universe.csv`, `status.csv`, `failed_configs.csv`: available/missing pairs and errors.
- `pairs/<PAIR>/trades_S0.csv.gz`: actual fills, directions, times in UTC milliseconds and net return.
- `manifest.json`: source citations, configuration and snapshot date.
- Each completed pair is checkpointed with input path/size/mtime and code/config fingerprint; rerun resumes unchanged pairs. It is not an immutable cryptographic data freeze (the production protocol is separate).

No statistically confirmed claims, no new strategy registration in the chart UI (the existing shared execution engine is used, but custom source signals require future UI integration). Inference, source review backlog, matching exposure baseline and full point-in-time universe remain separate. No new package dependencies; no automatic Optuna grid in this first-pass batch.
