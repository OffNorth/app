// MEME — agent papier memecoins Solana (argent FICTIF uniquement : aucune clé de portefeuille, aucun ordre réel).
// Données publiques GeckoTerminal. Chaque stratégie part de 100 € ; si elle tombe à 0, on rajoute 100 € (affiché « X € sur Y € »).
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' };
const GT = 'https://api.geckoterminal.com/api/v2/networks/solana';
const STAKE = 10, REFILL = 100, COST = 0.0225; // mise par trade (€), recharge, coût par côté (frais pump.fun ≈ 1,25 % + glissement ≈ 1 %)
const TP = 2, SL = 0.65, MAX_HOLD = 120 * 60e3, MAX_OPEN = 10, MAX_AGE = 180 * 60e3;
const STRATS = [
  { id: 'all10', name: 'Tous à 10 k$', desc: 'achète chaque token pump.fun vu entre 10 et 20 k$ de market cap (référence « au hasard »)' },
  { id: 'all15', name: 'Tous à 15 k$', desc: 'achète chaque token vu entre 15 et 25 k$' },
  { id: 'filt10', name: '10 k$ + filtres', desc: 'comme « 10 k$ » mais seulement si : dev < 5 %, ≥ 25 acheteurs en 5 min, plus d\'achats que de ventes, moins d\'1 h' },
  { id: 'ai', name: 'IA (score v0)', desc: 'note de 0 à 100 (acheteurs, pression acheteuse, vitesse du volume, part du dev, réseaux sociaux, score GeckoTerminal) ; achète si ≥ 60. Remplacée par un modèle entraîné sur les données collectées' },
];
async function row(id: string) { const r = await fetch(`${URL_}/rest/v1/meme_paper?id=eq.${id}&select=state`, { headers: H }); const j = await r.json(); return j?.[0]?.state ?? null; }
async function put(id: string, state: any) { await fetch(`${URL_}/rest/v1/meme_paper?on_conflict=id`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id, state, updated_at: new Date().toISOString() }) }); }
let calls = 0;
let lastCall = 0;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
// appels espacés (≥ 2,5 s) et une seconde tentative après un refus 429 : l'API gratuite limite le débit
async function gt(path: string, retry = true): Promise<any> {
  const gap = Date.now() - lastCall; if (gap < 2500) await wait(2500 - gap); lastCall = Date.now(); calls++;
  const r = await fetch(`${GT}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (r.status === 429) { if (retry) { await wait(8000); return gt(path, false); } throw new Error('limite GeckoTerminal (429)'); }
  if (!r.ok) throw new Error(`GeckoTerminal HTTP ${r.status}`); return r.json();
}
const fresh = () => ({ startedAt: Date.now(), lastRun: 0, books: Object.fromEntries(STRATS.map((s) => [s.id, { cash: REFILL, deposited: REFILL, pos: [], closed: [], refills: 0 }])), seen: {}, log: [], health: { errors: [] }, stats: { detected: 0 } });

function feats(p: any) {
  const a = p.attributes, tx = a.transactions || {}, m5 = tx.m5 || {}, h1 = tx.h1 || {};
  return { fdv: +a.fdv_usd || 0, reserve: +a.reserve_in_usd || 0, ageMin: (Date.now() - Date.parse(a.pool_created_at)) / 60e3, buys5: m5.buys || 0, sells5: m5.sells || 0,
    buyers5: m5.buyers || 0, sellers5: m5.sellers || 0, buyers1h: h1.buyers || 0, vol5: +(a.volume_usd?.m5 || 0), vol1h: +(a.volume_usd?.h1 || 0), ch5: +(a.price_change_percentage?.m5 || 0) };
}
function aiScore(f: any, info: any) {
  let s = 0; const ratio = f.buys5 / Math.max(1, f.sells5);
  s += Math.min(25, f.buyers5 * 0.5);                              // nombre d'acheteurs récents
  s += ratio >= 2 ? 15 : ratio >= 1.3 ? 10 : ratio >= 1 ? 4 : 0;   // pression acheteuse
  s += Math.min(15, (f.vol5 / Math.max(1, f.fdv)) * 30);           // vitesse du volume par rapport à la taille
  const dev = +(info?.developer_holding_percentage ?? 50);
  s += dev < 1 ? 15 : dev < 3 ? 10 : dev < 6 ? 4 : -10;              // le dev a peu de tokens
  const soc = [info?.twitter_handle, info?.telegram_handle, (info?.websites || []).length ? 1 : null].filter(Boolean).length;
  s += soc * 5;                                                       // réseaux sociaux renseignés
  s += Math.min(15, (+(info?.gt_score ?? 0)) / 4);                    // score GeckoTerminal (pool, transactions, détenteurs)
  if (info?.is_honeypot === 'yes' || info?.mint_authority === 'yes' || info?.freeze_authority === 'yes') s -= 100;
  if (f.ageMin > 60) s -= 10;
  return Math.round(Math.max(0, Math.min(100, s)));
}
const equity = (b: any, px: Record<string, number>) => b.cash + b.pos.reduce((t: number, p: any) => t + p.stake * ((px[p.token] ?? p.lastFdv) / p.fdv0) * (1 - COST), 0);

async function tick(st: any) {
  const now = Date.now(); if (now - st.lastRun < 45e3) return { skipped: 'trop tôt' };
  calls = 0; const log = (m: string) => { st.log.unshift({ t: now, m }); if (st.log.length > 300) st.log.length = 300; };
  const err = (m: string) => { st.health.errors.unshift({ t: now, m }); if (st.health.errors.length > 10) st.health.errors.length = 10; };
  // 1) prix des positions ouvertes (par token : suit aussi les tokens « diplômés » qui quittent pump.fun)
  const open = [...new Set(Object.values(st.books).flatMap((b: any) => b.pos.map((p: any) => p.token)))];
  const px: Record<string, number> = {};
  for (let i = 0; i < open.length; i += 30) {
    try { const j = await gt(`/tokens/multi/${open.slice(i, i + 30).join(',')}`); for (const t of j.data || []) { const f = +t.attributes.fdv_usd; if (f > 0) px[t.attributes.address] = f; } } catch (e) { err(`prix : ${(e as Error).message}`); }
  }
  // 2) sorties : objectif ×2, stop −35 %, 2 h maximum
  for (const s of STRATS) { const b = st.books[s.id];
    for (const p of [...b.pos]) {
      const f = px[p.token]; if (f > 0) { p.lastFdv = f; p.maxFdv = Math.max(p.maxFdv || 0, f); }
      const m = (p.lastFdv || p.fdv0) / p.fdv0; let why = null, mult = m;
      if (m >= TP) { why = 'objectif ×2'; mult = TP; } else if (m <= SL) { why = `stop −${Math.round((1 - SL) * 100)} %`; } else if (now - p.t >= MAX_HOLD) why = '2 h écoulées';
      if (!why) continue;
      const back = p.stake * mult * (1 - COST); b.cash += back; b.pos = b.pos.filter((x: any) => x !== p);
      const rec = { ...p, exitT: now, mult, pnl: back - p.stake, why }; b.closed.unshift(rec); if (b.closed.length > 200) b.closed.length = 200;
      log(`SORTIE [${s.name}] ${p.sym} ×${mult.toFixed(2)} — ${why} · ${(back - p.stake).toFixed(2)} €`);
    } }
  // 3) détection : nouveaux pools pump.fun + pools pump.fun les plus actifs
  const pools = new Map<string, any>();
  for (const path of ['/new_pools?page=1', '/dexes/pump-fun/pools?page=1&sort=h24_tx_count_desc', '/dexes/pump-fun/pools?page=2&sort=h24_tx_count_desc']) {
    try { const j = await gt(path); for (const p of j.data || []) if (p.relationships?.dex?.data?.id === 'pump-fun') pools.set(p.attributes.address, p); } catch (e) { err(`détection : ${(e as Error).message}`); }
  }
  let infoCalls = 0;
  for (const p of pools.values()) {
    const f = feats(p), token = p.relationships.base_token.data.id.replace(/^solana_/, ''), sym = (p.attributes.name || '').split(' / ')[0].slice(0, 24);
    if (!(f.reserve > 0) || f.ageMin * 60e3 > MAX_AGE || f.fdv < 10e3) continue;
    const seen = st.seen[token] || (st.seen[token] = { t: now }); const hits: string[] = [];
    if (!seen.s10 && f.fdv < 20e3) { seen.s10 = now; hits.push('10'); }
    if (!seen.s15 && f.fdv >= 15e3 && f.fdv < 25e3) { seen.s15 = now; hits.push('15'); }
    if (f.fdv >= 20e3) seen.s10 ||= -1; if (f.fdv >= 25e3) seen.s15 ||= -1;
    if (!hits.length) continue; st.stats.detected++;
    let info: any = null;
    if (hits.includes('10') && infoCalls < 5) { try { infoCalls++; info = (await gt(`/tokens/${token}/info`)).data?.attributes; } catch (e) { err(`infos ${sym} : ${(e as Error).message}`); } }
    const score = info ? aiScore(f, info) : null, dev = info ? +(info.developer_holding_percentage ?? 99) : null;
    const want: Record<string, boolean> = {
      all10: hits.includes('10'), all15: hits.includes('15'),
      filt10: hits.includes('10') && info != null && dev! < 5 && f.buyers5 >= 25 && f.buys5 > f.sells5 && f.ageMin <= 60 && info.is_honeypot !== 'yes',
      ai: hits.includes('10') && score != null && score >= 60,
    };
    for (const s of STRATS) { if (!want[s.id]) continue; const b = st.books[s.id];
      if (b.pos.length >= MAX_OPEN || b.pos.some((x: any) => x.token === token)) continue;
      if (b.cash < STAKE) { if (b.pos.length) continue; b.cash += REFILL; b.deposited += REFILL; b.refills++; log(`RECHARGE [${s.name}] +${REFILL} € (total déposé ${b.deposited} €)`); }
      const stake = STAKE; b.cash -= stake;
      b.pos.push({ token, pool: p.attributes.address, sym, t: now, stake, fdv0: f.fdv / (1 - COST), lastFdv: f.fdv, maxFdv: f.fdv, score, feats: { ...f, dev, soc: info ? [info.twitter_handle, info.telegram_handle, (info.websites || []).length || null].filter(Boolean).length : null, gt: info?.gt_score ?? null } });
      log(`ACHAT [${s.name}] ${sym} à ${(f.fdv / 1e3).toFixed(1)} k$${score != null ? ` · score ${score}` : ''}`);
    }
  }
  // nettoyage de la mémoire des tokens vus (> 6 h)
  for (const [k, v] of Object.entries(st.seen)) if (now - (v as any).t > 6 * 3600e3) delete st.seen[k];
  st.lastRun = now; st.health.lastOk = now; st.health.calls = calls; st.px = px;
  return { ok: true, calls, pools: pools.size };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    if (req.method === 'POST') { const st = (await row('main')) || fresh(); st.health ||= { errors: [] }; const r = await tick(st); await put('main', st); return new Response(JSON.stringify(r), { headers: CORS }); }
    const st = (await row('main')) || fresh(); const px = st.px || {};
    const books = Object.fromEntries(STRATS.map((s) => { const b = st.books[s.id], c = b.closed, w = c.filter((x: any) => x.pnl > 0).length;
      return [s.id, { ...s, cash: b.cash, deposited: b.deposited, refills: b.refills, equity: equity(b, px), pos: b.pos.map((p: any) => ({ sym: p.sym, token: p.token, t: p.t, stake: p.stake, fdv0: p.fdv0, now: p.lastFdv, score: p.score })),
        closed: c.slice(0, 40).map((x: any) => ({ sym: x.sym, token: x.token, t: x.t, exitT: x.exitT, mult: x.mult, pnl: x.pnl, why: x.why, fdv0: x.fdv0, maxFdv: x.maxFdv, score: x.score })),
        n: c.length, wins: w, pnl: c.reduce((t: number, x: any) => t + x.pnl, 0) }]; }));
    return new Response(JSON.stringify({ startedAt: st.startedAt, lastRun: st.lastRun, books, log: st.log.slice(0, 60), health: st.health, detected: st.stats?.detected || 0, rules: { stake: STAKE, refill: REFILL, costPct: COST * 100, tp: TP, sl: Math.round((1 - SL) * 100), maxHoldMin: MAX_HOLD / 60e3 } }), { headers: CORS });
  } catch (e) { return new Response(JSON.stringify({ error: String((e as Error).message || e) }), { status: 500, headers: CORS }); }
});
