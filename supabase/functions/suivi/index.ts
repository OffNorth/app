// Fonction Edge Supabase « suivi » — positions ouvertes d'UN compte simulé du bot, pour le programme MT5 démo (dépôt idk, dossier mt5-demo).
// Lecture seule et publique : les mêmes données que « bot?action=get » (déjà publiques), sans les 270 Ko des autres comptes.
//
//   GET ?acct=blitz → { now, at, version, acct: { id, phase, attempt, capital, balance, open: [...] } | null, markets: { nas100: { price, feed }, … } }
//     now : heure du serveur (ms), pour corriger l'horloge du PC ; at : heure à laquelle le bot a publié cet état (ms)
import postgres from 'npm:postgres@3.4.5';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 });

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

Deno.serve(async (req) => {
  try {
    if (req.method !== 'GET') return reply({ error: 'GET seulement' }, 405);
    const acct = new URL(req.url).searchParams.get('acct') || '';
    if (!/^[a-z0-9_-]{1,32}$/.test(acct)) return reply({ error: 'compte invalide' }, 400);
    const [r] = await sql`
      select data->'version' as version, data->'at' as at,
        (select jsonb_build_object('id', a->'id', 'phase', a->'phase', 'attempt', a->'attempt', 'capital', a->'capital', 'balance', a->'balance', 'open', a->'open')
           from jsonb_array_elements(data->'accounts') a where a->>'id' = ${acct} limit 1) as acct,
        (select jsonb_object_agg(m->>'id', jsonb_build_object('price', m->'price', 'feed', m->'feed'))
           from jsonb_array_elements(data->'markets') m where m->>'id' is not null) as markets
      from marches.bot_live where slot = 'main'`;
    return reply({ now: Date.now(), at: r?.at ?? null, version: r?.version ?? null, acct: r?.acct ?? null, markets: r?.markets ?? {} });
  } catch (err) {
    console.error(err);
    return reply({ error: 'erreur interne' }, 500);
  }
});
