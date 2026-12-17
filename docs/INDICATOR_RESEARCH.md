# Indicator research: RSI, baseline TA and ICT/SMC

Status: **candidate hypotheses**, not profitable signals or audited strategy rules.

## Evidence hierarchy
1. Reproducible, timestamp-causal execution + net costs + chronological OOS / walk-forward + multiple-testing correction.
2. Academic empirical evidence with well-defined markets, periods and benchmark.
3. Public TradingView source code, documentation and community use — useful for formalization, **not proof of profitability**.
4. Screenshots, before/after demonstrations, social media win rates — do not use as acceptance evidence.

## Reviewed references
- LuxAlgo SMC public Pine script: BOS/CHoCH, equal highs/lows, order blocks, fair value gaps, premium/discount. Developer itself states liquidity/institutional interpretation is not empirically proven: https://www.tradingview.com/script/CnB3fSph-Smart-Money-Concepts-SMC-LuxAlgo/
- WillyAlgoTrader HTF Sweep CISD Setups: community tool describes HTF sweep → CISD displacement → FVG/OB/IFVG entries, optional SMT and alerts. The claimed signal performance is **not** independently audited here: https://www.tradingview.com/script/M0FCXfZC-HTF-Sweep-CISD-Setups-WillyAlgoTrader/
- Open-source independent sweep+CISD example: https://www.tradingview.com/script/u7X05Lva-cd-sweep-cisd-Cx/
- 2023 crypto TA study on BTC/USDT, ETH/USDT, August 2017–October 2023: pre-Dec-2021 profitable rules generally failed subsequent OOS tests after data-snooping controls: https://pubs.sciepub.com/jfe/11/4/2/index.html
- Deprez & Frömmel (2024), some simple BTC technical rules show risk-adjusted OOS benefit after considering costs and data mining (not unconditional guarantee of RSI efficacy): https://www.sciencedirect.com/science/article/pii/S1059056024003010
- SMC research preprint (2026) formalized 44 detectors on daily US stocks; no detector beat a matched random-entry baseline after multiple-testing controls. **Not peer-reviewed nor directly equivalent to BTC intraday futures**: https://papers.ssrn.com/sol3/papers.cfm?abstract_id=7483658

## Research workstreams
A. Baseline: no filter / random time-matched events / mechanical breakout with fixed risk.
B. HTF sweep: wick breaks **previous completed** HTF high/low and candle closes back inside.
C. LTF CISD: only on confirmed bar, with parameterized displacement (e.g., candle body/ATR >= threshold).
D. Add one filter at a time: FVG or IFVG retest, order block, volatility/range, volume/RVOL, session time and market regime.
E. Comparator: RSI/MACD/EMA conditions as independently adjustable candidates, never hardcoded 'best' or deleted solely by reputation.

### Outcome protocol
For every strategy version record source/market/symbol/timeframe, event timestamp, confirmation lag, fixed SL/TP and position size, fee/slippage/funding assumptions, ambiguous fills, and all attempted variants including failures. Evaluate net expectancy R, PF, WR, payoff, drawdown, confidence intervals, walk-forward/holdout; compare against matched null in the same market/regime. **Confluence increases conditions; it does not automatically add independent information.**

### Priority
- Current PR: chart drawing interaction and causal replay stepping.
- Next: editable indicator parameters, reliable order ledger, fee-aware trade analytics, strategy tag and OOS engine.
- After: reproducible ICT/SMC event detectors with causal timing; not wholesale copy of protected Pine code.

Open-source TradingView scripts may still have House Rules or license constraints. Independently recreate documented behavior and compare test outputs rather than copying source without reviewing permissions.

## 2026-12-17 registry review

[Generated shortlist](candidates.csv) covers 100 implemented and 150 deferred hypotheses. Run `node scripts/catalog.mjs` from the root. The score is an engineering screen. Columns are academic support /20, independent replication /15, robustness /15, clarity /15, incremental information /10, crypto relevance /10, input availability /10 and computational fit /5. Unverified evidence gets zero. No independent replication credit was assigned. Range estimates get limited robustness credit from a G7 comparison. Deferred concepts use coarse group priors, with no redundancy credit until implemented. These scores are provisional and cannot rank returns.

The nearest comparator uses mean absolute Spearman across four rolling 120-bar windows of a deterministic oscillator transitioning into drift. Jaccard compares top quintile timestamps with that comparator. Incremental points equal rounded 10 × (1 − nearest mean absolute correlation). No eligible pair means zero credit. Ties and small samples influence this test. For example GK and Parkinson behave almost identically here despite different formulas. Repeat on real assets, regimes and costs before combining features.

### Source key

- P. Michael Parkinson (1980), [The Extreme Value Method for Estimating the Variance of the Rate of Return](https://www-2.rotman.utoronto.ca/~kan/3032/pdf/FinancialAssetReturns/Parkinson_JB_1980.pdf). Journal paper, public PDF excerpt. Range can improve stock variance estimation under diffusion assumptions. Gaps and jumps matter.
- R. Burak Korkusuz (2026), [Is complexity always better? A model-free assessment of range-based volatility estimators](https://doi.org/10.1007/s00181-025-02873-3). Empirical Economics, RePEc abstract only. GK performed strongly among Parkinson, GK, RS and YZ for G7 indices. Crypto transfer untested.
- BV. Ole E. Barndorff-Nielsen and Neil Shephard (2004), [Power and Bipower Variation with Stochastic Volatility and Jumps](https://doi.org/10.1093/jjfinec/nbh001). Journal abstract. Bipower provides a continuous variation benchmark under model assumptions. The local jump fraction uses the positive difference from realized variance without a significance test.
- A. Yakov Amihud (2002), [Illiquidity and stock returns: cross-section and time-series effects](https://www.cis.upenn.edu/~mkearns/finread/amihud.pdf). Journal paper, public PDF excerpt. US equity absolute returns per dollar traded proxy price impact. Here close × base volume estimates quote turnover. Undefined with zero volume.
- Roll. Richard Roll (1984), [A Simple Implicit Measure of the Effective Bid-Ask Spread in an Efficient Market](https://doi.org/10.1111/j.1540-6261.1984.tb03897.x). Journal abstract. Serial covariance can proxy trading frictions. Positive covariance leaves the square root undefined. No observed quotes.
- FR. John Ehlers, [FRAMA – Fractal Adaptive Moving Average](https://c.mql5.com/forextsd/forum/208/FRAMA%20g%20Fractal%20Adaptive%20Moving%20Average.pdf), public technical note, year unverified. Adaptation trades lag against noise. The local finite-window filter recomputes its initial state on every window.
- TA and QC. [TA-Lib Functions](https://ta-lib.org/functions/) and [QuantConnect Supported Indicators](https://www.quantconnect.com/docs/v2/writing-algorithms/indicators/supported-indicators). Public software catalogs, undated. Concept references only. Implementations here use independent finite windows and can differ from recursive library outputs.
- Context. Danial Saef, Odett Nagy, Sergej Sizov and Wolfgang Karl Härdle (2021), [Understanding jumps in high frequency digital asset markets](https://arxiv.org/abs/2110.09429). Public preprint, paper text inspected. High-frequency crypto jumps cluster around extreme events. This motivates checking jumps and volatility against microstructure effects.
- Context. Zura Kakushadze (2016), [101 Formulaic Alphas](https://arxiv.org/abs/1601.00991), public preprint abstract. Low average correlations among studied alphas motivated redundancy checks. No portfolio performance is transferred here.

All other new rows are experimental. No paid sources, user papers or scripts were imported. Screening also considered [lookahead testing](https://www.freqtrade.io/en/2025.1/lookahead-analysis/), [mean reversion](https://www.quantstart.com/articles/Basics-of-Statistical-Mean-Reversion-Testing/) and [vectorbt](https://vectorbt.dev/api/indicators/basic/). Source coverage is partial.

Each estimator in [studies.js](../frontend/src/studies.js) uses n bars plus the previous close. Defaults are 20 plus one, with a 10–100 input range. Calculations restart at spacing breaks. Undefined ratios and unsupported estimators yield no point. Percent/variance labels use per-bar or window units and no annualization. The pivot output is available on confirmation. Fractal, cycle, and regime estimates are especially sensitive to short windows. Liquidity and tick direction are bar proxies. Profile volume is assigned to typical price across twelve bins.
