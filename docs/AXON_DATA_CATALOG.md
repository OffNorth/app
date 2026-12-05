# AXON — Data catalog

| Source | Used for | Access | Failure behaviour |
|---|---|---|---|
| Hyperliquid `/info` (candleSnapshot, metaAndAssetCtxs, l2Book) | history, contexts (mark, OI, volume, funding, premium), book | public REST | boot shows OFFLINE; panels show "n/a"; contexts retried every 12 s |
| Hyperliquid WebSocket (allMids, candle, trades, l2Book) | live prices, candles, sub-minute candles, book | public WS | reconnect (backoff+jitter), STALE banner after 20 s silence |
| Marches `/api/crypto` (CoinGecko) | market cap, BTC dominance | site API | "n/a" |
| Marches `/api/sentiment` | Fear & Greed | site API | "n/a" |
| Marches `/api/news?q=` (Yahoo Finance) | headlines (title, publisher, link only) | site API | note in STREAM |
| Marches `/api/bot` | paper LLM account (positions, fills) | site API | "indisponible" |
| OKX REST + WebSocket `wss://ws.okx.com/ws/v5/public` (liquidation-orders SWAP, trades, instruments) | liquidations forcées (une bourse), échanges avec côté du taker, valeur des contrats | public | WS: reconnexion/stale ; REST : « n/a » ; ctVal inconnu → ligne écartée |
| DefiLlama `stablecoins.llama.fi` | USD stablecoin supply + 1d/7d/30d change (like-for-like, null if <90 % coverage) | public REST | "n/a" |
| mempool.space REST | Bitcoin fees, mempool, last block, difficulty adjustment, hashrate | public REST | per-source error line |
| Ethereum public RPC (publicnode) | last block, base fee, gas used | public JSON-RPC | per-source error line |
| Coinbase Exchange ticker | spot vs perp comparison | public REST | "n/a" |

Liquidation coverage: REST backfill returns at most 100 rows per coin; windows longer than the covered span are flagged `*` (partial). Totals are OKX only, never the whole market. Order flow: Hyperliquid live since page open only; OKX gets a 500-trade REST backfill.

Not available / not used: Binance and Bybit (geo-blocked here), labeled whale/exchange flows (Blockchair IP-bans shared IPs, Whale Alert needs a key; unlabeled transfers would mislead), options, historical Hyperliquid order flow (Hyperliquid public API returns ~10 recent trades only). Sub-minute candles exist only from page-open. Responses served from the service-worker offline cache are rejected as stale.

## Added after slice 6
| Source | Used for | Notes |
|---|---|---|
| Hyperliquid candleSnapshot 4h / 1d | trend strategies (page and server), backtests | up to 5000 bars per request |
| Hyperliquid fundingHistory | research only (funding strategies tested: no edge) | rate-limited (HTTP 429), not used live |
| Supabase edge function `axon-agent` (GET) | server paper agent state shown in AGENTS tab | fictitious data, public read |
