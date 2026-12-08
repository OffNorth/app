// AXON — flux d'ordres mesuré : chaque échange réel porte le côté de l'agresseur (taker). Delta = achats agressifs − ventes agressives.
// Aucune estimation : la couverture est « depuis l'ouverture de la page » (+ éventuel rattrapage REST daté), jamais présentée comme un historique complet.
export class FlowTracker {
  constructor(max = 20000) { this.max = max; this.t = []; this.ids = new Set(); this.since = Date.now(); this.firstT = null; }
  /** trade : { time (s), px, sz (base), side 'buy'|'sell', tid } ; retourne false si invalide ou doublon. */
  push(x) {
    if (!x || !(x.px > 0) || !(x.sz > 0) || !Number.isFinite(x.time) || (x.side !== 'buy' && x.side !== 'sell')) return false;
    if (x.tid != null) { if (this.ids.has(x.tid)) return false; this.ids.add(x.tid); }
    this.t.push({ time: x.time, px: x.px, usd: x.px * x.sz, side: x.side, tid: x.tid }); if (this.firstT == null || x.time < this.firstT) this.firstT = x.time;
    if (this.t.length > this.max) { for (const d of this.t.splice(0, this.t.length - this.max)) this.ids.delete(d.tid); } return true;
  }
  windows(secs = [60, 300, 900], now = Date.now() / 1000) {
    return secs.map((s) => { let buy = 0, sell = 0, n = 0; for (const x of this.t) if (x.time >= now - s && x.time <= now + 5) { if (x.side === 'buy') buy += x.usd; else sell += x.usd; n++; } const tot = buy + sell;
      return { sec: s, buyUsd: buy, sellUsd: sell, delta: buy - sell, n, buyPct: tot > 0 ? (buy / tot) * 100 : null, complete: this.firstT != null && this.firstT <= now - s }; });
  }
  /** Delta cumulé par intervalle de binSec : [{ time, delta, cvd }] ; les intervalles sans échange ne sont pas inventés (cvd reporté). */
  cvd(binSec = 15) { const m = new Map(); for (const x of this.t) { const k = Math.floor(x.time / binSec) * binSec; m.set(k, (m.get(k) || 0) + (x.side === 'buy' ? x.usd : -x.usd)); } let c = 0; return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([time, delta]) => ({ time, delta, cvd: (c += delta) })); }
  big(minUsd, n = 40) { return this.t.filter((x) => x.usd >= minUsd).sort((a, b) => b.time - a.time).slice(0, n); }
  /** Seuil de « gros échange » : fraction du volume 24 h, bornée. */
  static bigThreshold(volUsd24h) { return Math.min(500e3, Math.max(10e3, (volUsd24h || 0) * 2e-5)); }
}
