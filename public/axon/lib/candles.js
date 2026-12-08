// AXON — bougies construites à partir d'échanges réels horodatés (sous-minute) et mise à jour incrémentale.
// Règles : seaux fixes alignés sur l'UTC ; ouverture/clôture = premier/dernier échange par (heure, identifiant) ; aucun échange = aucune bougie
// (jamais de bougie inventée ni d'interpolation) ; les doublons (même identifiant) sont ignorés ; un échange en retard corrige son seau.

export const bucketStart = (tSec, sec) => Math.floor(tSec / sec) * sec;

/** trades : [{ time (s, peut être décimal), px, sz, tid? }] → bougies { time, open, high, low, close, volume, trades, notional } triées. */
export function aggregateTrades(trades, sec) {
  const seen = new Set(), by = new Map();
  const sorted = [...trades].sort((a, b) => a.time - b.time || String(a.tid ?? '').localeCompare(String(b.tid ?? '')));
  for (const t of sorted) {
    if (!(t.px > 0) || !(t.sz > 0) || !Number.isFinite(t.time)) continue; // événement mal formé : écarté
    if (t.tid != null) { if (seen.has(t.tid)) continue; seen.add(t.tid); }
    const k = bucketStart(t.time, sec), b = by.get(k);
    if (!b) by.set(k, { time: k, open: t.px, high: t.px, low: t.px, close: t.px, volume: t.sz, trades: 1, notional: t.px * t.sz });
    else { b.high = Math.max(b.high, t.px); b.low = Math.min(b.low, t.px); b.close = t.px; b.volume += t.sz; b.trades++; b.notional += t.px * t.sz; }
  }
  return [...by.values()].sort((a, b) => a.time - b.time);
}

/** Agrégateur en direct : push(trade) → bougie mise à jour (ou null si doublon / hors fenêtre conservée). */
export class LiveAggregator {
  constructor(sec, keep = 600) { this.sec = sec; this.keep = keep; this.trades = []; this.seen = new Set(); this.candles = new Map(); }
  push(t) {
    if (!(t.px > 0) || !(t.sz > 0) || !Number.isFinite(t.time)) return null;
    if (t.tid != null) { if (this.seen.has(t.tid)) return null; this.seen.add(t.tid); }
    const k = bucketStart(t.time, this.sec);
    this.trades.push(t);
    // seau recalculé depuis ses échanges : un échange en retard donne exactement le même résultat qu'un ordre d'arrivée correct
    const inBucket = this.trades.filter((x) => bucketStart(x.time, this.sec) === k).sort((a, b) => a.time - b.time || String(a.tid ?? '').localeCompare(String(b.tid ?? '')));
    const c = aggregateTrades(inBucket.map((x) => ({ ...x, tid: null })), this.sec)[0];
    this.candles.set(k, c);
    if (this.candles.size > this.keep) { const old = [...this.candles.keys()].sort((a, b) => a - b).slice(0, this.candles.size - this.keep); for (const o of old) this.candles.delete(o); this.trades = this.trades.filter((x) => bucketStart(x.time, this.sec) >= Math.min(...this.candles.keys())); }
    if (this.seen.size > 50_000) this.seen = new Set([...this.seen].slice(-25_000));
    return c;
  }
  list() { return [...this.candles.values()].sort((a, b) => a.time - b.time); }
}

/** Fusionne une bougie reçue (historique ou flux) dans la liste : remplace le même instant, ajoute à la fin, ignore ce qui est plus ancien que la dernière bougie sans y correspondre. Retourne true si la liste a changé. */
export function applyCandle(list, c) {
  if (!c || !Number.isFinite(c.time) || !(c.close > 0)) return false;
  const last = list[list.length - 1];
  if (!last || c.time > last.time) { list.push(c); return true; }
  if (c.time === last.time) { list[list.length - 1] = c; return true; }
  let lo = 0, hi = list.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].time === c.time) { list[m] = c; return true; } list[m].time < c.time ? (lo = m + 1) : (hi = m - 1); }
  return false; // bougie plus ancienne absente de la liste : pas insérée en silence
}
