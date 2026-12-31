// Onglet Bot, extensions (v103) : risque en cours, comptes financés, analyse de la journée, courbes comparées,
// comparateur de prop firms, alertes par compte. Tout est calculé côté navigateur à partir de l'état publié par le bot.
// (simulation, argent fictif)

const GROUP = { gold: 'gold', silver: 'silver', eurusd: 'fx', tlt: 'bond', btc: 'crypto', eth: 'crypto', ung: 'energy', sol: 'crypto' };
const grp = (m) => GROUP[m] || 'idx'; // indices et actions américaines : un seul risque corrélé

// Comparateur de prop firms (v160, 15/12/2026, réglages du bot v6.79 ; h2 / p10h2 = 2e moitié des données seule : gain médian et 10 % pires années ; pp / pd = part des comptes financés qui font au moins 1 retrait et jours médians avant le 1er, 2e moitié)
// Ancienne version : v144, 12/12/2026 : Monte Carlo du bot sur 1 an (1000 chemins, feu vert, règles officielles
// vérifiées le 12/12/2026, retraits compris : docs/firm-rules-2026-12-12.txt). ok30 = 1re évaluation réussie (%), med = jours
// médians pour la réussir, bought = évaluations achetées / an, cost = prix d'une évaluation, lost = comptes financés perdus / an,
// pay = retraits / an, net = gain net médian. warn : prix ou plafond de retrait non confirmés (probablement optimiste).
export const FIRMS = [
  { id: 'topstepu', name: 'Topstep 100K Ultra Prime', ok30: 27, med: 10, bought: 42.1, cost: 99, lost: 10.7, pay: 40375, net: 36352, h2: 21539, p10h2: 2169, pp: 18, pd: 11 },
  { id: 'luciddailyu1', name: 'LucidDaily 100K 1 trade/day', ok30: 29, med: 10, bought: 58.1, cost: 200, lost: 16.3, pay: 39989, net: 27721, h2: 18571, p10h2: 1849, pp: 36, pd: 3, warn: true },
  { id: 'luciddailyu', name: 'LucidDaily 100K Ultra Prime', ok30: 29, med: 10, bought: 48.5, cost: 200, lost: 13.4, pay: 34767, net: 24358, h2: 18512, p10h2: 3999, pp: 37, pd: 4, warn: true },
  { id: 'luciddaily1', name: 'LucidDaily 50K 1 trade/day', ok30: 31, med: 10, bought: 58.0, cost: 108, lost: 16.9, pay: 27646, net: 20376, h2: 14403, p10h2: 3993, pp: 34, pd: 3, warn: true },
  { id: 'alphas', name: 'Alpha Standard 50K', ok30: 29, med: 10, bought: 18.2, cost: 129, lost: 4.5, pay: 16255, net: 14067, h2: 11884, p10h2: 2245, pp: 24, pd: 13 },
  { id: 'apexu1', name: 'Apex 50K 1 trade/day', ok30: 36, med: 3, bought: 16.2, cost: 60, lost: 4.9, pay: 14347, net: 11820, h2: 11700, p10h2: 6560, pp: 22, pd: 10 },
  { id: 'apexu', name: 'Apex 50K Ultra Prime', ok30: 34, med: 8, bought: 15.0, cost: 60, lost: 4.0, pay: 13231, net: 11700, h2: 11400, p10h2: 7406, pp: 30, pd: 13 },
  { id: 'bulenox1', name: 'Bulenox 50K 1 trade/day', ok30: 43, med: 4, bought: 9.9, cost: 19, lost: 3.3, pay: 10998, net: 10661, h2: 10458, p10h2: 5210, pp: 31, pd: 23 },
  { id: 'topstep1', name: 'Topstep 50K 1 trade/day', ok30: 34, med: 16, bought: 17.6, cost: 49, lost: 5.5, pay: 9968, net: 9049, h2: 9330, p10h2: 4139, pp: 45, pd: 12 },
  { id: 'mffuu1', name: 'MFFU Builder 50K 1 trade/day', ok30: 35, med: 3, bought: 19.4, cost: 92, lost: 6.0, pay: 9970, net: 7632, h2: 7632, p10h2: 3988, pp: 21, pd: 6, warn: true },
  { id: 'bulenoxu', name: 'Bulenox 50K Ultra Prime', ok30: 37, med: 5, bought: 10.3, cost: 19, lost: 2.9, pay: 10346, net: 10572, h2: 7124, p10h2: 3258, pp: 23, pd: 22 },
  { id: 'mffuu', name: 'MFFU Builder 50K Ultra Prime', ok30: 34, med: 8, bought: 16.5, cost: 92, lost: 4.5, pay: 8921, net: 7356, h2: 6969, p10h2: 1949, pp: 24, pd: 8, warn: true },
  { id: 'lucidprou1', name: 'LucidPro 50K 1 trade/day', ok30: 39, med: 3, bought: 16.5, cost: 172, lost: 5.6, pay: 10514, net: 6577, h2: 6797, p10h2: 3161, pp: 30, pd: 7 },
  { id: 'lucidprou', name: 'LucidPro 50K Ultra Prime', ok30: 35, med: 5, bought: 13.1, cost: 172, lost: 3.7, pay: 9053, net: 6955, h2: 6306, p10h2: 1391, pp: 29, pd: 12 },
  { id: 'topstep', name: 'Topstep 50K', ok30: 44, med: 29, bought: 10.4, cost: 49, lost: 4.1, pay: 7457, net: 6723, h2: 4841, p10h2: 1142, pp: 56, pd: 13 },
  { id: 'lucid5', name: 'LucidFlex 50K intraday safe', ok30: 59, med: 127, bought: 1.7, cost: 136, lost: 0.6, pay: 934, net: -136, h2: -136, p10h2: -272, pp: 61, pd: 15 },
];
const PALETTE = ['#b197fc', '#2ebd85', '#f6a609', '#4aa3ff', '#f6465d', '#e879f9', '#14b8a6', '#a3a3a3', '#f97316', '#84cc16', '#38bdf8', '#fb7185'];

export function createBotX(h) {
  const { st, t, esc, cls, money, signed, firm, tagOf, acctName, code, ctx, archOf, dayKey, dayStart, lsGet, lsSet, needBacktest } = h;
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const accts = () => st.d?.accounts || [];
  const pct = (v, d = 0) => `${(v * 100).toFixed(d)} %`;
  const usd0 = (v) => `${Math.round(v).toLocaleString(ctx.locale())} $`;

  /* ---------- 1. Risque en cours ---------- */
  function riskOf(a) {
    const open = a.open || [];
    const openRisk = open.reduce((s, p) => s + (p.risk || 0), 0);
    const margin = Math.max(1, (a.balance ?? a.equity ?? 0) - (a.maxFloor ?? 0)); // jusqu'à la perte max
    const dayMargin = isNum(a.dailyFloor) ? Math.max(1, (a.balance ?? 0) - a.dailyFloor) : null;
    const by = new Map();
    for (const p of open) { const k = `${grp(p.market)}|${p.side}`; const v = by.get(k) || { g: grp(p.market), side: p.side, n: 0, risk: 0, markets: new Set(), sids: new Set() }; v.n++; v.risk += p.risk || 0; v.markets.add(p.market); v.sids.add(p.sid); by.set(k, v); }
    const stacks = [...by.values()].filter((v) => v.n >= 2).sort((x, y) => y.risk - x.risk);
    const frac = openRisk / margin;
    // compte « vote » (a.plan) : pas de stop fixe, donc au plus ce qu'il reste avant la limite de perte du jour ou la perte max
    const most = a.plan && open.length ? Math.max(0, Math.min(margin, (a.balance ?? 0) - (a.dayStopFloor ?? 0))) : null;
    const level = frac >= 0.5 || stacks.some((v) => v.n >= 3) ? 'hi' : frac >= 0.3 || stacks.length ? 'mid' : 'ok';
    return { a, open, openRisk, margin, dayMargin, frac, stacks, level, most };
  }
  function riskBanner() {
    const rows = accts().map(riskOf).filter((r) => r.open.length);
    if (!rows.length) return '';
    const bad = rows.filter((r) => r.level !== 'ok').sort((p, q) => q.frac - p.frac);
    const tot = rows.reduce((s, r) => s + r.openRisk, 0);
    const txt = bad.length ? t('bx.riskWarn', { n: bad.length, a: acctName(bad[0].a), v: usd0(bad[0].openRisk), p: pct(bad[0].frac) }) : t('bx.riskOk', { n: rows.length, v: usd0(tot) });
    return `<button type="button" class="bx-banner bx-${bad.some((r) => r.level === 'hi') ? 'hi' : bad.length ? 'mid' : 'ok'}" data-tab2="risk">${bad.length ? '⚠️' : '🛡️'} ${esc(txt)}<span>${esc(t('bx.seeRisk'))} ›</span></button>`;
  }
  const side = (s) => esc(t(s === 'long' ? 'bot.buy' : 'bot.sell'));
  function riskTab() {
    const all = accts().map(riskOf);
    const rows = all.filter((r) => r.open.length);
    if (!rows.length) return `<p class="tm-empty">${esc(t('bx.riskNone'))}</p>`;
    const lv = { ok: t('bx.lvOk'), mid: t('bx.lvMid'), hi: t('bx.lvHi') };
    return `<div class="tm-sum">${t('bx.riskNote')}</div><table class="tm-t"><thead><tr><th>${t('bot.acct')}</th><th class="r">${t('bx.pos')}</th><th class="r">${t('bx.openRisk')}</th><th class="r">${t('bx.ofMargin')}</th><th class="r">${t('bx.ofDay')}</th><th>${t('bx.stack')}</th><th></th></tr></thead><tbody>
      ${rows.sort((p, q) => q.frac - p.frac).map((r) => `<tr><td>${firm(r.a)}${tagOf(r.a) ? ` <em>${esc(tagOf(r.a))}</em>` : ''}</td><td class="r">${r.open.length}</td><td class="r"${r.most !== null ? ` title="${esc(t('bx.riskMax'))}"` : ''}><b>${r.most !== null ? `≤ ${usd0(r.most)}` : usd0(r.openRisk)}</b></td>
        <td class="r">${r.most !== null ? '—' : `<span class="bx-bar"><i class="bx-${r.level}" style="width:${Math.min(100, r.frac * 100).toFixed(0)}%"></i></span> ${pct(r.frac)}`}</td>
        <td class="r">${r.dayMargin ? pct(r.openRisk / r.dayMargin) : '—'}</td>
        <td>${r.stacks.length ? r.stacks.map((v) => `${esc([...v.markets].map(code).join('/'))} ${side(v.side)} ×${v.n} (${usd0(v.risk)})`).join(' · ') : '—'}</td>
        <td><span class="bx-pill bx-${r.level}">${esc(lv[r.level])}</span></td></tr>`).join('')}</tbody></table>`;
  }

  /* ---------- 2. Comptes financés ---------- */
  function fundedTab() {
    const list = accts();
    if (!list.length) return `<p class="tm-empty">${esc(t('bot.noAcct'))}</p>`;
    const card = (a) => {
      const funded = a.phase === 'funded';
      const bal = a.balance ?? a.equity ?? 0;
      const toFloor = bal - (a.maxFloor ?? 0);
      const margin = a.maxLoss ? toFloor / a.maxLoss : null;
      const pay = a.payouts || {};
      const prog = !funded && isNum(a.progress) ? Math.max(0, Math.min(1, a.progress)) : null;
      return `<div class="bx-card${funded ? ' bx-funded' : ''}" data-acct="${esc(a.id)}"><div class="bx-card-h">${firm(a)}<span>${esc(tagOf(a) || a.label)}</span><em>${funded ? esc(t('bx.fundedNow')) : esc(t('bx.evalNow', { n: a.attempt ?? 1 }))}</em></div>
        <div class="bx-kv"><span>${esc(t('bx.balance'))}</span><b>${money(bal)}</b></div>
        <div class="bx-kv"><span>${esc(t('bx.toFloor'))}</span><b class="${margin !== null && margin < 0.35 ? 'dn' : ''}">${money(toFloor)}${margin !== null ? ` <small>(${pct(Math.max(0, margin))})</small>` : ''}</b></div>
        ${margin !== null ? `<span class="bx-bar"><i class="bx-${margin < 0.35 ? 'hi' : margin < 0.6 ? 'mid' : 'ok'}" style="width:${Math.max(2, Math.min(100, margin * 100)).toFixed(0)}%"></i></span>` : ''}
        ${funded ? `<div class="bx-kv"><span>${esc(t('bx.payouts'))}</span><b>${pay.n ?? 0}${a.payoutsMax ? ` / ${a.payoutsMax}` : ''}</b></div>
        <div class="bx-kv"><span>${esc(t('bx.paid'))}</span><b class="up">${money(pay.paid ?? 0)}</b></div>
        <div class="bx-kv"><span>${esc(t('bx.trader', { p: a.split ?? 90 }))}</span><b class="up">${money(pay.trader ?? 0)}</b></div>
        <div class="bx-kv"><span>${esc(t('bx.gainSince'))}</span><b class="${cls(bal - (a.capital ?? 0))}">${signed(bal - (a.capital ?? 0))}</b></div>
        <p class="bx-note">${esc(t('bx.fundedNote'))}</p>`
        : `<div class="bx-kv"><span>${esc(t('bx.target'))}</span><b>${prog === null ? '—' : pct(prog)}</b></div>${prog !== null ? `<span class="bx-bar"><i class="bx-ok" style="width:${Math.max(2, prog * 100).toFixed(0)}%"></i></span>` : ''}
        <div class="bx-kv"><span>${esc(t('bx.attempts'))}</span><b>${a.attempt ?? 1}</b></div>`}</div>`;
    };
    const fnd = list.filter((a) => a.phase === 'funded'), ev = list.filter((a) => a.phase !== 'funded');
    return `<div class="tm-sum">${t('bx.fundedIntro')}</div>${fnd.length ? `<h4 class="bx-h">${esc(t('bx.fundedH'))}</h4><div class="bx-cards">${fnd.map(card).join('')}</div>` : `<p class="tm-empty">${esc(t('bx.noFunded'))}</p>`}
      <h4 class="bx-h">${esc(t('bx.evalH'))}</h4><div class="bx-cards">${ev.map(card).join('')}</div>`;
  }

  /* ---------- 3. Analyse de la journée ---------- */
  function dayAnalysis() {
    const t0 = dayStart();
    const distinct = new Map();
    for (const a of accts()) for (const x of [...a.closed, ...archOf(a)]) {
      if (x.exitT < t0) continue;
      const k = `${x.sid}|${x.market}|${Math.round(x.entryT / 60)}`;
      const v = distinct.get(k) || { x, accts: new Set(), pnl: 0 }; v.accts.add(a.id); v.pnl += x.pnl || 0; distinct.set(k, v);
    }
    const trades = [...distinct.values()];
    const open = riskTotals();
    if (!trades.length) return open ? `<div class="bx-an"><b>${esc(t('bx.anTitle'))}</b><p>${esc(t('bx.anNone', { n: open.n, v: usd0(open.risk) }))}</p></div>` : '';
    const tot = trades.reduce((s, v) => s + v.pnl, 0);
    const losers = trades.filter((v) => v.x.pnl < 0);
    const lines = [t('bx.anHead', { v: signed(tot), n: trades.length, l: losers.length, a: new Set(trades.flatMap((v) => [...v.accts])).size })];
    // pari le plus coûteux : même marché et même sens
    const by = new Map();
    for (const v of trades) { const k = `${v.x.market}|${v.x.side}`; const g = by.get(k) || { market: v.x.market, side: v.x.side, pnl: 0, n: 0, lost: 0, sids: new Set(), t1: Infinity, t2: 0 }; g.pnl += v.pnl / v.accts.size; g.n++; if (v.x.pnl < 0) g.lost++; g.sids.add(v.x.sid); g.t1 = Math.min(g.t1, v.x.entryT); g.t2 = Math.max(g.t2, v.x.entryT); by.set(k, g); }
    const worst = [...by.values()].sort((p, q) => p.pnl - q.pnl)[0];
    if (worst && worst.pnl < 0) {
      lines.push(t('bx.anWorst', { m: code(worst.market), s: t(worst.side === 'long' ? 'bot.buy' : 'bot.sell'), n: worst.lost, v: signed(worst.pnl) }));
      if (worst.sids.size >= 2 && worst.lost === worst.n) lines.push(t('bx.anCorr', { n: worst.sids.size, l: [...worst.sids].join(', '), m: code(worst.market) }));
      else if (worst.n >= 2 && worst.t2 - worst.t1 < 3 * 3600 && worst.lost === worst.n) lines.push(t('bx.anRep', { n: worst.n }));
    }
    // stops / objectifs
    const stops = trades.filter((v) => /stop/i.test(v.x.reason || '')).length, tps = trades.filter((v) => /take|objectif|target/i.test(v.x.reason || '')).length;
    if (stops || tps) lines.push(t('bx.anExits', { s: stops, p: tps }));
    // compte qui porte la perte
    const per = accts().map((a) => ({ a, v: [...a.closed, ...archOf(a)].filter((x) => x.exitT >= t0).reduce((s, x) => s + (x.pnl || 0), 0) })).filter((r) => r.v < 0).sort((p, q) => p.v - q.v);
    const lossTot = per.reduce((s, r) => s + r.v, 0);
    if (per[0] && lossTot < 0 && per.length > 1) lines.push(t('bx.anAcct', { a: acctName(per[0].a), p: Math.round((per[0].v / lossTot) * 100) }));
    // meilleur trade
    const best = [...trades].sort((p, q) => q.x.pnl - p.x.pnl)[0];
    if (best && best.x.pnl > 0) lines.push(t('bx.anBest', { s: best.x.sid, m: code(best.x.market), v: signed(best.x.pnl) }));
    if (open) lines.push(t('bx.anOpen', { n: open.n, v: usd0(open.risk) }));
    return `<div class="bx-an"><b>${esc(t('bx.anTitle'))}</b><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><small>${esc(t('bx.anNote'))}</small></div>`;
  }
  function riskTotals() {
    const rows = accts().filter((a) => (a.open || []).length);
    if (!rows.length) return null;
    // positions distinctes (les comptes prop firm ouvrent les mêmes) : risque du compte le plus exposé
    const per = rows.map((a) => a.open.reduce((s, p) => s + (p.risk || 0), 0));
    return { n: new Set(rows.flatMap((a) => a.open.map((p) => `${p.sid}|${p.market}|${Math.round((p.entryT || 0) / 60)}`))).size, risk: Math.max(...per) };
  }

  /* ---------- 6. Courbes de capital comparées + 5. comparateur ---------- */
  function curveOf(a) {
    const tr = [...a.closed, ...archOf(a)].filter((x) => isNum(x.exitT)).sort((p, q) => p.exitT - q.exitT);
    let c = 0; const cap = a.capital || 50000;
    return tr.map((x) => ({ t: x.exitT, v: ((c += x.pnl || 0) / cap) * 100 }));
  }
  // Écart live − backtest en dollars par compte (30 derniers jours) : pour chaque trade fermé, gain attendu = risque pris × R moyen du backtest de la stratégie
  function gapTable() {
    needBacktest?.();
    const bt = st.bt; if (!bt) return '';
    const since = Date.now() / 1000 - 30 * 86400;
    const rows = accts().map((a) => {
      let live = 0, exp = 0, n = 0;
      for (const x of [...a.closed, ...archOf(a)]) {
        if (!isNum(x.exitT) || x.exitT < since || !(x.risk > 0) || !bt[x.sid]) continue;
        live += x.pnl || 0; exp += x.risk * bt[x.sid].r; n++;
      }
      return { a, live, exp, n, gap: live - exp };
    }).filter((r) => r.n).sort((p, q) => p.gap - q.gap);
    if (!rows.length) return '';
    const tot = rows.reduce((o, r) => ({ live: o.live + r.live, exp: o.exp + r.exp }), { live: 0, exp: 0 });
    return `<h4 class="bx-h">${esc(t('bx.gapH'))}</h4><div class="tm-sum">${t('bx.gapNote')}</div>
      <table class="tm-t"><thead><tr><th>${t('bx.gapAcct')}</th><th class="r">${t('bx.gapN')}</th><th class="r">${t('bx.gapExp')}</th><th class="r">${t('bx.gapLive')}</th><th class="r">${t('bx.gapGap')}</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(acctName(r.a))}</td><td class="r">${r.n}</td><td class="r">${signed(Math.round(r.exp))}</td><td class="r ${cls(r.live)}">${signed(r.live)}</td><td class="r ${cls(r.gap)}"><b>${signed(Math.round(r.gap))}</b></td></tr>`).join('')}
      <tr><td><b>${esc(t('bx.gapTot'))}</b></td><td class="r"></td><td class="r">${signed(Math.round(tot.exp))}</td><td class="r ${cls(tot.live)}">${signed(tot.live)}</td><td class="r ${cls(tot.live - tot.exp)}"><b>${signed(Math.round(tot.live - tot.exp))}</b></td></tr></tbody></table>`;
  }
  // Quel compte acheter maintenant : classement par gain net attendu (simulation historique), en ecartant une prop firm dont le compte simule perd plus de 3 % sur 30 jours
  function buyNext() {
    const since = Date.now() / 1000 - 30 * 86400;
    const rows = FIRMS.map((f) => {
      const a = accts().find((x) => x.id === f.id);
      let ret30 = null;
      if (a && a.capital) { ret30 = ([...a.closed, ...archOf(a)].filter((x) => isNum(x.exitT) && x.exitT >= since).reduce((s, x) => s + (x.pnl || 0), 0) / a.capital) * 100; }
      return { f, a, ret30, ok: ret30 === null || ret30 > -3 };
    }).sort((p, q) => q.f.h2 - p.f.h2);
    const best = rows.find((r) => r.ok);
    const fmt = (v) => (v === null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} %`);
    return `<h4 class="bx-h">${esc(t('bx.buyH'))}</h4>
      <div class="bx-banner ${best ? 'ok' : 'mid'}">${best ? t('bx.buyBest', { f: esc(best.f.name), net: usd0(best.f.h2), cost: usd0(best.f.cost), r: fmt(best.ret30) }) : esc(t('bx.buyWait'))}</div>
      <table class="tm-t"><thead><tr><th>${t('bx.firm')}</th><th class="r">${t('bx.h2')}</th><th class="r">${t('bx.buy30')}</th><th class="r"></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.f.name)}</b>${r.f.warn ? ' *' : ''}</td><td class="r ${r.f.h2 >= 0 ? 'up' : 'dn'}">${r.f.h2 >= 0 ? '+' : '−'}${usd0(Math.abs(r.f.h2))}</td><td class="r ${r.ret30 === null ? '' : cls(r.ret30)}">${fmt(r.ret30)}</td><td class="r">${r.ok ? '✓' : esc(t('bx.buyBad'))}</td></tr>`).join('')}</tbody></table>
      <div class="tm-sum">${t('bx.buyNote')}</div>`;
  }
  function compareTab() {
    const list = accts();
    if (!list.length) return `<p class="tm-empty">${esc(t('bot.noAcct'))}</p>`;
    st.cmp ??= new Set(list.map((a) => a.id));
    const days = st.cmpDays ?? 30;
    const since = days ? Date.now() / 1000 - days * 86400 : 0;
    const sel = list.filter((a) => st.cmp.has(a.id));
    const curves = sel.map((a, i) => ({ a, col: PALETTE[list.indexOf(a) % PALETTE.length], pts: curveOf(a).filter((p) => p.t >= since) }));
    // origine commune : chaque courbe démarre à 0 au début de la période
    for (const c of curves) { const base = c.pts.length ? 0 : 0; c.pts = [{ t: since || (c.pts[0]?.t ?? 0), v: base }, ...c.pts]; if (c.pts.length > 1) { const first = curveOf(c.a).filter((p) => p.t < since).pop()?.v ?? 0; c.pts = c.pts.map((p, i) => (i ? { ...p, v: p.v - first } : p)); } }
    const allp = curves.flatMap((c) => c.pts);
    const W = 760, H = 260, L = 44, R = 14, T = 12, B = 22;
    const x0 = Math.min(...allp.map((p) => p.t), Date.now() / 1000), x1 = Date.now() / 1000;
    const floors = curves.map((c) => (c.a.maxLoss && c.a.capital ? -(c.a.maxLoss / c.a.capital) * 100 : null));
    const yv = [...allp.map((p) => p.v), 0];
    const lo = Math.min(...yv, ...floors.filter(isNum)) - 0.2, hi = Math.max(...yv) + 0.2;
    const X = (tt) => L + ((tt - x0) / Math.max(1, x1 - x0)) * (W - L - R), Y = (v) => T + (1 - (v - lo) / Math.max(0.01, hi - lo)) * (H - T - B);
    const ticks = [lo, (lo + hi) / 2, hi, 0].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="bx-grid${v === 0 ? ' bx-zero' : ''}"/><text x="${L - 6}" y="${(Y(v) + 4).toFixed(1)}" class="bx-ax" text-anchor="end">${v.toFixed(1)} %</text>`).join('');
    const lines = curves.map((c, i) => `${isNum(floors[i]) ? `<line x1="${L}" x2="${W - R}" y1="${Y(floors[i]).toFixed(1)}" y2="${Y(floors[i]).toFixed(1)}" stroke="${c.col}" stroke-dasharray="3 5" opacity=".45"/>` : ''}<polyline fill="none" stroke="${c.col}" stroke-width="2" stroke-linejoin="round" points="${[...c.pts, { t: x1, v: c.pts[c.pts.length - 1].v }].map((p) => `${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ')}"/>`).join('');
    const chips = list.map((a, i) => `<button type="button" class="bx-chip" data-cmp="${esc(a.id)}" aria-pressed="${st.cmp.has(a.id)}"><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(acctName(a))}</button>`).join('');
    const per = [[7, '7 j'], [30, '30 j'], [90, '90 j'], [0, t('bx.cmpAll')]].map(([d, l]) => `<button type="button" class="tm-grp" data-cmpd="${d}" aria-pressed="${days === d}">${esc(l)}</button>`).join('');
    return `<div class="tm-sum">${t('bx.cmpNote')}</div><div class="bx-chips">${chips}</div><div class="bx-per">${per}</div>
      ${curves.length ? `<svg class="bx-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('bx.cmpTitle'))}">${ticks}${lines}</svg>
      <div class="bx-leg">${curves.map((c) => `<span><i style="background:${c.col}"></i>${esc(acctName(c.a))} <b class="${cls(c.pts[c.pts.length - 1].v * 100)}">${c.pts[c.pts.length - 1].v >= 0 ? '+' : '−'}${Math.abs(c.pts[c.pts.length - 1].v).toFixed(2)} %</b></span>`).join('')}</div>` : `<p class="tm-empty">${esc(t('bx.cmpNone'))}</p>`}
      ${buyNext()}${gapTable()}<h4 class="bx-h">${esc(t('bx.firmsH'))}</h4><div class="tm-sum">${t('bx.firmsNote')}</div>
      <table class="tm-t"><thead><tr><th>${t('bx.firm')}</th><th class="r">${t('bx.ok30')}</th><th class="r">${t('bx.med')}</th><th class="r">${t('bx.bought')}</th><th class="r">${t('bx.cost')}</th><th class="r">${t('bx.lost')}</th><th class="r">${t('bx.pay')}</th><th class="r">${t('bx.net')}</th><th class="r">${t('bx.h2')}</th><th class="r">${t('bx.p10h2')}</th><th class="r">${t('bx.pp')}</th><th class="r">${t('bx.pd')}</th></tr></thead><tbody>
      ${FIRMS.map((f) => `<tr><td><b>${esc(f.name)}</b>${f.warn ? ' *' : ''}</td><td class="r">${f.ok30} %</td><td class="r">${f.med} ${esc(t('bx.days'))}</td><td class="r">${f.bought.toFixed(1)}</td><td class="r">${usd0(f.cost)}</td><td class="r ${f.lost >= 2 ? 'dn' : ''}">${f.lost.toFixed(1)}</td><td class="r">${usd0(f.pay)}</td><td class="r ${f.net >= 0 ? 'up' : 'dn'}">${f.net >= 0 ? '+' : '−'}${usd0(Math.abs(f.net))}</td><td class="r ${f.h2 >= 0 ? 'up' : 'dn'}">${f.h2 >= 0 ? '+' : '−'}${usd0(Math.abs(f.h2))}</td><td class="r ${f.p10h2 >= 0 ? '' : 'dn'}">${f.p10h2 >= 0 ? '+' : '−'}${usd0(Math.abs(f.p10h2))}</td><td class="r ${f.pp >= 40 ? 'up' : f.pp < 25 ? 'dn' : ''}">${f.pp} %</td><td class="r">${f.pd} ${esc(t('bx.days'))}</td></tr>`).join('')}</tbody></table>`;
  }

  /* ---------- 7. Alertes par compte ---------- */
  const PREF_KEY = 'marches:botAlerts';
  const DEF = { failed: true, passed: true, funded: true, payout: true, stop: false, tp: false, night: true, off: {} };
  function prefs() { try { return { ...DEF, ...JSON.parse(lsGet(PREF_KEY) || '{}') }; } catch { return { ...DEF }; } }
  function setPref(k, v, acct) { const p = prefs(); if (acct) p.off = { ...p.off, [acct]: !v }; else p[k] = v; lsSet(PREF_KEY, JSON.stringify(p)); }
  const isNight = () => { const hh = new Date().getHours(); return hh >= 22 || hh < 7; };
  /** Faut-il annoncer cet événement (type, compte) maintenant ? */
  function allow(kind, acct) { const p = prefs(); if (p[kind] === false) return false; if (acct && p.off?.[acct]) return false; if (p.night && isNight()) return false; return true; }
  const seenTr = { set: null };
  /** Nouveaux trades fermés depuis le dernier relevé : [{ kind: 'stop'|'tp', a, x }] (le premier relevé sert de base) */
  function newTrades(d) {
    const keys = new Set(), out = [];
    for (const a of d?.accounts || []) for (const x of a.closed || []) {
      const k = `${a.id}|${x.sid}|${x.market}|${Math.round(x.entryT / 60)}`; keys.add(k);
      if (seenTr.set && !seenTr.set.has(k) && Date.now() / 1000 - x.exitT < 900) out.push({ kind: /stop/i.test(x.reason || '') ? 'stop' : 'tp', a, x });
    }
    seenTr.set = keys; return out;
  }
  function alertsTab() {
    const p = prefs();
    const sw = (k, label) => `<label class="bx-sw"><input type="checkbox" data-alert="${k}" ${p[k] !== false && p[k] ? 'checked' : ''}> ${esc(label)}</label>`;
    return `<div class="tm-sum">${t('bx.alNote')}</div>
      <h4 class="bx-h">${esc(t('bx.alTypes'))}</h4><div class="bx-sws">${sw('failed', t('bx.alFailed'))}${sw('passed', t('bx.alPassed'))}${sw('funded', t('bx.alFunded'))}${sw('payout', t('bx.alPayout'))}${sw('stop', t('bx.alStop'))}${sw('tp', t('bx.alTp'))}</div>
      <h4 class="bx-h">${esc(t('bx.alAccts'))}</h4><div class="bx-sws">${accts().map((a) => `<label class="bx-sw"><input type="checkbox" data-alert-acct="${esc(a.id)}" ${p.off?.[a.id] ? '' : 'checked'}> ${esc(acctName(a))}</label>`).join('')}</div>
      <h4 class="bx-h">${esc(t('bx.alNightH'))}</h4><div class="bx-sws">${sw('night', t('bx.alNight'))}</div>
      <p class="bx-note">${esc(t('bx.alState', { s: h.notifOn() ? t('bx.alOn') : t('bx.alOff') }))}</p>`;
  }

  return { riskBanner, riskTab, fundedTab, dayAnalysis, compareTab, alertsTab, prefs, setPref, allow, newTrades };
}
