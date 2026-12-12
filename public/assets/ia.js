// Interface de l'IA « règle + ajustement » (dépôt OffNorth/neuronal) : lit le carnet paper que le moteur Rust publie chaque
// jour sur la branche paper-state (GitHub Actions). Lecture seule, aucune clé : fichiers publics, CORS ouvert.
// ?src=<url de base> pour tester avec d'autres fichiers (même format : swing.json, tom.json, news.jsonl).
import { mountNet } from './ia-net.js';
const BASE = new URLSearchParams(location.search).get('src') || 'https://raw.githubusercontent.com/OffNorth/neuronal/paper-state/state/';
const NAMES = { btc: 'Bitcoin', eth: 'Ethereum', sol: 'Solana', bnb: 'BNB', xrp: 'XRP', nas100: 'Nasdaq 100', spx: 'S&P 500', dow: 'Dow Jones',
  gold: 'Or', silver: 'Argent', oil: 'Pétrole', eurusd: 'Euro / dollar' };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (x) => `${x < 0 ? '−' : ''}${Math.round(Math.abs(x)).toLocaleString('fr-FR')} $`;
const pct = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2).replace('.', ',')} %`;
const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'dn' : 'mut');
const day = (sec) => new Date(sec * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const num = (x, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d).replace('.', ',');

async function get(name, text = false) {
  const r = await fetch(`${BASE}${name}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${name} : ${r.status}`);
  return text ? r.text() : r.json();
}

function curveSVG(curve, start) {
  const pts = (curve || []).filter((p) => Number.isFinite(p[1]));
  if (pts.length < 2) return `<p class="note">La courbe apparaît après 2 jours de décisions.</p>`;
  const W = 600, H = 180, P = 6;
  const xs = pts.map((p) => p[0]), ys = [...pts.map((p) => p[1]), start];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys) || 1;
  const X = (x) => P + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * P), Y = (y) => H - P - ((y - y0) / (y1 - y0 || 1)) * (H - 2 * P);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const last = pts[pts.length - 1][1], col = last >= start ? 'var(--up)' : 'var(--dn)';
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Courbe du capital">
    <line x1="${P}" x2="${W - P}" y1="${Y(start)}" y2="${Y(start)}" stroke="var(--mut)" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <path d="${d}" pathLength="1" style="--len:1" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/>
    <path class="comet" d="${d}" pathLength="1" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>
    <div class="note">${day(x0)} → ${day(x1)} · pointillés : capital de départ</div>`;
}

function kpis(st) {
  const c = st.curve || [];
  const prev = c.length > 1 ? c[c.length - 2][1] : st.start;
  const gross = Object.values(st.holds || {}).reduce((s, h) => s + Math.abs(h.notional), 0);
  return `<div class="kpis">
    <div class="kpi"><b data-c="${st.equity}" data-f="m">${money(st.equity)}</b><span>capital (départ ${money(st.start)})</span></div>
    <div class="kpi"><b class="${cls(st.equity - st.start)}" data-c="${(st.equity / st.start - 1) * 100}" data-f="p">${pct((st.equity / st.start - 1) * 100)}</b><span>depuis le ${day(st.since)}</span></div>
    <div class="kpi"><b class="${cls(st.equity - prev)}" data-c="${(st.equity / prev - 1) * 100}" data-f="p">${pct((st.equity / prev - 1) * 100)}</b><span>dernière journée</span></div>
    <div class="kpi"><b data-c="${gross / st.equity}" data-f="x">${(gross / st.equity).toFixed(2).replace('.', ',')}×</b><span>exposition totale</span></div>
    <div class="kpi"><b data-c="${st.fees || 0}" data-f="m">${money(st.fees || 0)}</b><span>frais payés</span></div>
  </div>`;
}

function posBar(w) { // échelle −1 … 1,5, zéro à 40 %
  const z = 40, x = z + (w / 2.5) * 100, l = Math.min(z, x), r = Math.max(z, x);
  return `<span class="pbar" title="${num(w)}"><i style="--o:${w < 0 ? 'right' : 'left'};left:${l}%;width:${r - l}%;background:${w > 0 ? 'var(--up)' : w < 0 ? 'var(--dn)' : 'var(--mut)'}"></i></span>`;
}

function positions(st) {
  const rows = Object.entries(st.holds || {}).sort((a, b) => Math.abs(b[1].notional) - Math.abs(a[1].notional));
  if (!rows.length) return `<p class="empty">Aucune position pour l'instant.</p>`;
  return `<div class="scroll"><table><thead><tr><th>Marché</th><th>Position</th><th class="r">Unités</th><th class="hide-s">Règle</th><th class="hide-s r">Ajust. IA</th><th class="r">Montant</th><th class="hide-s r">Prix</th></tr></thead><tbody>
    ${rows.map(([id, h], k) => `<tr style="--r:${k}"><td><b>${esc(NAMES[id] || id)}</b></td><td style="--r:${k}">${posBar(h.w)}</td><td class="r ${cls(h.w)}">${num(h.w)}</td>
      <td class="hide-s"><span class="tag">${h.base >= 1 ? 'tendance ↑' : h.base > 0 ? 'neutre' : 'tendance ↓'}</span></td>
      <td class="hide-s r ${cls(h.adj)}">${Number.isFinite(h.adj) ? num(h.adj) : '—'}</td><td class="r">${money(h.notional)}</td>
      <td class="hide-s r mut">${Number(h.price).toLocaleString('fr-FR', { maximumSignificantDigits: 6 })}</td></tr>`).join('')}
  </tbody></table></div>
  <p class="note">Position en unités de risque (−1 vendeur … 1,5 acheteur renforcé). Règle : acheteur si le marché a monté sur 1 mois (1), sinon neutre (0) ;
  l'IA ajoute ou retire jusqu'à ±0,5. Décidé une fois par jour après la clôture de 00 h UTC.</p>`;
}

function tom(ts) {
  if (!ts) return `<p class="empty">Démarre au premier passage du moteur.</p>`;
  const on = Object.values(ts.holds || {}).some((h) => h.w > 0);
  return `${kpis(ts)}<p style="margin:12px 0 6px"><span class="tag wrap" style="color:${on ? 'var(--up)' : 'var(--mut)'}">${on ? '🟢 acheteur S&P 500 + Nasdaq (fenêtre en cours)' : '⚪ liquide — prochaine fenêtre : dernier jour de bourse du mois'}</span></p>
    ${curveSVG(ts.curve, ts.start)}
    <p class="note">Acheteur du dernier jour de bourse du mois au 3e du mois suivant (≈ 4 séances par mois). Test : Sharpe ≈ +0,4 depuis 1993, stable mais faible ; compte séparé pour le juger seul.</p>`;
}

function news(lines) {
  const all = (lines || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  if (!all.length) return `<p class="empty">Pas encore de notes. Le module s'active quand la clé <code>ANTHROPIC_API_KEY</code> est ajoutée dans les secrets GitHub du dépôt neuronal.</p>`;
  const last = Math.max(...all.map((x) => x.day));
  const today = all.filter((x) => x.day === last).sort((a, b) => Math.abs(b.score * b.confidence) - Math.abs(a.score * a.confidence));
  const days = new Set(all.map((x) => x.day)).size;
  return `<p class="note" style="margin-top:0">Notes de Claude sur les titres du jour (−1 très négatif … +1 très positif). <b>Observation seulement : n'agit pas sur les positions.</b>
    ${all.length} notes sur ${days} jour(s) ; évaluation (est-ce que ça prédit les prix ?) possible après ~3 mois.</p>
    <div class="news">${today.map((x) => `<div class="nrow"><b>${esc(NAMES[x.market] || x.market)}</b><span class="${cls(x.score)}">${num(x.score, 1)} <span class="mut">· ${Math.round(x.confidence * 100)}&nbsp;%</span></span><span>${esc(x.reason)}</span></div>`).join('')}</div>
    <p class="note">Titres du ${day(last)}</p>`;
}

const HOW = `<div class="how">
  <p><b>Comment elle décide.</b> Chaque jour, pour 11 marchés (5 crypto, 3 indices US, or, argent, euro), elle lit les rendements sur 1 jour à 1 an, la volatilité,
  la baisse depuis le plus haut et la tendance moyenne de tous les marchés. 15 réseaux de neurones + des arbres de décision prédisent le mouvement des 5 jours suivants.
  Cette prévision ajuste une règle simple (acheteur quand le marché monte sur 1 mois) ; seule, l'IA fait moins bien que la règle.</p>
  <div class="scroll"><table><thead><tr><th>Test honnête 2016–2026 (frais compris)</th><th class="r">Sharpe</th><th class="r">Années +</th></tr></thead><tbody>
    <tr><td><b>Règle + ajustement IA</b> (en paper ici)</td><td class="r up">+1,12 à +1,23</td><td class="r">9–10/11</td></tr>
    <tr><td>Règle seule</td><td class="r">+0,97</td><td class="r">9/11</td></tr>
    <tr><td>IA seule</td><td class="r">+0,71 à +0,77</td><td class="r">8/11</td></tr>
    <tr><td>Toujours acheteur</td><td class="r">+0,64</td><td class="r">8/11</td></tr>
  </tbody></table></div>
  <p class="note">Essayés sans gain : plus de données (macro, 100 marchés), réseaux 10× plus grands, intraday, scalp, carry devises, saisonnalités (sauf le tournant du mois).
  Argent fictif ; le passé ne garantit rien. Code : <a href="https://github.com/OffNorth/neuronal" target="_blank" rel="noopener">OffNorth/neuronal</a>.</p></div>`;

function setup() {
  return `<section class="card c12"><div class="empty"><b>Le paper trading de l'IA n'a pas encore commencé.</b>
    <ol class="steps"><li>Fusionner la PR #1 du dépôt <a href="https://github.com/OffNorth/neuronal/pull/1" target="_blank" rel="noopener">OffNorth/neuronal</a>.</li>
    <li>Dans Settings → Secrets and variables → Actions : <code>TELEGRAM_TOKEN</code>, <code>TELEGRAM_CHAT_ID</code> (et <code>ANTHROPIC_API_KEY</code> pour les news).</li>
    <li>Onglet Actions → « Paper trading IA » → Run workflow. Cette page se remplit au premier passage.</li></ol></div></section>
    <section class="card c12"><h2>L'IA</h2>${HOW}</section>`;
}

let unmount = () => {}, animNext = true, prevVals = {};
const REDUCE = false; // animations toujours actives
const FMT = { m: money, p: pct, x: (v) => `${v.toFixed(2).replace('.', ',')}×` };
// chiffres qui défilent de 0 à leur valeur (première ouverture) ; flash vert quand une valeur change à l'actualisation
function countUp(root, play) {
  root.querySelectorAll('[data-c]').forEach((el, k) => {
    const v = Number(el.dataset.c), f = FMT[el.dataset.f], key = `${k}`;
    if (prevVals[key] !== undefined && Math.abs(prevVals[key] - v) > 1e-9) { el.classList.remove('changed'); void el.offsetWidth; el.classList.add('changed'); }
    prevVals[key] = v;
    if (!play || REDUCE) return;
    const t0 = performance.now() + 250, dur = 1100;
    const step = (now) => {
      const t = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - (1 - t) ** 3;
      el.textContent = f(v * e);
      if (t < 1) requestAnimationFrame(step);
    };
    el.textContent = f(0); requestAnimationFrame(step);
  });
}
async function load() {
  $('#status').textContent = 'Chargement…';
  try {
    const [st, ts, nl, net] = await Promise.all([get('swing.json'), get('tom.json').catch(() => null), get('news.jsonl', true).catch(() => null), get('net.json').catch(() => null)]);
    if (!st) { $('#main').innerHTML = setup(); $('#status').textContent = 'En attente du premier passage'; return; }
    const age = (Date.now() / 1000 - st.last_day) / 86400;
    $('#status').innerHTML = `Dernière décision : <b>${day(st.last_day)}</b> (clôture) ${age > 2.5 ? '<span class="dn">· en retard</span>' : '<span class="up"><i class="live"></i>à jour</span>'}`;
    unmount();
    $('#main').innerHTML = `
      <section class="card c12 nn-card"><h2>Le réseau en direct</h2><div id="nn"></div></section>
      <section class="card c12"><h2>Compte principal — règle + ajustement IA</h2>${kpis(st)}</section>
      <section class="card c8"><h2>Positions du jour</h2>${positions(st)}</section>
      <section class="card c4"><h2>Capital</h2>${curveSVG(st.curve, st.start)}</section>
      <section class="card c6"><h2>News (observation)</h2>${news(nl)}</section>
      <section class="card c6"><h2>Tournant du mois — compte à part</h2>${tom(ts)}</section>
      <section class="card c12"><h2>L'IA</h2>${HOW}</section>`;
    const main = $('#main');
    main.querySelectorAll(':scope > .card').forEach((c, i) => c.style.setProperty('--i', i));
    main.classList.toggle('anim', animNext && !REDUCE);
    countUp(main, animNext);
    animNext = false;
    if (net) unmount = mountNet($('#nn'), net);
    else $('#nn').innerHTML = '<p class="empty">Le réseau s\'affiche après le prochain passage du moteur (fichier net.json).</p>';
  } catch (e) {
    $('#status').innerHTML = `<span class="dn">Données indisponibles (${esc(e.message)})</span>`;
    if (!$('#main').innerHTML) $('#main').innerHTML = setup();
  }
}
$('#reload').addEventListener('click', () => { animNext = true; load(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
