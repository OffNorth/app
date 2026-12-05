// AXON — scanner déterministe : observations tirées des contextes réels d'Hyperliquid (aucun modèle, aucune donnée inventée).
// Chaque signal dit ce qui est observé, avec la valeur, le seuil et la source ; une interprétation n'est jamais présentée comme un fait.
export const BASE_FUNDING_ANN = 10.95; // taux de référence d'Hyperliquid (0,00125 % par heure) : une valeur proche n'est pas un signal

export function scan(ctxs, { minVolUsd = 20e6, now = Date.now() } = {}) {
  const out = [], liquid = ctxs.filter((c) => c.volUsd >= minVolUsd);
  const mk = (c, kind, severity, text, evidence) => out.push({ id: `${c.coin}:${kind}`, t: now, coin: c.coin, kind, severity, text, evidence, observed: true, source: 'Hyperliquid metaAndAssetCtxs' });
  for (const c of liquid) {
    if (Math.abs(c.change24hPct) >= 12) mk(c, 'move', Math.abs(c.change24hPct) >= 20 ? 3 : 2, `${c.coin} ${c.change24hPct >= 0 ? '+' : ''}${c.change24hPct.toFixed(1)}% sur 24 h`, { change24hPct: c.change24hPct, volUsd: c.volUsd });
    if (c.fundingAnnPct >= 40 || c.fundingAnnPct <= -15) mk(c, 'funding', Math.abs(c.fundingAnnPct) >= 80 ? 3 : 2, `Financement ${c.fundingAnnPct >= 0 ? '+' : ''}${c.fundingAnnPct.toFixed(0)} %/an (référence ${BASE_FUNDING_ANN} %)`, { fundingAnnPct: c.fundingAnnPct, baseline: BASE_FUNDING_ANN });
    if (Math.abs(c.premium) >= 0.003) mk(c, 'premium', 2, `Prime perp/oracle ${(c.premium * 100).toFixed(2)} %`, { premiumPct: c.premium * 100 });
    if (c.oiUsd > 0 && c.volUsd / c.oiUsd >= 4) mk(c, 'turnover', 1, `Rotation élevée : volume 24 h = ${(c.volUsd / c.oiUsd).toFixed(1)}× l'intérêt ouvert`, { volOverOi: c.volUsd / c.oiUsd, oiUsd: c.oiUsd });
  }
  return out.sort((a, b) => b.severity - a.severity || Math.abs(b.evidence.change24hPct || 0) - Math.abs(a.evidence.change24hPct || 0));
}

/** Financement agrégé pondéré par l'intérêt ouvert (annualisé, %), sur les contrats liquides. null sans données. */
export function aggregateFunding(ctxs) {
  const w = ctxs.filter((c) => c.oiUsd > 0 && Number.isFinite(c.fundingAnnPct)); const tot = w.reduce((s, c) => s + c.oiUsd, 0);
  return tot > 0 ? w.reduce((s, c) => s + c.fundingAnnPct * c.oiUsd, 0) / tot : null;
}
