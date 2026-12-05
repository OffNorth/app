// AXON — stockage et agrégation des liquidations (observées, jamais estimées). Toute fenêtre indique sa couverture réelle.
export class LiqStore {
  constructor(max = 6000) { this.max = max; this.list = []; this.ids = new Set(); this.cover = new Map(); this.since = Date.now(); }
  /** Ajoute une liquidation ; false si doublon. */
  add(l) { if (!l || this.ids.has(l.id)) return false; this.ids.add(l.id); this.list.push(l); if (this.list.length > this.max) { const d = this.list.sort((a, b) => a.t - b.t).splice(0, this.list.length - this.max); for (const x of d) this.ids.delete(x.id); } return true; }
  /** Historique REST d'une crypto : si la page est pleine (100), on ne connaît que depuis la plus ancienne ligne ; sinon tout l'historique récent est couvert. */
  addHistory(coin, rows, full = 100, now = Date.now()) { for (const r of rows) this.add(r); const oldest = rows.length ? Math.min(...rows.map((r) => r.t)) : now; this.cover.set(coin, rows.length >= full ? oldest : Math.min(this.cover.get(coin) ?? now, now - 24 * 3600e3)); }
  /** Début de couverture fiable pour une crypto (ms) : avant, le total n'est pas connu. Sans backfill : ouverture de la page. */
  coverFrom(coin) { return this.cover.get(coin) ?? this.since; }
  window(ms, { coin = null, now = Date.now(), minUsd = 0 } = {}) {
    const from = now - ms; let longUsd = 0, shortUsd = 0, n = 0, biggest = null;
    for (const l of this.list) { if (l.t < from || l.t > now || (coin && l.coin !== coin) || l.usd < minUsd) continue; if (l.side === 'long') longUsd += l.usd; else shortUsd += l.usd; n++; if (!biggest || l.usd > biggest.usd) biggest = l; }
    const cf = coin ? this.coverFrom(coin) : this.since; return { longUsd, shortUsd, total: longUsd + shortUsd, n, biggest, from, complete: cf <= from, coveredFrom: Math.max(from, cf) };
  }
  byCoin(ms, now = Date.now()) { const m = new Map(); for (const l of this.list) { if (l.t < now - ms || l.t > now) continue; const o = m.get(l.coin) || { coin: l.coin, longUsd: 0, shortUsd: 0, n: 0 }; if (l.side === 'long') o.longUsd += l.usd; else o.shortUsd += l.usd; o.n++; m.set(l.coin, o); } return [...m.values()].map((o) => ({ ...o, total: o.longUsd + o.shortUsd })).sort((a, b) => b.total - a.total); }
  recent(n = 60, coin = null) { return this.list.filter((l) => !coin || l.coin === coin).sort((a, b) => b.t - a.t).slice(0, n); }
  /** Cascade observée : somme d'un même côté ≥ seuil sur la fenêtre, pour une crypto. */
  cascades(ms, minUsd, now = Date.now()) { const out = []; for (const o of this.byCoin(ms, now)) for (const side of ['long', 'short']) { const usd = side === 'long' ? o.longUsd : o.shortUsd; if (usd >= minUsd) out.push({ coin: o.coin, side, usd, windowMs: ms }); } return out.sort((a, b) => b.usd - a.usd); }
}
/** Liquidations regroupées par bougie : Map(time de bougie en s → { longUsd, shortUsd }). */
export function liqBuckets(list, coin, barSec) { const m = new Map(); for (const l of list) { if (l.coin !== coin) continue; const k = Math.floor(l.t / 1000 / barSec) * barSec; const o = m.get(k) || { longUsd: 0, shortUsd: 0 }; if (l.side === 'long') o.longUsd += l.usd; else o.shortUsd += l.usd; m.set(k, o); } return m; }
