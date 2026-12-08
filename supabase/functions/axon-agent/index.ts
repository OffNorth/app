// AXON / Clawd — agent papier côté serveur (argent FICTIF uniquement, aucune clé d'échange, aucun ordre réel).
import webpush from 'npm:web-push@3.6.7';
import { PaperBook, STRATS, CFG, exitCheck } from './agent.js';
import { ema } from './indicators.js';
import * as HL from './hl.js';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' };
const P4 = 4 * 3600e3, P1 = 86400e3, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function row(id: string) { const r = await fetch(`${URL_}/rest/v1/axon_paper?id=eq.${id}&select=state`, { headers: H }); const j = await r.json(); return j?.[0]?.state ?? null; }
async function put(id: string, state: any) { await fetch(`${URL_}/rest/v1/axon_paper?on_conflict=id`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id, state, updated_at: new Date().toISOString() }) }); }
const fresh = () => ({ enabled: true, books: {}, log: [], last4h: -1, last1d: -1, lastRun: 0, startedAt: Date.now(), health: { errors: [] }, alerts: {}, watch4h: [], watch1d: [] });

async function getVapid() { let v = await row('vapid'); if (!v) { const k = webpush.generateVAPIDKeys(); v = { publicKey: k.publicKey, privateKey: k.privateKey, subject: 'mailto:noreply@marches.invalid' }; await put('vapid', v); } return v; } // clés générées et gardées côté serveur uniquement
// ---- notifications push (Web Push, clés VAPID générées pour ce projet, stockées dans la ligne 'vapid' réservée au serveur)
async function pushAll(title: string, body: string) {
  const v = await getVapid(), p = (await row('push')) || { subs: [] }; if (!p.subs.length) return 0;
  webpush.setVapidDetails(v.subject, v.publicKey, v.privateKey); let ok = 0; const keep: any[] = [];
  for (const s of p.subs) { try { await webpush.sendNotification(s, JSON.stringify({ title, body, url: '/axon.html' })); keep.push(s); ok++; } catch (e) { const c = (e as any).statusCode; if (c !== 404 && c !== 410) keep.push(s); } }
  if (keep.length !== p.subs.length) await put('push', { subs: keep }); return ok;
}

// ---- proximité d'un signal : ne liste que les cryptos qui peuvent VRAIMENT déclencher (d = distance, max = seuil d'affichage)
function proximity(id: string, c: any[], px: number) {
  const cl = c.slice(0, -1); if (cl.length < 260) return null; const n = cl.length - 1, k = cl[n].close;
  if (id === 'mom30') { const r = k / cl[n - 180].close - 1, a = Math.abs(r); if (a >= 0.1) return null; return { d: 0.1 - a, max: 0.05, note: `rendement 30 j ${(r * 100).toFixed(1)} % : il manque ${((0.1 - a) * 100).toFixed(1)} point(s) pour franchir ±10 %` }; }
  if (id === 'donchian') { const w = cl.slice(n - 240, n), hi = Math.max(...w.map((x: any) => x.high)), lo = Math.min(...w.map((x: any) => x.low)), up = (hi - k) / k, dn = (k - lo) / k; if (up < 0 || dn < 0) return null; return up < dn ? { d: up, max: 0.03, note: `à ${(up * 100).toFixed(1)} % du plus haut 40 j (cassure haussière)` } : { d: dn, max: 0.03, note: `à ${(dn * 100).toFixed(1)} % du plus bas 40 j (cassure baissière)` }; }
  if (id === 'ema200') { const v = cl.map((x: any) => x.close), e50 = ema(v, 50)[n], e200 = ema(v, 200)[n]; if (!e50 || !e200) return null; const long = e50 > e200; if (long ? k > e50 : k < e50) return null; const d = Math.abs(k - e50) / k; return { d, max: 0.03, note: `${long ? 'tendance haussière' : 'tendance baissière'} : attend une ${long ? 'reprise' : 'rechute'} de l'EMA50 (à ${(d * 100).toFixed(1)} %)` }; }
  return null;
}
function proximityDaily(id: string, c: any[]) {
  const cl = c.slice(0, -1); if (cl.length < 70 || id !== 'ema2050d') return null; const v = cl.map((x: any) => x.close), n = v.length - 1, e20 = ema(v, 20)[n], e50 = ema(v, 50)[n]; if (!e20 || !e50) return null; const g = Math.abs(e20 - e50) / v[n]; return { d: g, max: 0.03, note: `EMA20/EMA50 écartées de ${(g * 100).toFixed(1)} % (croisement possible)` };
}

async function tick(st: any) {
  const now = Date.now(); if (!st.enabled) return { skipped: 'désactivé' }; if (now - st.lastRun < 120e3) return { skipped: 'trop tôt' };
  const evts: string[] = []; const log = (m: string, push = false) => { st.log.unshift({ t: now, m }); if (st.log.length > 200) st.log.length = 200; if (push) evts.push(m); };
  const err = (m: string) => { st.health.errors.unshift({ t: now, m }); if (st.health.errors.length > 10) st.health.errors.length = 10; };
  let ctxs: any[]; try { ctxs = await HL.contexts(); } catch (e) { err(`contextes Hyperliquid : ${(e as Error).message}`); st.health.lastFail = now; return { error: 'contextes indisponibles' }; }
  const marks: Record<string, number> = Object.fromEntries(ctxs.map((c: any) => [c.coin, c.mark]));
  const books: Record<string, any> = {}; for (const s of STRATS) books[s.id] = new PaperBook(CFG, st.books[s.id] || null);
  for (const s of STRATS) for (const r of books[s.id].onTick(marks, now)) log(`SORTIE [${s.name}] ${r.coin} ${r.side} @ ${r.exit.toPrecision(6)} — ${r.reason} · P&L ${r.pnl.toFixed(0)} $ (${r.r == null ? '—' : r.r.toFixed(2)}R)`, true);
  const e4 = Math.floor(now / P4) > st.last4h && now % P4 > 60e3, e1 = Math.floor(now / P1) > st.last1d && now % P1 > 60e3;
  let visited = 0; const w4: any[] = [], w1: any[] = [];
  if (e4 || e1) {
    const coins = [...new Set([...ctxs.filter((c: any) => c.volUsd >= CFG.minVolUsd).sort((a: any, b: any) => b.volUsd - a.volUsd).slice(0, 12).map((c: any) => c.coin), ...STRATS.flatMap((s: any) => books[s.id].s.pos.map((p: any) => p.coin))])];
    for (const coin of coins) {
      const px = marks[coin]; if (!(px > 0)) continue; const cs: Record<string, any> = {};
      try { if (e4) cs['4h'] = await HL.candles(coin, '4h', now - 300 * 4 * 3600e3); if (e1) cs['1d'] = await HL.candles(coin, '1d', now - 200 * 86400e3); } catch (e) { err(`${coin} : données indisponibles (${(e as Error).message})`); continue; }
      visited++;
      for (const s of STRATS) {
        const c = cs[s.tf]; if (!c) continue; const b = books[s.id];
        for (const p of [...b.s.pos]) if (p.coin === coin) { const why = exitCheck(s.id, c, p.side); if (why) { const r = b.close(p, px, `signal : ${why}`, now, marks); log(`SORTIE [${s.name}] ${coin} ${p.side} @ ${r.exit.toPrecision(6)} — ${r.reason} · P&L ${r.pnl.toFixed(0)} $`, true); } }
        const near = s.tf === '4h' ? proximity(s.id, c, px) : proximityDaily(s.id, c); if (near && near.d <= near.max && !b.s.pos.some((p: any) => p.coin === coin)) (s.tf === '4h' ? w4 : w1).push({ coin, strat: s.name, d: near.d / near.max, note: near.note });
        if (!b.canOpen(coin, now, marks).ok) continue;
        const sig = s.fn(c, { price: px }, CFG);
        if (sig.side) { const p = b.open({ coin, side: sig.side, entry: sig.entry, stop: sig.stop, target: sig.target, now, why: sig.why, strat: s.id, trail: sig.trail, maxHoldSec: sig.maxHoldSec }, marks); if (p) log(`ENTRÉE [${s.name}] ${coin} ${p.side.toUpperCase()} @ ${p.entry.toPrecision(6)} · stop ${p.stop.toPrecision(6)} · ${sig.why.join(' ; ')}`, true); }
      }
      await sleep(350);
    }
    if (e4) { st.last4h = Math.floor(now / P4); st.watch4h = w4.sort((a, b) => a.d - b.d).slice(0, 8); st.health.last4hEval = now; }
    if (e1) { st.last1d = Math.floor(now / P1); st.watch1d = w1.sort((a, b) => a.d - b.d).slice(0, 4); st.health.last1dEval = now; }
    st.health.coinsLastEval = visited; log(`évaluation ${e4 ? '4 h ' : ''}${e1 ? '1 j ' : ''}: ${visited} cryptos visitées`);
  }
  // alertes de dérive : série perdante, profit factor bas, drawdown
  for (const s of STRATS) { const b = books[s.id], cl = b.s.closed, id = s.id; const conds: Record<string, string | null> = {
    [`streak:${id}`]: cl.length >= 8 && cl.slice(-8).every((t: any) => t.pnl <= 0) ? `${s.name} : 8 trades perdants d'affilée` : null,
    [`pf:${id}`]: cl.length >= 20 && b.stats().pf != null && (() => { const l = cl.slice(-20), w = l.filter((t: any) => t.pnl > 0).reduce((a: number, t: any) => a + t.pnl, 0), ls = -l.filter((t: any) => t.pnl <= 0).reduce((a: number, t: any) => a + t.pnl, 0); return ls > 0 && w / ls < 0.7; })() ? `${s.name} : profit factor < 0,7 sur les 20 derniers trades` : null,
    [`dd:${id}`]: b.stats().maxDdPct >= 10 ? `${s.name} : drawdown ≥ 10 %` : null };
    for (const [k, msg] of Object.entries(conds)) { if (msg && !st.alerts[k]) { st.alerts[k] = { t: now, msg }; log(`ALERTE DÉRIVE — ${msg}`, true); } else if (!msg && st.alerts[k]) delete st.alerts[k]; } }
  for (const s of STRATS) st.books[s.id] = books[s.id].s;
  st.lastRun = now; st.health.lastOk = now; st.marks = Object.fromEntries(Object.values(st.books).flatMap((b: any) => b.pos.map((p: any) => [p.coin, marks[p.coin]])));
  return { ok: true, visited, e4, e1, evts };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    if (req.method === 'POST') {
      let body: any = {}; try { body = await req.json(); } catch { /* corps vide : passage planifié */ }
      if (body.action === 'subscribe' || body.action === 'unsubscribe') {
        const sub = body.sub; if (!sub?.endpoint || typeof sub.endpoint !== 'string' || !sub.keys?.p256dh || !sub.keys?.auth) return new Response(JSON.stringify({ error: 'abonnement invalide' }), { status: 400, headers: CORS });
        const p = (await row('push')) || { subs: [] }; p.subs = p.subs.filter((s: any) => s.endpoint !== sub.endpoint); if (body.action === 'subscribe') { p.subs.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }); if (p.subs.length > 25) p.subs.shift(); }
        await put('push', p); return new Response(JSON.stringify({ ok: true, n: p.subs.length }), { headers: CORS });
      }
      if (body.action === 'test') { const n = await pushAll('Clawd — test', 'Les notifications fonctionnent.'); return new Response(JSON.stringify({ sent: n }), { headers: CORS }); }
      const st = (await row('main')) || fresh(); st.health ||= { errors: [] }; st.alerts ||= {};
      const r: any = await tick(st); await put('main', st);
      if (r.evts?.length) await pushAll('Clawd serveur (papier)', r.evts.slice(0, 3).map((m: string) => m.slice(0, 110)).join('\n'));
      delete r.evts; return new Response(JSON.stringify(r), { headers: CORS });
    }
    const st = (await row('main')) || fresh(); const v = await getVapid();
    return new Response(JSON.stringify({ ...st, names: Object.fromEntries(STRATS.map((s: any) => [s.id, s.name])), equity0: CFG.equity0, vapidPublic: v?.publicKey || null }), { headers: CORS });
  } catch (e) { return new Response(JSON.stringify({ error: String((e as Error).message || e) }), { status: 500, headers: CORS }); }
});
