// GET /api/bot — état en direct du bot de paper trading (comptes FTMO / Lucid simulés, positions avec entrée / SL / TP,
// derniers trades). Relais en lecture seule de l'action « get » de la fonction Supabase « bot » (aucun secret).
// Développement local : BOT_SAMPLE=<fichier JSON> sert un état d'exemple au lieu de la fonction.
import { cached, fetchWithTimeout, json } from './_lib.js';

const FUNCTION_URL = process.env.BOT_FUNCTION_URL || 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1/bot';

export async function GET(request) {
  try {
    if (process.env.BOT_SAMPLE && !process.env.VERCEL) {
      const { readFile } = await import('node:fs/promises');
      const data = JSON.parse(await readFile(process.env.BOT_SAMPLE, 'utf8'));
      return json({ data: { ...data, at: Date.now() - 20_000 }, updated_at: new Date(Date.now() - 20_000).toISOString() }, 200, 0);
    }
    // ?slot=trades&acct=<id>[&before=<exitT>] : historique complet d'un compte (table Supabase), 1 000 trades par page
    const q = new URL(request?.url || 'http://x/').searchParams;
    if (q.get('slot') === 'trades') {
      const acct = q.get('acct') || '';
      if (!/^[a-z0-9_-]{1,32}$/.test(acct)) return json({ error: 'compte invalide' }, 400, 0);
      const before = /^\d{1,16}$/.test(q.get('before') || '') ? q.get('before') : '';
      const d = await cached(`bot:trades:${acct}:${before}`, 60_000, () => fetchWithTimeout(`${FUNCTION_URL}?action=trades&acct=${acct}&limit=1000${before ? `&before=${before}` : ''}`, { timeout: 15000 }));
      if (!d || !Array.isArray(d.trades)) return json({ error: 'Historique indisponible' }, 502, 0);
      return json(d, 200, 60);
    }
    // ?slot=archive : anciens trades des comptes (chargés par le site seulement pour l'historique), mis à jour toutes les 10 min
    const slot = new URL(request?.url || 'http://x/').searchParams.get('slot') === 'archive' ? 'archive' : 'main';
    const d = await cached(`bot:${slot}`, slot === 'archive' ? 120_000 : 10_000, () => fetchWithTimeout(`${FUNCTION_URL}?action=get&slot=${slot}`, { timeout: 10000 }));
    if (!d || !('data' in d)) return json({ error: 'Bot indisponible' }, 502, 0);
    return json(d, 200, slot === 'archive' ? 120 : 10);
  } catch (err) {
    return json({ error: 'Bot indisponible', detail: String(err.message || err) }, 502, 0);
  }
}
