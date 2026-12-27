// Fonction Edge Supabase « mt5 » — relais des bougies MetaTrader 5 (PC de l'utilisateur → bot). Aucun ordre, aucun compte : prix seulement.
//
//   POST ?action=register (x-bot-key)  { hash }   → le bot enregistre l'empreinte SHA-256 de la clé MT5 (même clé de bot que bot_live « main »)
//   POST ?action=push     (x-mt5-key)  { info?, bars: [{ market, tf, rows: [[t,o,h,l,c,v], …] }] } → { ok, last: { "nas100:300": t, … } }
//                                                   t en secondes UTC ; bars vide = simple signe de vie ; 3 000 bougies au plus par envoi
//   POST ?action=read     (x-mt5-key)  { since: { "nas100:300": t, … } } → { seen_at, now, info, bars: { "nas100:300": [[t,o,h,l,c,v], …] } }
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 });
const MARKETS = new Set(['nas100', 'spx', 'dow', 'russell', 'eurusd', 'gold', 'silver']);
const KEEP: Record<number, number> = { 60: 3 * 86400, 300: 70 * 86400 }; // unités de temps acceptées → durée gardée
const MAX_ROWS = 3000, MAX_BODY = 600_000;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const KEY = /^[A-Za-z0-9_-]{32,128}$/;

Deno.serve(async (req) => {
  try {
    if (req.method !== 'POST') return reply({ error: 'POST seulement' }, 405);
    const action = new URL(req.url).searchParams.get('action') || '';
    const head = req.headers.get(action === 'register' ? 'x-bot-key' : 'x-mt5-key') || '';
    if (!KEY.test(head)) return reply({ error: 'clé absente ou invalide' }, 401);
    const hash = await sha256(head);
    if (action === 'register') {
      const [main] = await sql`select key_hash from marches.bot_live where slot = 'main'`;
      if (!main || main.key_hash !== hash) return reply({ error: 'clé refusée' }, 403);
    } else {
      const [f] = await sql`select key_hash from marches.mt5_feed where id = 1`;
      if (!f || f.key_hash !== hash) return reply({ error: 'clé refusée' }, 403);
    }
    const text = await req.text();
    if (text.length > MAX_BODY) return reply({ error: 'envoi trop gros' }, 413);
    // deno-lint-ignore no-explicit-any
    let b: any;
    try { b = JSON.parse(text || '{}'); } catch { return reply({ error: 'JSON invalide' }, 400); }

    if (action === 'register') {
      if (!/^[0-9a-f]{64}$/.test(b?.hash || '')) return reply({ error: 'empreinte invalide' }, 400);
      await sql`insert into marches.mt5_feed (id, key_hash) values (1, ${b.hash}) on conflict (id) do update set key_hash = excluded.key_hash`;
      return reply({ ok: true });
    }

    if (action === 'push') {
      const now = Math.floor(Date.now() / 1000), rows = [];
      if (b.bars != null && !Array.isArray(b.bars)) return reply({ error: 'bars doit être une liste' }, 400);
      for (const s of b.bars || []) {
        if (!MARKETS.has(s?.market) || !KEEP[s?.tf] || !Array.isArray(s.rows)) return reply({ error: 'marché ou unité de temps inconnus' }, 400);
        for (const r of s.rows) {
          const [t, o, h, l, c] = r, v = Number(r[5]) || 0;
          if (![t, o, h, l, c].every(Number.isFinite) || t % s.tf || l <= 0 || h < l || o > h || o < l || c > h || c < l) return reply({ error: `bougie invalide (${s.market} ${s.tf} ${t})` }, 400);
          if (t > now + 90) return reply({ error: `bougie dans le futur (${s.market} ${t}) : heure du serveur MT5 non convertie en UTC ?` }, 400);
          if (t >= now - KEEP[s.tf]) rows.push({ market: s.market, tf: s.tf, t, o, h, l, c, v });
        }
      }
      if (rows.length > MAX_ROWS) return reply({ error: `${MAX_ROWS} bougies au plus par envoi` }, 413);
      if (rows.length) {
        const uniq = [...new Map(rows.map((r) => [`${r.market}:${r.tf}:${r.t}`, r])).values()];
        await sql`insert into marches.mt5_bars ${sql(uniq)} on conflict (market, tf, t) do update
          set o = excluded.o, h = excluded.h, l = excluded.l, c = excluded.c, v = excluded.v`;
      }
      const info = b.info && typeof b.info === 'object' && JSON.stringify(b.info).length <= 2000 ? b.info : null;
      await sql`update marches.mt5_feed set seen_at = now(), info = coalesce(${info ? sql.json(info) : null}, info) where id = 1`;
      if (Math.random() < 0.005) for (const [tf, keep] of Object.entries(KEEP)) await sql`delete from marches.mt5_bars where tf = ${Number(tf)} and t < ${now - keep}`;
      const last = await sql`select market, tf, max(t) as t from marches.mt5_bars group by market, tf`;
      return reply({ ok: true, last: Object.fromEntries(last.map((r) => [`${r.market}:${r.tf}`, Number(r.t)])) });
    }

    if (action === 'read') {
      const [f] = await sql`select seen_at, info from marches.mt5_feed where id = 1`;
      const bars: Record<string, unknown> = {};
      for (const [k, since] of Object.entries(b.since || {}).slice(0, 14)) {
        const [m, tf] = k.split(':');
        if (!MARKETS.has(m) || !KEEP[Number(tf)]) continue;
        const l = await sql`select t, o, h, l, c, v from marches.mt5_bars where market = ${m} and tf = ${Number(tf)} and t >= ${Math.floor(Number(since) || 0)} order by t limit 25000`;
        bars[k] = l.map((r) => [Number(r.t), r.o, r.h, r.l, r.c, r.v]);
      }
      return reply({ seen_at: f?.seen_at || null, now: Date.now(), info: f?.info || null, bars });
    }
    return reply({ error: 'action inconnue' }, 400);
  } catch (err) {
    console.error(err);
    return reply({ error: 'erreur interne' }, 500);
  }
});
