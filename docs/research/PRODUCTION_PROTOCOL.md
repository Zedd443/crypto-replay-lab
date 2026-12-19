# Production research protocol — decision record

**Production means the research process, not automated capital allocation.** All historical 2023–2026 results are exploratory. No candidate is confirmed; do not interpret a positive backtest as proof. The decision supersedes the historical ranking /100 in INDICATOR_RESEARCH.md (engineering prioritization only).

## Discovery and freeze

- `discovery_leads.jsonl`: 274 search leads, deduplicated by search result title/URL, not 274 verified independent strategies. Some may be duplicate concepts, off-scope, inaccessible, or poor quality. No target returns were used to select these links.
- `review_registry.json`: three partial source reviews. Extract actual entry/exit, sizing, timeframe, instruments, sample, costs, date, provenance, reported results and deviations before marking a source reviewed. Record rejection, accepted, or shortlist; independently replicated is separate. The lock requires at least 250 reviewed records and 100 distinct accepted concepts. Do not fabricate missing fields.
- `legacy_provenance.csv`: all original 116 local rules, 84 Experimental and 32 Adaptation. Their method references do not independently validate local crypto strategy returns. Ten newer external-rule adaptations are in SIGNAL_RULES.csv, not in the 116 count.
- `negative_results.md`: prior lab evidence, not another backtest.

The 80 configuration maximum is 23 replication, 30 modifications (at most 3 per parent), 15 combinations, 12 intraday; no automatic grid or Optuna. Each executable configuration is a competing portfolio return stream, including economic failures. Stress scenarios are not new candidates unless used for selection. All source deviations must be declared. An unfilled budget is allowed. A reviewed shortlist is mandatory, and all input files must already be committed. Freeze creates a Git tag and local immutable input/data hash lock. No experiment is started merely by updating this repo.

## Operation (same notebook)

```powershell
git pull
python -m pip install -r notebooks/requirements.txt
python -m scripts.production_research status
```

Open `notebooks/strategy_optimizer_offline.ipynb`. Select `RESEARCH_MODE="production"`, `PROTOCOL_ACTION="status"` to check this gate. The default notebook now runs the separate exploratory source batch. Original optimizer remains available with `RESEARCH_MODE="exploratory"`; it is the biased legacy top-50 >$100M nonstable snapshot, not a clean holdout.

After discovery and executable shortlist are reviewed, fill `docs/research/protocol.json` configs and supply a verified local universe manifest. Commit reviewed inputs. Then:

```powershell
python -m scripts.production_research freeze --manifest data/research_protocol/universe.json
python -m scripts.production_research run
```

Freeze refuses incomplete discovery, empty configurations, budget overruns, missing metadata, uncommitted changes or unsupported strategy implementations. Run checks tag and file hashes; changing data requires a new registered experiment. The manifest is a JSON object with `history_complete` (true only with independently verified coverage), `coverage_source` and `assets` array, each with `pair`, `listed` UTC date, `delisted` UTC date or null, `stablecoin` boolean, `lifecycle_source`, `lifecycle_verified`. Do not infer listing or delisting from first/last local file. Historical market-cap snapshots are not available here; the PIT pilot instead uses previous 30 complete days' median true quote volume >=$2M, age >=365 days and max 50 active markets. This differs from top-50 market cap, which stays in legacy mode. Incomplete metadata/price/funding stops the run; no invented closing fill or missing price treated as zero.

## Executable pilot and validation

The implemented directional runner uses the same closed-bar rule and next-open fill engine as Replay Lab. Only fixed-notional-per-position, compounding, isolated 1x fixed initial sleeves are implemented (no liquidation model; insolvency invalidates). The fixed sleeve pool uses the ever-eligible set retrospectively, so this is **not** a fully tradable point-in-time portfolio allocator, and has idle capital drag. No 2x leverage or volatility targeting until portfolio-level sizing, turnover and margin are implemented. Daily marked equity, known eligible dates, funding prior closed candle price proxy, UTC calendar and fees are recorded. True quote volume and full eligible days are mandatory; local funding CSV or Research Lab Parquet can be reused. Both legs of carry, cross-sectional rotation, equal-weight score and sizing overlays remain unsupported and cannot pass freeze. The hard gate is exact same-bar directional confirmation. Other combination implementations require separate code and preregistration.

S0 0.05% fee + 0.01% slippage per fill; S1 0.10% + 0.02%; S2 <=30m 0.10% + 0.03%. Both sides are charged. S1 and S2 (where applicable) must be profitable with >=100 portfolio trades/year and daily marked equity DD <=80% for exploratory Tier 1. This is a screening ceiling, not an acceptable live risk limit. Concentration is a warning. Individual sleeve adverse DD reported; no claimed synchronized intraday portfolio trough.

Outputs: `ledger.json` (all attempted configs and invalid reasons), `universe.json`, `daily_stress_returns.csv`, `inference.json`. No existing ledger is overwritten. First-run full historical benchmark/throughput is unmeasured; currently restart requires a fresh output directory. No automatic resume for this new pilot; legacy notebook retains its checkpoint mechanism.

Uses arch's Romano–Wolf StepM and Hansen SPA with synchronized stationary bootstrap on full common-calendar return differentials (5,10,20,40 days plus estimated optimal block); cash-only family A, paired modifications B, both components D. DSR full/effective N are iid diagnostics; the effective N heuristic is spectral participation ratio, not a proven independent-trial count. Approximate 80% minimum detectable daily mean shift uses synchronized centered stationary bootstrap and max-t threshold. No inference if family member invalid or series constant/incomplete. C information diagnostics remain separate future work. Hard-gate thinning reselects equal numbers of parent decisions within side/causal trend regime, re-runs the actual engine >=500 times (not post-hoc trade deletion). It is not an exposure-matched benchmark; exact duration is not guaranteed. 

**Tier 2 is deliberately unavailable** until strategy-type exposure-matched random benchmark, concentration checks, robustness neighbors, all relevant inference families and genuine investable allocator are ready. This prevents an incomplete benchmark from promoting a false candidate. Tier 3 requires prospective frozen strategy, independent future data, at least 6 months for falsification and 12 months minimum for review, plus risk/return assessment: merely being inside a wide band is not confirmation. No automatic deployment. No forward result has been created.

## Sources
- Zarattini, Pagani, Barbon, Catching Crypto Trends, SSRN 5209907 (2025): https://ssrn.com/abstract=5209907
- BIS Working Paper 1087, Crypto carry: https://www.bis.org/publ/work1087.htm
- Liu, Tsyvinski, Wu, Common Risk Factors in Cryptocurrency: https://www.nber.org/papers/w25882
- arch multiple-comparison methods: https://arch.readthedocs.io/en/latest/multiple-comparison/multiple-comparisons.html

Neither literature support nor the legacy 116 count measures an independently validated edge. All listed limitations are intentional blockers, not silent assumptions.
