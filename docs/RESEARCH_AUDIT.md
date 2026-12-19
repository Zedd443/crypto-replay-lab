# Research integrity audit — December 2026

## Observed BTCUSDT comparison

January–November 2026 (480,960 complete 1m candles), Binance USD-M futures historical audit, pre-revision one-position engine. BTC open 87,608.3, end 59,586.7, approximately −31.99% buy-and-hold. No leverage, funding excluded in this earlier comparison. Values in pp are fixed-notional sums, not portfolio CAGR.

- Earlier dominant DFT candidate (1h, period 20, hold 50, long): 92 closed trades; gross before fee/slippage +37.74 pp; ordinary net +26.67 pp; double-cost net +15.61 pp; compounded +24.58%. Seven other prior candidates had negative gross.
- External OBV 1h: gross +10.11, net −2.26, double-cost −14.62 pp.
- Community Bollinger: gross +11.10, net −8.93, double-cost −28.50 pp.
- Community BB/VWAP: gross +26.49, net −19.29, double-cost −55.68 pp.
- Freqtrade 001 at 1h: no closed trades, one open. This is not a zero-return portfolio. In a separate approximate 5m test, implementing the source ROI schedule and stop did not rescue the candidate (−41.14 pp ordinary, −67.54 pp stressed), versus −1.50 pp for the local opposite-signal version.
- Minute-level exit-resolution sensitivity: Bollinger remained −8.93 pp; BB/VWAP improved to −14.79 pp. Adding the extra re-entry exit and 1,075-minute limit with one slot yielded −23.40 pp; three equal slots yielded −16.06 pp. Different fee conventions can change conclusions. These were exploratory sensitivity experiments, not a released parity engine.
- Exploratory monthly re-selection of 23 fixed source presets from a preceding 12-month window: static one −5.55%, rolling one −3.74%, static three −1.59%, rolling three −7.16%. Equal slot allocations and unused cash; this does not reproduce the paper's full rule universe.

The cited Reddit claims of 285.76% and 289.46% span approximately 7.5 years, about 20% annualized if interpreted as compounded portfolio return, not 285% per year. Source links and differences are in [EDGE_EVIDENCE](EDGE_EVIDENCE.md). Paper family-level findings do not establish our selected parameter's edge. No 100% annual return threshold is imposed.

## What changed

- Catalog is an unranked engineering inventory rather than a synthetic-data alpha score.
- Same chronological simulation engine for the app and optimizer; warm up from up to 800 preceding bars without entering trades before the selected start. Earlier unavailable data cannot be manufactured.
- Closed-trade pp retained for old comparisons; marked net includes final open trade valued at last close less hypothetical exit costs. Fully invested 1× compounded equity, close-to-close peak drawdown and adverse OHLC estimate plus MAE. OHLC adverse estimate misses intrabar peak chronology; not an exact worst-case drawdown. Gaps may drop positions and invalidate results. R only for initial stop rules, not time/opposite rules.
- Funding uses archived rate fractions, signed by direction, multiplied by a preceding closed timeframe price proxy; intrabar exit vs funding ordering ambiguous. Funding coverage is reported, never invented. Double fees and slippage rerun all fills; funding unchanged.
- Matched random decisions preserve UTC month and signal directions, use same execution rules; resulting trade counts can differ. Forward raw-value diagnostic subtracts unconditional mean; each horizon already uses non-overlapping samples, but dependence remains.
- Every optimizer call logs options before simulation. Count N includes regular and double-cost simulation evaluations and retries within this configuration. Daily fixed-notional marked P&L increments at stressed costs feed one-sided Newey–West HAC p-value; Bonferroni adjustment uses N. It is conservative conditional on valid marginal p-values, but approximate and cannot correct past unlogged research. CSCV/PBO uses six chronological return blocks of the fixed training grid only; does not include adaptive Optuna trials or purging and is diagnostic. Circular block intervals are descriptive after selection.
- Optional sealed date locks finalists per market and final period and resumes saved results; fixed benchmark and legacy audit do not inspect sealed dates. Research reads the notebook project cutoff file automatically; an environment variable can impose a stricter cutoff. Dates through November 2026 cannot be declared sealed. All previously inspected periods, including 2026, remain exploratory.
- Top-50 snapshot remains because requested; survivorship bias persists and pair counts are descriptive, not IID replications. A historical constituent database and delisted contracts are needed for a point-in-time universe.
- TA-Lib audit on deterministic non-flat 1,500-bar fixture: RSI, EMA, ATR and SMA agree to floating-point precision; flat RSI convention differs (Replay 50, TA-Lib 0). Literature for finite FRAMA/range estimates does not transfer automatically. Crypto 24/7 gap term and jump/diffusion assumptions require explicit empirical tests.
- Current engine remains single position, closed-bar decisions, and timeframe OHLC stop-first. It does not claim to reproduce full original strategy execution or funding mark history. No leverage/liquidation, portfolio cross-market exposure, purged CV or PBO of Optuna paths are implemented.

## Further verification

End-to-end notebook smoke test used one synthetic local 1m market, 12 months, reduced grid. It verifies execution and export, not profitability. The full 50-market optimizer must be rerun locally; previous checkpoint fingerprints change because execution and screening changed.

### Fixed minute-execution sensitivity (additional offline output)

The notebook now runs a separate `source_execution.csv` comparison for BTC by default. `SOURCE_AUDIT_PAIRS=["ALL"]` runs it for all available target markets; `[]` disables it. It uses the same JS signal definitions, actual 1m execution candles, the community 1,075-minute time stop, 1.5% stop and 3% target, optional BB re-entry exit, one versus three equally funded fixed-notional virtual slots, and the Freqtrade 001 5m signal with net ROI thresholds 5/4/3/1% at 0/20/30/60 minutes, 10% stop and profit-only signal exits. The exact original exchange, order model, VWAP session, HA initialization, leverage, position allocation and funding mark are not known or reproduced. It includes available funding, doubles fee/slippage for stress, logs all fixed variants and excludes the sealed final interval. Source audit numbers are not importable Research presets because the chart engine is single-position and timeframe OHLC-based.
