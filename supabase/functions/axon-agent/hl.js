export const REST = 'https://api.hyperliquid.xyz/info';
export const WS_URL = 'wss://api.hyperliquid.xyz/ws';
export const INTERVALS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '8h': 28800, '12h': 43200, '1d': 86400, '3d': 259200, '1w': 604800, '1M': 2592000 };
export async function info(body, { fetcher = fetch, timeoutMs = 12000 } = {}) {
  const res = await fetcher(REST, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw Object.assign(new Error(`Hyperliquid ${body.type} : HTTP ${res.status}`), { status: res.status });
  return res.json();
}
export function normCandle(r) {
  const c = { time: Math.floor(+r.t / 1000), open: +r.o, high: +r.h, low: +r.l, close: +r.c, volume: +r.v, trades: +r.n || 0 };
  return [c.time, c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0) && c.high >= c.low ? c : null;
}
export async function candles(coin, interval, startMs, endMs = Date.now(), deps = {}) {
  const sec = INTERVALS[interval]; if (!sec) throw new Error(`intervalle non pris en charge : ${interval}`);
  const out = new Map(); let from = startMs;
  for (let page = 0; page < 6 && from < endMs; page++) {
    const rows = await info({ type: 'candleSnapshot', req: { coin, interval, startTime: from, endTime: endMs } }, deps);
    if (!Array.isArray(rows)) throw new Error('Hyperliquid : réponse inattendue');
    for (const r of rows) { const c = normCandle(r); if (c) out.set(c.time, c); }
    if (rows.length < 4900) break; from = Math.max(...rows.map((r) => +r.T)) + 1;
  }
  return [...out.values()].sort((a, b) => a.time - b.time);
}
export async function contexts(deps) {
  const [meta, ctxs] = await info({ type: 'metaAndAssetCtxs' }, deps);
  return (meta?.universe || []).map((u, i) => {
    const c = ctxs?.[i]; if (!c || u.isDelisted) return null;
    const mark = +c.markPx, prev = +c.prevDayPx;
    return { coin: u.name, mark, mid: +c.midPx || mark, prevDay: prev, change24hPct: prev > 0 ? (mark / prev - 1) * 100 : null, funding: +c.funding, fundingAnnPct: +c.funding * 24 * 365 * 100,
      oiUsd: +c.openInterest * mark, volUsd: +c.dayNtlVlm, premium: +c.premium, maxLev: u.maxLeverage };
  }).filter((x) => x && x.mark > 0);
}
export async function book(coin, deps) {
  const d = await info({ type: 'l2Book', coin }, deps); return parseBook(d);
}
export function parseBook(d) {
  const lv = d?.levels; if (!Array.isArray(lv) || lv.length < 2) return null;
  const side = (a) => a.map((l) => ({ px: +l.px, sz: +l.sz, n: +l.n })).filter((l) => l.px > 0 && l.sz > 0);
  const bids = side(lv[0]), asks = side(lv[1]); if (!bids.length || !asks.length) return null;
  return { coin: d.coin, time: d.time, bids, asks, crossed: bids[0].px >= asks[0].px };
}
