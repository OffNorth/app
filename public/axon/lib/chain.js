// AXON — données on-chain publiques (sans clé) : offre de stablecoins (DefiLlama), réseau Bitcoin (mempool.space), Ethereum (RPC public).
// Rien n'est attribué à des « baleines » ou à des bourses : aucune source gratuite fiable d'adresses étiquetées n'est disponible.
const j = async (url, init, { fetcher = fetch, timeoutMs = 12000 } = {}) => { const r = await fetcher(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); if (!r.ok) throw new Error(`HTTP ${r.status} (${new URL(url).host})`); return r.json(); };

/** Stablecoins adossés au dollar : total, variations 1 j / 7 j / 30 j, principaux émetteurs. null si aucune donnée exploitable. */
export function parseStables(d) {
  const rows = (d?.peggedAssets || []).filter((a) => a.pegType === 'peggedUSD').map((a) => ({ symbol: a.symbol, name: a.name, now: +a.circulating?.peggedUSD, d1: +a.circulatingPrevDay?.peggedUSD, d7: +a.circulatingPrevWeek?.peggedUSD, d30: +a.circulatingPrevMonth?.peggedUSD })).filter((a) => a.now > 0);
  if (!rows.length) return null; const total = rows.reduce((t, a) => t + a.now, 0);
  // variation à périmètre identique : seules les lignes connues aux deux dates comptent ; si elles couvrent < 90 % de l'offre, la variation est inconnue (null), jamais estimée
  const chg = (k) => { const r = rows.filter((a) => a[k] > 0), now = r.reduce((t, a) => t + a.now, 0); return now / total >= 0.9 ? (now / r.reduce((t, a) => t + a[k], 0) - 1) * 100 : null; };
  return { total, chg1d: chg('d1'), chg7d: chg('d7'), chg30d: chg('d30'), top: rows.sort((a, b) => b.now - a.now).slice(0, 6).map((a) => ({ ...a, c1d: a.d1 > 0 ? (a.now / a.d1 - 1) * 100 : null, c7d: a.d7 > 0 ? (a.now / a.d7 - 1) * 100 : null })) };
}
export const stables = (deps) => j('https://stablecoins.llama.fi/stablecoins?includePrices=false', undefined, deps).then(parseStables);

/** Réseau Bitcoin : frais recommandés (sat/vB), mempool, dernier bloc, ajustement de difficulté, puissance de calcul. */
export function parseBtc({ fees, mempool, blocks, diff, hash }) {
  if (!fees || !(fees.fastestFee > 0) || !Array.isArray(blocks) || !blocks.length) return null; const b = blocks[0];
  return { fees: { fast: fees.fastestFee, hour: fees.hourFee, eco: fees.economyFee }, mempoolTx: mempool?.count ?? null, mempoolMB: mempool?.vsize != null ? mempool.vsize / 1e6 : null, height: b.height, blockTime: b.timestamp * 1000, blockTx: b.tx_count, diffProgress: diff?.progressPercent ?? null, diffChange: diff?.difficultyChange ?? null, diffEta: diff?.estimatedRetargetDate ?? null, hashEh: hash?.currentHashrate > 0 ? hash.currentHashrate / 1e18 : null };
}
export async function btc(deps) { const B = 'https://mempool.space/api'; const [fees, mempool, blocks, diff, hash] = await Promise.all([j(`${B}/v1/fees/recommended`, undefined, deps), j(`${B}/mempool`, undefined, deps), j(`${B}/v1/blocks`, undefined, deps), j(`${B}/v1/difficulty-adjustment`, undefined, deps).catch(() => null), j(`${B}/v1/mining/hashrate/3d`, undefined, deps).catch(() => null)]); return parseBtc({ fees, mempool, blocks, diff, hash }); }

/** Ethereum : dernier bloc, frais de base (gwei), nombre de transactions. */
export function parseEth(block) {
  if (!block?.number) return null; const base = parseInt(block.baseFeePerGas, 16) / 1e9, n = parseInt(block.number, 16), t = parseInt(block.timestamp, 16) * 1000;
  return Number.isFinite(base) && Number.isFinite(n) && Number.isFinite(t) ? { height: n, blockTime: t, baseGwei: base, tx: Array.isArray(block.transactions) ? block.transactions.length : null, gasUsedPct: block.gasLimit ? (parseInt(block.gasUsed, 16) / parseInt(block.gasLimit, 16)) * 100 : null } : null;
}
export async function eth(deps) { const r = await j('https://ethereum-rpc.publicnode.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['latest', false] }) }, deps); return parseEth(r.result); }

/** Observations (jamais des prévisions) : retrait de stablecoins, frais Bitcoin élevés. */
export function chainSignals({ stables, btc }, now = Date.now()) {
  const out = []; if (stables?.chg1d != null && stables.chg1d <= -0.5) out.push({ id: 'stable-out', t: now, text: `Offre de stablecoins USD ${stables.chg1d.toFixed(2)} % en 24 h`, src: 'DefiLlama stablecoins · observé' });
  if (stables?.chg7d != null && stables.chg7d >= 1) out.push({ id: 'stable-in', t: now, text: `Offre de stablecoins USD +${stables.chg7d.toFixed(2)} % sur 7 j`, src: 'DefiLlama stablecoins · observé' });
  if (btc?.fees?.fast >= 50) out.push({ id: 'btc-fee', t: now, text: `Frais Bitcoin élevés : ${btc.fees.fast} sat/vB (priorité haute)`, src: 'mempool.space · observé' });
  return out;
}
