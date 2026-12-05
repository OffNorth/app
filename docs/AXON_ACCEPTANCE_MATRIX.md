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
| Mobile layout, accessibility audit, load test | not done | open |
| Liquidations, on-chain, options, footprint, forecasts, agents | not implemented | open |
