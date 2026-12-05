# AXON — Data catalog

| Source | Used for | Access | Failure behaviour |
|---|---|---|---|
| Hyperliquid `/info` (candleSnapshot, metaAndAssetCtxs, l2Book) | history, contexts (mark, OI, volume, funding, premium), book | public REST | boot shows OFFLINE; panels show "n/a"; contexts retried every 12 s |
| Hyperliquid WebSocket (allMids, candle, trades, l2Book) | live prices, candles, sub-minute candles, book | public WS | reconnect (backoff+jitter), STALE banner after 20 s silence |
| Marches `/api/crypto` (CoinGecko) | market cap, BTC dominance | site API | "n/a" |
| Marches `/api/sentiment` | Fear & Greed | site API | "n/a" |
| Marches `/api/news?q=` (Yahoo Finance) | headlines (title, publisher, link only) | site API | note in STREAM |
| Marches `/api/bot` | paper LLM account (positions, fills) | site API | "indisponible" |
| Coinbase Exchange ticker | spot vs perp comparison | public REST | "n/a" |

Not available / not used: Binance (blocked from browsers here), liquidations, on-chain, options, historical order flow (Hyperliquid public API returns ~10 recent trades only). Sub-minute candles exist only from page-open. Responses served from the service-worker offline cache are rejected as stale.
