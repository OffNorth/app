// Interface de l'agent papier memecoins (lecture seule de la fonction serveur meme-agent)
const API = 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1/meme-agent';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (v) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const sgn = (v) => (v > 0 ? '+' : '') + eur(v);
const k = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)} M$` : `${(v / 1e3).toFixed(1)} k$`);
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'dn' : '');
const hm = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const ago = (t) => { const m = Math.round((Date.now() - t) / 60e3); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60}`; };
const link = (x) => `<a href="https://dexscreener.com/solana/${esc(x.token)}" target="_blank" rel="noopener noreferrer">${esc(x.sym || x.token.slice(0, 6))}</a>`;
try { if (matchMedia('(prefers-color-scheme: light)').matches) document.documentElement.dataset.theme = 'light'; } catch { /* rien */ }

function card(b) {
  const gain = b.equity - b.deposited, wr = b.n ? Math.round((100 * b.wins) / b.n) : null;
  const pos = b.pos.length ? `<table><tr><th>Token</th><th class="r">Entrée</th><th class="r">Maint.</th><th class="r">%</th><th class="r">Depuis</th></tr>${b.pos.map((p) => { const r = ((p.now / p.fdv0) - 1) * 100; return `<tr><td>${link(p)}${p.score != null ? ` <small title="${esc(p.reason || 'score IA')}">${p.score}</small>` : ''}${p.reason ? `<div class="why">${esc(p.reason)}</div>` : ''}</td><td class="r">${k(p.fdv0)}</td><td class="r">${k(p.now)}</td><td class="r ${cls(r)}">${r.toFixed(0)} %</td><td class="r">${ago(p.t)}</td></tr>`; }).join('')}</table>` : '<div class="empty">Aucune position ouverte</div>';
  const cl = b.closed.length ? `<table><tr><th>Token</th><th class="r">×</th><th class="r">Gain</th><th>Sortie</th></tr>${b.closed.slice(0, 8).map((x) => `<tr><td>${link(x)}</td><td class="r">${x.mult.toFixed(2)}</td><td class="r ${cls(x.pnl)}">${sgn(x.pnl)}</td><td>${esc(x.why)}</td></tr>`).join('')}</table>` : '<div class="empty">Pas encore de trade clôturé</div>';
  return `<article class="card"><h3>${esc(b.name)}</h3><p class="d">${esc(b.desc)}</p>
    <div class="bal">${eur(b.equity)} <small>sur ${eur(b.deposited)} déposés</small></div>
    <div class="kpis"><div>Résultat<b class="${cls(gain)}">${sgn(gain)}</b></div><div>Trades<b>${b.n}</b></div><div>Gagnants<b>${wr == null ? '—' : wr + ' %'}</b></div></div>
    <div class="sec">Positions (${b.pos.length})</div>${pos}<div class="sec">Derniers trades</div>${cl}</article>`;
}

function brain(L, tp = 1.5) {
  const tpx = String(tp).replace('.', ',');
  if (!L) return '';
  const st = !L.enabled ? '⏸️ en attente de la clé API (secret NVIDIA_API_KEY de la fonction, gratuite sur build.nvidia.com) : rien n\'est décidé tant qu\'elle manque'
    : L.provider === 'nvidia' ? `🟢 actif · NVIDIA (gratuit) · modèle ${esc(L.model)} · ${L.callsToday} appels aujourd'hui sur ${L.dailyCalls} max`
    : `🟢 actif · modèle ${esc(L.model)} · ${L.callsToday} appels aujourd'hui · ${L.spentToday.toFixed(2).replace('.', ',')} $ sur ${L.dailyUsd} $ de budget/jour`;
  const les = L.lessons.length ? `<ol>${L.lessons.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : `<div class="empty">Pas encore de leçons : il en écrit après ${L.every} décisions dont on connaît la suite (${L.sinceLesson}/${L.every}).</div>`;
  const res = (m) => m == null ? '<span class="muted">en cours</span>' : m >= tp ? `<b class="up">×${tpx}</b>` : m <= 0.65 ? '<b class="dn">stop</b>' : `×${m.toFixed(2)}`;
  const dec = L.decisions.length ? `<table><tr><th>Token</th><th>Décision</th><th class="r">Note</th><th>Suite</th></tr>${L.decisions.map((d) => `<tr><td>${link(d)}<div class="why">${esc(d.narrative)} — ${esc(d.reasons)}</div></td><td>${d.buy ? '✅ achat' : '✋ refus'}</td><td class="r">${d.score}</td><td>${res(d.mult)}</td></tr>`).join('')}</table>` : '<div class="empty">Aucune décision pour l\'instant</div>';
  return `<h2>🧠 IA narrative — ce qu'elle a appris</h2><p class="d">${st}</p>
    <p class="d">Chaque token jugé (acheté ou refusé) est suivi avec les mêmes règles de sortie : un refus qui fait ×${tpx} = occasion manquée, un achat au stop = erreur. ${L.known} décisions connues, ${L.pending} en cours.</p>
    <div class="sec">Leçons v${L.version}${L.lessonAt ? ` · ${hm(L.lessonAt)}` : ''}</div>${les}<div class="sec">Dernières décisions</div>${dec}`;
}

async function load() {
  try {
    const r = await fetch(API, { cache: 'no-store' }); const d = await r.json(); if (d.error) throw new Error(d.error);
    $('cards').innerHTML = Object.values(d.books).map(card).join('');
    $('brain').innerHTML = brain(d.llm, d.rules?.tp);
    $('log').innerHTML = d.log.length ? d.log.map((l) => `<li><time>${hm(l.t)}</time>${esc(l.m)}</li>`).join('') : '<li class="empty">Rien pour l\'instant : en attente d\'un token qui passe 10 k$.</li>';
    const R = d.rules;
    $('rules').innerHTML = `<h2>Règles</h2><p>Chaque stratégie démarre avec ${R.refill} € fictifs et mise ${R.stake} € par token. Si elle n'a plus de quoi miser, on lui rajoute ${R.refill} € : « X € sur Y € » = ce qu'elle vaut sur ce qu'on lui a donné au total.</p>
      <p>Sortie : objectif ×${String(R.tp).replace('.', ',')}, stop −${R.sl} %, ou au bout de ${R.maxHoldMin} min. Coût compté : ${R.costPct.toFixed(2).replace('.', ',')} % à l'achat et à la vente (frais pump.fun + glissement). Les snipers et les bots MEV peuvent faire pire en vrai.</p>
      <p>Démarré le ${new Date(d.startedAt).toLocaleString('fr-FR')} · ${d.detected} tokens détectés à 10–25 k$.</p>`;
    const late = Date.now() - d.lastRun > 5 * 60e3;
    $('status').innerHTML = `${late ? '⚠️ ' : '🟢 '}dernier passage ${d.lastRun ? hm(d.lastRun) : '—'}${d.health?.errors?.[0] && Date.now() - d.health.errors[0].t < 10 * 60e3 ? ` · ${esc(d.health.errors[0].m)}` : ''}`;
  } catch (e) { $('status').textContent = `⚠️ ${e.message}`; }
}
load(); setInterval(load, 30e3);
