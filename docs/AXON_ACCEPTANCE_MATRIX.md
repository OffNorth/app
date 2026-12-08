# AXON — Acceptance matrix (slice 1)

| Requirement | Evidence | Result |
|---|---|---|
| Indicators correct | unit tests vs independent Python references | pass |
| Candle building from trades (UTC buckets, dupes, late trades, no invented bars) | unit tests | pass |
| WS reconnect / stale / replay subscriptions | unit tests (fake socket) | pass |
| Scanner thresholds | unit tests | pass |
| Treemap areas/no overlap | unit test | pass |
| Boot console real checks | browser run: 7 checks + 5 DISABLED lines | pass |
| Live chart against real Hyperliquid, zoom kept on update | browser run | pass |
| Drawings persist across reload; Fib + fan render | browser run | pass |
| Views NORM/HEAT/DEPTH, BOOK, XVEN, palette, panel collapse | browser run, no console errors | pass |
| OKX liquidation conversion (contracts × ctVal × bankruptcy px), dedupe, windows + partial-coverage flag, cascades | unit tests | pass |
| Flow delta/CVD/big trades, no invented bins; OKX socket replay | unit tests | pass |
| LIQ + FLOW tabs, chart markers on real OKX/Hyperliquid data | browser run, no console errors | pass |
| Clawd agent: signal rules, filters, sizing, fees/slippage, stop/target, caps, daily pause, cooldown, kill | unit tests (4) | pass |
| Clawd in browser: patrol, chart follow, paper entry with reasons, kill & flatten | browser run, real data | pass |
| Clawd profitability | not evaluated — paper result proves nothing | open |
| On-chain parsers (stablecoin like-for-like change, BTC, ETH, signals) | unit tests (2) | pass |
| CHAIN tab + top-bar STBL 7D on real DefiLlama / mempool.space / Ethereum RPC | browser run, no console errors | pass |
| Whale / labeled-address tracking | no reliable free source | blocked |
| Mobile layout (390 px: single column + bottom nav, no horizontal overflow, symbol pick returns to chart) | browser run, touch emulation | pass |
| Accessibility: axe-core audit (contrast, names, landmarks, h1, scrollable region) | axe run on 2 tabs: 5 findings fixed, 1 moderate best-practice (`region` on the app grid wrapper) remains; real screen-reader test not done | partial |
| Keyboard: watchlist as listbox (↑ ↓ Home End Enter), focus kept across re-renders | browser run (↓ + Enter selects ETH) | pass |
| Load: 179 rows, live WS + Clawd, 60 s | heap 17 Mo stable, 106 ms long tasks / 60 s, 2.5 k DOM nodes | pass |
| Options, footprint, forecasts, real-money execution | not implemented | open |
| Multi-strategy paper agent: 5 trend strategies (4 h / 1 d), separate books, leaderboard, equity curves | unit tests + browser run | pass |
| Backtest engine: no look-ahead, stop filled at stop price, deterministic | unit tests (3) + browser run on real candles | pass |
| Strategy research: 141 combos, 3 chronological thirds, bootstrap CI | scripts (not shipped); results in AXON_RISK_POLICY.md | done |
| 24/7 server paper agent (Supabase edge function + pg_cron, table axon_paper) | live call + cron ticks observed; server/page strategy equality test | pass |
| Server profitability | needs weeks of trades | open |
| Real-money execution | not built, by policy | open |
