# Workstation checkpoint · 2026-12-17

Baseline main 344bd50. No repository AGENTS.md. Flask 50 tests, Node 19 tests and build passed after installing dependencies. npm ci originally failed due to missing lockfile. Existing 16 studies include sweep, displacement and confluence. Corrected VWMA volume window.

Implemented active Binance USD-M chart, REST seed, WebSocket updates, capped browser candle cache, active-chart close alerts, manual watchlist RSI scan, observed-price live paper brackets, live drawing history, hash routes, UTC start, extra replay intervals, strict forward-only sessions, playback and PNG/CSV controls. Flask suite 51 passed, Node 21 passed. Browser feed tests use fixtures. Real REST returned BTCUSDT rows, browser access to production failed here. No real orders.

New studies 0/100 in this checkpoint. Next verify numerical fixtures and prefix invariance in registry batches, extend research, then finish remaining chart, execution, alert and review requirements. Live paper is currently separate from replay execution. Live monitoring stops away from active instrument and interval. See README for startup.
