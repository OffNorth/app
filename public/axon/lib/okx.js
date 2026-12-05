// AXON — client OKX (API publique, sans clé) : liquidations forcées et échanges des perps USDT linéaires.
// Hyperliquid ne publie aucun flux de liquidations public ; OKX est la seule source gratuite accessible ici. C'est UNE bourse, pas le marché entier.
export const REST = 'https://www.okx.com/api/v5';
export const WS_URL = 'wss://ws.okx.com/ws/v5/public';

async function api(path, { fetcher = fetch, timeoutMs = 10000 } = {}) {
  const r = await fetcher(`${REST}${path}`, { signal: AbortSignal.timeout(timeoutMs) }); if (!r.ok) throw new Error(`OKX HTTP ${r.status}`);
  const j = await r.json(); if (j.code !== '0') throw new Error(`OKX ${j.code} ${j.msg || ''}`.trim()); return j.data || [];
}

/** Contrats USDT linéaires : Map instId → { coin, ctVal (taille de base par contrat) }. Les contrats inverses/USDC sont ignorés (unités différentes). */
export function parseInstruments(rows) {
  const m = new Map();
  for (const r of rows || []) { const v = +r.ctVal; if (r.ctType === 'linear' && r.settleCcy === 'USDT' && r.state !== 'suspend' && v > 0 && r.instFamily?.endsWith('-USDT')) m.set(r.instId, { coin: r.instFamily.slice(0, -5), ctVal: v, instId: r.instId }); }
  return m;
}
export const instruments = (deps) => api('/public/instruments?instType=SWAP', deps).then(parseInstruments);

/** Ligne de liquidation OKX → { id, t (ms), coin, inst, side ('long' = position longue liquidée, vendue de force), px (prix de faillite), base, usd } ; null si invalide. */
export function normLiq(d, instId, inst) {
  const sz = +d.sz, px = +d.bkPx, t = +(d.ts || d.time), ct = inst?.ctVal;
  if (!(sz > 0) || !(px > 0) || !(t > 0) || !(ct > 0) || (d.posSide !== 'long' && d.posSide !== 'short')) return null;
  const base = sz * ct; return { id: `${instId}|${t}|${d.bkPx}|${d.sz}|${d.posSide}`, t, coin: inst.coin, inst: instId, side: d.posSide, px, base, usd: base * px };
}
export function parseLiqRows(data, insts) {
  const out = []; for (const e of data || []) { const inst = insts.get(e.instId); if (!inst) continue; for (const d of e.details || []) { const l = normLiq(d, e.instId, inst); if (l) out.push(l); } } return out;
}
/** Historique récent d'une famille (BTC → BTC-USDT) : au plus 100 lignes les plus récentes. */
export const liqHistory = async (coin, insts, deps) => parseLiqRows(await api(`/public/liquidation-orders?instType=SWAP&instFamily=${encodeURIComponent(coin)}-USDT&state=filled`, deps), insts);

export function normTrade(d, inst) {
  const px = +d.px, sz = +d.sz * (inst?.ctVal || 0), t = +d.ts; const side = d.side === 'buy' ? 'buy' : d.side === 'sell' ? 'sell' : null;
  return px > 0 && sz > 0 && t > 0 && side ? { time: t / 1000, px, sz, tid: `okx${d.tradeId}`, side } : null;
}
export const tradesHistory = async (instId, insts, deps) => (await api(`/market/trades?instId=${encodeURIComponent(instId)}&limit=500`, deps)).map((d) => normTrade(d, insts.get(instId))).filter(Boolean);
/** Hyperliquid : 'B' = acheteur agressif (taker achète), 'A' = vendeur agressif. */
export const hlSide = (s) => (s === 'B' ? 'buy' : s === 'A' ? 'sell' : null);

/** WebSocket OKX : même discipline que HLSocket (reconnexion avec attente exponentielle + gigue, ping texte, état stale, abonnements rejoués). */
export class OkxSocket {
  constructor({ url = WS_URL, WS = globalThis.WebSocket, onStatus = () => {}, staleMs = 25000, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (h) => clearTimeout(h), rand = Math.random, now = () => Date.now() } = {}) {
    Object.assign(this, { url, WS, onStatus, staleMs, setTimer, clearTimer, rand, now }); this.subs = new Map(); this.ws = null; this.attempt = 0; this.status = 'idle'; this.lastMsg = 0; this.msgCount = 0; this.reconnects = 0; this.closedByUser = false;
  }
  setStatus(s) { if (s !== this.status) { this.status = s; this.onStatus(s); } }
  connect() {
    this.closedByUser = false; this.setStatus(this.attempt ? 'reconnecting' : 'connecting'); const ws = this.ws = new this.WS(this.url);
    ws.onopen = () => { this.attempt = 0; this.lastMsg = this.now(); this.setStatus('open'); for (const s of this.subs.values()) this.send({ op: 'subscribe', args: [s.arg] }); this.beat(); };
    ws.onmessage = (ev) => { this.lastMsg = this.now(); if (this.status === 'stale') this.setStatus('open'); if (ev.data === 'pong') return; this.msgCount++; let m; try { m = JSON.parse(ev.data); } catch { return; } this.route(m); };
    ws.onclose = () => { this.clearTimer(this.timer); if (this.ws === ws) this.ws = null; if (!this.closedByUser) this.retry(); else this.setStatus('closed'); };
    ws.onerror = () => { try { ws.close(); } catch { /* déjà fermé */ } };
  }
  retry() { this.setStatus('reconnecting'); this.attempt++; this.reconnects++; const delay = Math.min(30000, 1000 * 2 ** Math.min(this.attempt - 1, 5)) * (0.5 + this.rand() * 0.5); this.retryDelay = delay; this.setTimer(() => { if (!this.closedByUser) this.connect(); }, delay); }
  beat() { this.clearTimer(this.timer); this.timer = this.setTimer(() => { if (!this.ws) return; const idle = this.now() - this.lastMsg; if (idle > this.staleMs * 2) { try { this.ws.close(); } catch { /* ignoré */ } return; } if (idle > this.staleMs) this.setStatus('stale'); if (this.ws.readyState === 1) this.ws.send('ping'); this.beat(); }, 15000); }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  /** subscribe({ channel, instType | instId }, handler(data[])) → désabonnement. */
  subscribe(arg, handler) {
    const k = JSON.stringify(arg); let s = this.subs.get(k); if (!s) { s = { arg, handlers: new Set() }; this.subs.set(k, s); this.send({ op: 'subscribe', args: [arg] }); } s.handlers.add(handler);
    return () => { s.handlers.delete(handler); if (!s.handlers.size) { this.subs.delete(k); this.send({ op: 'unsubscribe', args: [arg] }); } };
  }
  route(m) { if (!m.arg || !Array.isArray(m.data)) return; const s = this.subs.get(JSON.stringify(m.arg)); if (!s) return; for (const h of s.handlers) { try { h(m.data); } catch (e) { console.error('[axon] okx handler', e); } } }
  close() { this.closedByUser = true; this.clearTimer(this.timer); try { this.ws?.close(); } catch { /* ignoré */ } this.setStatus('closed'); }
}
