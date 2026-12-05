# AXON — Implementation plan

Scope of slice 1 (this release): foundation, terminal shell, charting. Lives in the Marches site (`public/axon.html`, `public/axon/**`), vanilla ES modules, no build step.

| Phase | Content | Status |
|---|---|---|
| 0 Audit | No AXON codebase existed; decision: build inside Marches site | done |
| 1 Foundation | boot console with real checks (READY/DEGRADED/OFFLINE/DISABLED), CSP, honest states | done |
| 2 Data | Hyperliquid REST + WebSocket client (reconnect, backoff+jitter, heartbeat, stale state), sub-minute candles built from real trades | done |
| 3 Terminal | clocks, market bar, watchlist, resizable/collapsible panels, command palette, workspaces, shortcuts | done |
| 4 Charting | 5 chart types, 9 indicators (validated vs independent Python), 14 drawing tools incl. Fibonacci + Gann fan, compare, log, alerts | done |
| 5 Views | normalized multi-asset, treemap heat map, depth, order-book ladder, cross-venue | done |
| 6 Intelligence | deterministic scanner, news (Yahoo), bot events | partial |
| 7 Next slices | liquidations, on-chain, options, order-flow, agents, forecasts | not started |

Files: `public/axon.html`, `public/axon/{main,chart}.js`, `public/axon/lib/{indicators,candles,hl,scan,fmt,treemap}.js`, `public/axon/axon.css`, tests `test/axon.test.mjs` (+ `axon-ref.json`).
