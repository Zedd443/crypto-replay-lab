# Prior negative results — exploratory record, December 2026

Transcribed from the prior crypto Research Lab roadmap/report summaries and Replay Lab EDGE_EVIDENCE / RESEARCH_AUDIT. These are different experimental designs; do not pool the metrics, treat a paper claim as replication, or select a configuration on these notes. No new historical backtest was run to create this document.

- Fixed cointegration transfer: 378 pair-fold tests; ETH-only outcome passed 1 of 42. Fixed transfer for nine altcoins had nominal intervals containing zero. Subsequent historical C01 economic evaluation (2025-01-01 to 2026-10-23) failed.
- Cross-sectional report 27: logistic/momentum/reversal expectancy -0.1124488/-0.1126950/-0.1273388% per basket; stress -0.292482/-0.292727/-0.307370%; 7,518 baskets. PF approximately 0.59/0.63/0.59.
- Prospective-design report 28 (historical results): dual/single gross +0.005360/+0.000397%, standard-cost expectancy -0.050243/-0.119618%, even 1bp cost yielded -0.003907/-0.019605%.
- Features report 30: six configurations had positive gross expectancy (+0.00091% to +0.03907%), all negative at standard cost (-0.10745% to -0.07237%); nominal intervals at 1bp crossed zero.
- OBV report 38: four variants, standard net expectancy -0.113417/-0.088475/-0.095020/-0.113219%; stress -0.293453/-0.268517/-0.275051/-0.293247%, 6,047 trades. A fixed 4h adaptation, not exact external replication.
- BTC Jan–Nov 2026 Replay Lab: DFT 1h approximately +26.67 percentage points additive after costs (92 trades), selected after inspecting this period, not a clean holdout. OBV, Bollinger and BB/VWAP net negative. Freqtrade 001 1h had no closed trades and one open; a separate approximate 5m source execution comparison was negative. Approximate gross/normal costs (pp): DFT 37.7/11.1, OBV 10.1/12.4, Bollinger 11.1/20.0, BB/VWAP 26.5/45.8. At twice normal costs the last three need ~59%, 72%, 71% less cost at unchanged gross just to break even. This is not a forecast; reducing turnover can also reduce gross. 
- Prior universe lists delisted-group symbols WAVES, XEM, ORBS, LOOM, OMG. Archive presence does not verify specific USD-M contract lifecycle dates or a full historical constituent set.

The evidence favors fewer source-grounded hypotheses, diagnosis of gross versus net, and explicit execution replication gaps. It does not establish either that no edge exists or that DFT is deployable.
