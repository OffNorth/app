// AXON — client Hyperliquid (API publique, sans clé) : REST pour l'historique et les contextes, WebSocket pour le temps réel.
// Reconnexion automatique avec attente exponentielle et gigue, battement de cœur, abonnements rejoués, et état « stale » explicite :
// un flux muet n'est jamais présenté comme en direct.
export const REST = 'https://api.hyperliquid.xyz/info';
export const WS_URL = 'wss://api.hyperliquid.xyz/ws';
export const INTERVALS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '8h': 28800, '12h': 43200, '1d': 86400, '3d': 259200, '1w': 604800, '1M': 2592000 };

export async function info(body, { fetcher = fetch, timeoutMs = 12000 } = {}) {
  const res = await fetcher(REST, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw Object.assign(new Error(`Hyperliquid ${body.type} : HTTP ${res.status}`), { status: res.status });
  return res.json();
}

/** Bougie Hyperliquid { t, T, o, h, l, c, v, n } (ms, textes) → { time (s), open, high, low, close, volume, trades } ; null si invalide. */
export function normCandle(r) {
  const c = { time: Math.floor(+r.t / 1000), open: +r.o, high: +r.h, low: +r.l, close: +r.c, volume: +r.v, trades: +r.n || 0 };
  return [c.time, c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0) && c.high >= c.low ? c : null;
}

/** Historique : de startMs à endMs, par pages (5000 bougies au plus par appel), sans doublon, trié. */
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

/** Contextes de tous les contrats : [{ coin, mark, mid, prevDay, change24hPct, funding (par heure), fundingAnnPct, oiUsd, volUsd, premium, maxLev }] */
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

export class HLSocket {
  constructor({ url = WS_URL, WS = globalThis.WebSocket, onStatus = () => {}, staleMs = 20000, deadMs = 40000, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (h) => clearTimeout(h), rand = Math.random, now = () => Date.now() } = {}) {
    Object.assign(this, { url, WS, onStatus, staleMs, deadMs, setTimer, clearTimer, rand, now });
    this.subs = new Map(); this.ws = null; this.attempt = 0; this.status = 'idle'; this.lastMsg = 0; this.closedByUser = false; this.reconnects = 0; this.msgCount = 0;
  }
  setStatus(s) { if (s !== this.status) { this.status = s; this.onStatus(s); } }
  connect() {
    this.closedByUser = false; this.setStatus(this.attempt ? 'reconnecting' : 'connecting');
    const ws = this.ws = new this.WS(this.url);
    ws.onopen = () => { this.attempt = 0; this.lastMsg = this.now(); this.setStatus('open'); for (const s of this.subs.values()) this.send({ method: 'subscribe', subscription: s.sub }); this.beat(); };
    ws.onmessage = (ev) => { this.lastMsg = this.now(); this.msgCount++; if (this.status === 'stale') this.setStatus('open'); let m; try { m = JSON.parse(ev.data); } catch { return; } this.route(m); };
    ws.onclose = () => { this.clearTimer(this.timer); if (this.ws === ws) this.ws = null; if (!this.closedByUser) this.retry(); else this.setStatus('closed'); };
    ws.onerror = () => { try { ws.close(); } catch { /* déjà fermé */ } };
  }
  retry() {
    this.setStatus('reconnecting'); this.attempt++; this.reconnects++;
    const delay = Math.min(30000, 1000 * 2 ** Math.min(this.attempt - 1, 5)) * (0.5 + this.rand() * 0.5); // exponentiel plafonné, gigue 50–100 %
    this.retryDelay = delay; this.setTimer(() => { if (!this.closedByUser) this.connect(); }, delay);
  }
  beat() {
    this.clearTimer(this.timer);
    this.timer = this.setTimer(() => {
      if (!this.ws) return; const idle = this.now() - this.lastMsg;
      if (idle > this.deadMs) { try { this.ws.close(); } catch { /* ignoré */ } return; }
      if (idle > this.staleMs) this.setStatus('stale');
      this.send({ method: 'ping' }); this.beat();
    }, 10000);
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  key(sub) { return JSON.stringify(sub); }
  /** subscribe({ type: 'candle', coin, interval }, handler) → fonction de désabonnement. */
  subscribe(sub, handler) {
    const k = this.key(sub); let s = this.subs.get(k);
    if (!s) { s = { sub, handlers: new Set() }; this.subs.set(k, s); this.send({ method: 'subscribe', subscription: sub }); }
    s.handlers.add(handler);
    return () => { s.handlers.delete(handler); if (!s.handlers.size) { this.subs.delete(k); this.send({ method: 'unsubscribe', subscription: sub }); } };
  }
  route(m) {
    const d = m.data; if (!d || m.channel === 'subscriptionResponse' || m.channel === 'pong') return;
    for (const s of this.subs.values()) {
      const t = s.sub.type; if (t !== m.channel) continue;
      if (t === 'candle' && !(d.s === s.sub.coin && d.i === s.sub.interval)) continue;
      if (t === 'trades' && !(Array.isArray(d) && d[0]?.coin === s.sub.coin)) continue;
      if (t === 'l2Book' && d.coin !== s.sub.coin) continue;
      for (const h of s.handlers) { try { h(d); } catch (e) { console.error('[axon] handler', e); } }
    }
  }
  close() { this.closedByUser = true; this.clearTimer(this.timer); try { this.ws?.close(); } catch { /* ignoré */ } this.setStatus('closed'); }
}

export const tradesFromWs = (arr) => arr.map((t) => ({ time: +t.time / 1000, px: +t.px, sz: +t.sz, tid: t.tid, side: t.side })).filter((t) => t.px > 0 && t.sz > 0);
