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
| Mobile layout (390 px: single column + bottom nav, no horizontal overflow, symbol pick returns to chart) | browser run, touch emulation | pass |
| Accessibility audit (screen reader, full keyboard on watchlist), load test | not done | open |
| On-chain, options, footprint, forecasts, agents | not implemented | open |
