/* Monte Carlo animé : rejoue un parcours d'un an enregistré par la simulation du bot
   (scripts/year-mc.js, mêmes règles que le bot), trade par trade, avec les passages
   évaluation → financé → retraits → compte perdu → nouvelle évaluation. */

const SPEEDS = [4, 15, 45]; // jours simulés par seconde

export function createMcSim({ t, esc }) {
  const S = { pf: null, pfOpen: false, pfH: 1, pfMode: 'p', pfSel: null, list: null, cur: null, data: {}, path: -1, day: 0, speed: 1, playing: false, raf: 0, last: 0, el: null, model: null, err: false };
  const fmt = (v) => `${v < 0 ? '−' : ''}${Math.abs(Math.round(v)).toLocaleString('fr-FR').replace(/ | /g, ' ')} $`;
  const sgn = (v) => (v > 0 ? '+' : '') + fmt(v);
  const cl = (v) => (v > 0 ? 'mcs-up' : v < 0 ? 'mcs-dn' : '');
  const num = (v) => v.toLocaleString(document.documentElement.lang || 'fr');

  function loadList() {
    if (S.list || S.loadingList) return;
    S.loadingList = true;
    fetch('/data/mc/index.json').then((r) => r.json()).then((j) => { S.list = j.accounts; if (!S.cur) S.cur = S.list[0]?.id; loadAcct(S.cur); })
      .catch(() => { S.err = true; paint(); });
    fetch('/data/mc/years.json').then((r) => r.json()).then((j) => { S.yrs = j; const b = S.el?.querySelector('[data-mcyrs]'); if (b) b.innerHTML = yearsHTML(); }).catch(() => {});
  }
  function loadAcct(id) {
    if (!id) return;
    if (S.data[id]) { paint(); return; }
    paint();
    fetch(`/data/mc/${id}.json`).then((r) => r.json()).then((j) => { S.data[id] = j; if (S.cur === id) { S.path = -1; S.model = null; paint(); } })
      .catch(() => { S.err = true; paint(); });
  }

  /* Construit le parcours : segments de solde (évaluation / financé), marqueurs, courbe du gain net, liste des trades */
  function build(d, p) {
    const segs = [], marks = [], net = [[0, 0]], trades = [];
    let seg = null, n = 0, nb = 0, np = 0, nf = 0, nw = 0, nl = 0, paid = 0;
    for (const e of p.ev) {
      const [k, day] = e;
      if (k === 'B') { nb++; n -= e[2]; net.push([day, n]); seg = { ph: 'e', no: nb, pts: [[day, d.cap]] }; segs.push(seg); marks.push({ k, day, v: e[2] }); }
      else if (k === 'T') {
        const [, , m, s, side, gain, bal, ph] = e;
        seg?.pts.push([day, bal]);
        trades.push({ day, m: d.M[m], s: d.S[s], side, gain, bal, ph, no: seg?.no });
      } else if (k === 'Q') { // défi en 2 étapes : étape 1 réussie, l'étape 2 repart du capital de départ
        marks.push({ k, day, bal: seg?.pts.at(-1)[1] });
        seg = { ph: 'e', no: nb, step: 2, pts: [[day, d.cap]] }; segs.push(seg);
      } else if (k === 'P' || k === 'F' || k === 'X') {
        if (k === 'P') np++; else if (k === 'F') nf++;
        marks.push({ k, day, bal: seg?.pts.at(-1)[1], why: e[2] });
      } else if (k === 'S') { seg = { ph: 'f', no: np, pts: [[day, d.cap]] }; segs.push(seg); marks.push({ k, day, v: d.act || 0 }); if (d.act) { n -= d.act; net.push([day, n]); } } // frais d'activation du compte financé
      else if (k === 'W') {
        nw++; paid += e[3]; n += e[3]; net.push([day, n]);
        const b = (seg?.pts.at(-1)[1] ?? d.cap) - e[2];
        seg?.pts.push([day, b]);
        marks.push({ k, day, v: e[2], mine: e[3], bal: b });
      } else if (k === 'L' || k === 'Z') { if (k === 'L') nl++; marks.push({ k, day, bal: seg?.pts.at(-1)[1], why: e[2] }); } // Z : le plan s'arrête (maximum retiré)
    }
    net.push([d.days, n]);
    let lo = d.cap, hi = d.cap;
    for (const s of segs) for (const [, b] of s.pts) { lo = Math.min(lo, b); hi = Math.max(hi, b); }
    lo = Math.min(lo, d.cap - (d.maxLoss || 2000)); hi = Math.max(hi, d.cap + (d.target || 3000));
    let nlo = 0, nhi = 0;
    for (const [, v] of net) { nlo = Math.min(nlo, v); nhi = Math.max(nhi, v); }
    return { segs, marks, net, trades, tot: { nb, np, nf, nw, nl, paid, net: n }, lo, hi, nlo, nhi: Math.max(nhi, 1) };
  }


  /* ---------- Plusieurs comptes (portefeuille) : somme parcours par parcours, mêmes journées tirées pour tous les comptes ---------- */
  // Limites de comptes financés en même temps (recherche du 15/12/2026 ; seule celle de Topstep vient d'une page officielle)
  const PF_FIRMS = [
    { firm: 'Topstep', max: 5, def: 'topstepu', n: 5 },
    { firm: 'Lucid Trading', max: 5, def: 'luciddaily1', n: 5 },
    { firm: 'Apex', max: 20, def: 'apexu1', n: 0, warn: true }, // 0 par défaut (mode prudent) : bots / copie de trades peut-être interdits
    { firm: 'Alpha Futures', max: 3, def: 'alphas', n: 0, warn: true }, // 0 par défaut : bots interdits officiellement
    { firm: 'Bulenox', max: 11, def: 'bulenox1', n: 3 },
    { firm: 'MyFundedFutures', max: 1, def: 'mffuu1', n: 1 },
    { firm: 'FTMO', max: 4, maxOf: { blitz: 2, ftmovote: 2, blitzvote: 1 }, def: 'blitz', n: 1 }, // 400K max par trader : 2 comptes 200K (Blitz, Vote, ou un de chaque) ou 4 comptes 100K
    { firm: 'The5ers', max: 5, def: 'the5ers1', n: 0 }, // 26/12/2026 ; 0 par défaut : CFD ; copie entre ses comptes permise jusqu'à 500K au total (source tierce)
  ];
  function loadPf() {
    if (S.pf || S.pfLoading) return;
    S.pfLoading = true;
    fetch('/data/mc/portfolio.json').then((r) => r.json()).then((j) => { S.pf = j; paint(); }).catch(() => { S.pfErr = true; paint(); });
  }
  const pfMax = (f, id) => f.maxOf?.[id] ?? f.max;
  // S.pfH : 1 = vraies années 2016–2024 (n1, vrai moteur du bot, aucune n'a servi à choisir les stratégies) ; 2 et 0 = journées déc. 2024 – nov. 2026 tirées au hasard
  function pfCalc() {
    const P = S.pf, h = S.pfH, old = h === 1, rows = [];
    let cost = 0, nAcc = 0;
    const sum = new Array(old ? P.oldN : P.paths).fill(0);
    for (const f of PF_FIRMS) {
      const sel = S.pfSel[f.firm];
      const a = P.accounts.find((x) => x.id === sel.id);
      if (!a || !sel.n) continue;
      // frais d'activation réels de la firme × activations moyennes / an (les parcours prudents p0/p2 avaient déjà − actFeeOld par activation)
      if (old && !a.n1) { rows.push({ f, a, n: sel.n, none: true }); continue; } // or, euro… : pas d'historique long
      const pru = S.pfMode === 'p' && !old, b = old ? a.b1 : h === 2 ? a.b2 : a.b0, act = (old ? a.c1 : h === 2 ? a.c2 : a.c0) ?? 0, fee = a.act ?? S.pf.actFee ?? 150;
      const pp = pru ? (h === 2 ? a.p2 : a.p0) : null, nn = old ? a.n1 : h === 2 ? a.n2 : a.n0;
      const nets = pp ? pp.map((v) => v + ((S.pf.actFeeOld ?? 150) - fee) * act) : nn.map((v) => v - fee * act);
      for (let k = 0; k < sum.length; k++) sum[k] += sel.n * nets[k];
      const srt = [...nets].sort((x, y) => x - y);
      const c1 = sel.n * (b * a.price + act * fee);
      rows.push({ f, a, n: sel.n, med: srt[Math.floor((srt.length - 1) / 2)] * sel.n, cost: c1 });
      cost += c1; nAcc += sel.n * (a.k || 1); // a.k : cette ligne regroupe déjà plusieurs comptes
    }
    const srt = [...sum].sort((x, y) => x - y), q = (p) => srt[Math.floor((srt.length - 1) * p)];
    return { rows, cost, nAcc, sum: srt, med: q(0.5), p10: q(0.1), p90: q(0.9), p01: q(0.01), pos: Math.round((100 * srt.filter((v) => v > 0).length) / srt.length) };
  }
  function pfHist(srt) {
    const lo = srt[Math.floor(srt.length * 0.01)], hi = srt[Math.floor(srt.length * 0.99)];
    const B = 40, step = (hi - lo) / B || 1, bins = Array(B).fill(0);
    for (const v of srt) bins[Math.max(0, Math.min(B - 1, Math.floor((v - lo) / step)))]++;
    const mx = Math.max(...bins), w = 760, h = 70, bw = w / B;
    const bars = bins.map((c, i) => { const x0 = lo + i * step, bh = (h - 14) * c / mx; return `<rect x="${(i * bw + 0.5).toFixed(1)}" y="${(h - 12 - bh).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${bh.toFixed(1)}" class="${x0 + step / 2 >= 0 ? 'mcs-hb-up' : 'mcs-hb-dn'}"/>`; }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(t('mc.pfHist'))}">${bars}<text x="2" y="${h - 1}" class="mcs-ax">${fmt(lo)}</text><text x="${w - 2}" y="${h - 1}" text-anchor="end" class="mcs-ax">${fmt(hi)}</text></svg>`;
  }
  function pfHTML() {
    const head = `<button type="button" class="mcs-pfbtn" data-mcpf aria-expanded="${S.pfOpen}">🧮 ${esc(t('mc.pfT'))} ${S.pfOpen ? '▴' : '▾'}</button>`;
    if (!S.pfOpen) return `<div class="mcs-pf">${head}</div>`;
    if (S.pfErr) return `<div class="mcs-pf">${head}<p class="tm-empty">${esc(t('mc.err'))}</p></div>`;
    if (!S.pf) { loadPf(); return `<div class="mcs-pf">${head}<p class="tm-empty">${esc(t('mc.loading'))}</p></div>`; }
    S.pfSel ??= Object.fromEntries(PF_FIRMS.map((f) => [f.firm, { id: f.def, n: f.n }]));
    const R = pfCalc(), old = S.pfH === 1;
    const lines = PF_FIRMS.map((f) => {
      const sel = S.pfSel[f.firm], opts = S.pf.accounts.filter((a) => a.firm === f.firm).map((a) => `<option value="${esc(a.id)}"${a.id === sel.id ? ' selected' : ''}>${esc(a.label)}</option>`).join('');
      const r = R.rows.find((x) => x.f === f && !x.none), none = R.rows.some((x) => x.f === f && x.none), mx = pfMax(f, sel.id);
      return `<tr><td><b>${esc(f.firm)}</b>${f.warn ? ` <span title="${esc(t('mc.apexBots', { f: f.firm }))}">⚠️ ${esc(t('mc.botsBan'))}</span>` : ''}</td><td><select data-pfacct="${esc(f.firm)}">${opts}</select></td>
        <td class="r"><input type="number" min="0" max="${mx}" step="1" value="${sel.n}" data-pfn="${esc(f.firm)}" aria-label="${esc(t('mc.pfN'))}"> <small>/ ${mx}</small></td>
        <td class="r ${r ? cl(r.med) : ''}"${none ? ` title="${esc(t('mc.pfNoOld'))}"` : ''}>${r ? fmt(r.med) : none ? esc(t('mc.pfNoOldS')) : '—'}</td><td class="r">${r ? fmt(-r.cost) : '—'}</td></tr>`;
    }).join('');
    const tiles = [[t('mc.pfAcc'), String(R.nAcc), ''], [t('mc.med'), fmt(R.med), cl(R.med)], [t('mc.p10'), fmt(R.p10), cl(R.p10)], [t('mc.pfP01'), fmt(R.p01), cl(R.p01)], [t('mc.p90'), fmt(R.p90), cl(R.p90)], [t('mc.pos'), `${R.pos} %`, ''], [S.pfMode === 'p' && !old ? t('mc.pfCostP') : t('mc.pfCost'), fmt(-R.cost), 'mcs-dn']]
      .map(([k, v, c]) => `<div class="mcs-tile"><span>${esc(k)}</span><b class="${c}">${esc(v)}</b></div>`).join('');
    const half = [[1, t('mc.pfH1')], [2, t('mc.pfH2')], [0, t('mc.pfH0')]].map(([v, l]) => `<button type="button" class="tm-grp" data-pfh="${v}" aria-pressed="${S.pfH === v}">${esc(l)}</button>`).join('')
      + (old ? '' : '<span class="mcs-pfsep"></span>' + [['p', t('mc.pfPru')], ['o', t('mc.pfOpt')]].map(([v, l]) => `<button type="button" class="tm-grp" data-pfm="${v}" aria-pressed="${S.pfMode === v}">${esc(l)}</button>`).join(''));
    return `<div class="mcs-pf">${head}<p class="mcs-note">${esc(t('mc.pfIntro'))}</p><div class="bx-per">${half}</div>${old ? '' : `<p class="mcs-warn">⚠️ ${esc(t('mc.pfWarn'))}</p>`}
      <div class="mcs-pft"><table class="tm-t"><thead><tr><th>${esc(t('mc.pfFirm'))}</th><th>${esc(t('mc.pfVer'))}</th><th class="r">${esc(t('mc.pfN'))}</th><th class="r">${esc(t('mc.pfMed'))}</th><th class="r">${esc(t('mc.pfEv'))}</th></tr></thead><tbody>${lines}</tbody></table></div>
      <div class="mcs-tiles">${tiles}</div><div class="mcs-hist"><div class="mcs-cap">${esc(t('mc.pfHist'))}</div>${pfHist(R.sum)}</div>
      <p class="mcs-note">${esc(t(old ? 'mc.pfNoteOld' : S.pfMode === 'p' ? 'mc.pfNoteP' : 'mc.pfNoteO', { f: S.pf.actFee ?? 150, n: S.pf.oldN }))} ${esc(t('mc.pfNote', { g: S.pf.gen, m: old ? S.pf.oldN : S.pf.paths }))}</p></div>`;
  }

  /* ---------- Année par année (data/mc/years.json) : gain net médian de chaque année, journées réelles dans un ordre mélangé, vrai moteur du bot ---------- */
  function yearsHTML() {
    const y = S.yrs?.accounts?.[S.cur];
    if (!S.yrs || !S.cur) return '';
    if (!y) return `<p class="mcs-warn">⚠️ ${esc(t('mc.yrNone'))}</p>`;
    const L = Object.entries(y.years).map(([k, v]) => ({ k, fit: y.fit?.includes(Number(k)), ...v }));
    const tip = (e) => `${e.k} : ${t('mc.yrTip', { m: fmt(e.med), a: fmt(e.p10), b: fmt(e.p90), p: e.pos })}${e.fit ? ` · ${t('mc.yrFit')}` : ''}`;
    const msg = y.blind ? `<p class="mcs-note">${esc(t(y.txt ? `mc.yr${y.txt}` : 'mc.yrBlind'))}</p>` : `<p class="mcs-warn">⚠️ ${esc(t('mc.yrWarn', { m: fmt(y.old.moy), p: y.old.pos }))}</p>`;
    const fit = L.some((e) => e.fit) ? `<span class="mcs-yk"><i class="mcs-ykf"></i>${esc(t('mc.yrFit'))}</span>` : '';
    return `${msg}<div class="mcs-cap">${esc(t('mc.yrT'))} ${fit}</div>${yearBars(L, tip)}<p class="mcs-note">${esc(t(y.txt ? 'mc.yrNoteVote' : 'mc.yrNote', { n: num(y.draws || S.yrs.draws) }))}${y.miss?.length ? ` ${esc(t('mc.yrMiss', { n: y.miss.length, m: y.nStrat }))}` : ''}</p>${y.reel ? reelHTML(y.reel) : ''}`;
  }
  // Une barre par année (valeur au-dessus ou au-dessous de zéro, en milliers de $ ; une décimale quand tout est petit)
  function yearBars(L, tip) {
    const up = Math.max(1, ...L.map((e) => e.med)), dn = Math.max(0, ...L.map((e) => -e.med)), H = 92, hu = Math.round((H * up) / (up + dn)), hd = H - hu, small = Math.max(up, dn) < 10000;
    const k = (v) => { const a = Math.abs(v), r = small || a < 1000 ? Math.round(a / 100) / 10 : Math.round(a / 1000); return `${v < 0 && r ? '−' : ''}${num(r)}`; };
    const cols = L.map((e) => {
      const h = Math.max(1, Math.round((H * Math.abs(e.med)) / (up + dn))), neg = e.med < 0, s = tip(e);
      return `<button type="button" class="mcs-yr${neg ? ' mcs-yneg' : ''}${e.fit ? ' mcs-yfit' : ''}" data-mcyr title="${esc(s)}" aria-label="${esc(s)}"><span class="mcs-yu" style="height:${hu + 15}px">${neg ? '' : `<b>${k(e.med)}</b><i style="height:${h}px"></i>`}</span><span class="mcs-yd" style="height:${hd + (dn ? 14 : 0)}px">${neg ? `<i style="height:${h}px"></i><b>${k(e.med)}</b>` : ''}</span><span class="mcs-yl">${e.k.slice(2)}</span></button>`;
    }).join('');
    return `<div data-mcyrbox><div class="mcs-yrs">${cols}</div><p class="mcs-ytip" data-mcyrtip aria-live="polite"></p></div>`;
  }
  // Vraies années rejouées dans l'ordre par le code du bot (comptes « vote »)
  function reelHTML(r) {
    const L = Object.entries(r).map(([k, med]) => ({ k, med, fit: true })), v = L.map((e) => e.med);
    return `<details class="mcs-reel"><summary>${esc(t('mc.reelT', { p: v.filter((x) => x > 0).length, n: v.length, m: sgn(v.reduce((a, b) => a + b, 0) / v.length) }))}</summary>${yearBars(L, (e) => `${e.k} : ${sgn(e.med)}`)}<p class="mcs-note">${esc(t('mc.reelNote'))}</p></details>`;
  }

  /* ---------- affichage ---------- */
  const W = 760, H1 = 230, H2 = 90, PADL = 58, PADR = 10;
  const xOf = (d, day) => PADL + ((W - PADL - PADR) * day) / d.days;

  function shell() {
    if (S.err) return `<p class="tm-empty">${esc(t('mc.err'))}</p>`;
    if (!S.list) return `<p class="tm-empty">${esc(t('mc.loading'))}</p>`;
    const d = S.data[S.cur];
    const opts = S.list.map((a) => `<option value="${esc(a.id)}"${a.id === S.cur ? ' selected' : ''}>${esc(a.label)} · ${esc(t('mc.medShort'))} ${fmt(a.med)}${a.blind ? ` · ${esc(t('mc.blindS'))}` : ''}</option>`).join('');
    const head = `<div class="mcs-top"><label class="mcs-sel">${esc(t('mc.acct'))} <select data-mcacct>${opts}</select></label>
      <button type="button" class="mcs-go" data-mcrun>🎲 ${esc(t('mc.run'))}</button></div>`;
    if (!d) return head + `<p class="tm-empty">${esc(t('mc.loading'))}</p>`;
    const bf = S.list.find((a) => a.id === S.cur)?.firm, apex = bf === 'Apex' || bf === 'Alpha Futures' ? `<p class="mcs-warn">⚠️ ${esc(t('mc.apexBots', { f: bf }))}</p>` : '';
    const st = d.stats;
    const tiles = [[t('mc.med'), fmt(st.med), cl(st.med)], ...(st.moy != null ? [[t('mc.avg'), fmt(st.moy), cl(st.moy)]] : []), [t('mc.p10'), fmt(st.p10), cl(st.p10)], [t('mc.p90'), fmt(st.p90), cl(st.p90)], [t('mc.pos'), `${st.pos} %`, ''], ...(st.fundP != null ? [[t('mc.fund'), `${st.fundP} %`, '']] : []),
      [t('mc.first'), `${st.firstPass} %`, ''], [t('mc.passDays'), Number.isFinite(st.passDays) ? t('mc.days', { n: st.passDays }) : '—', ''], [t('mc.pays'), String(st.nPay), ''], ...(st.payP != null ? [[t('mc.payP'), `${st.payP} %`, st.payP >= 40 ? 'mcs-up' : st.payP < 25 ? 'mcs-dn' : ''], [t('mc.payDays'), t('mc.days', { n: st.payDays }), '']] : []), [t('mc.bought'), `${st.bought} × ${fmt(d.price)}`, ''], ...(st.actN != null ? [[t('mc.act'), d.act ? `${st.actN} × ${fmt(d.act)}` : t('mc.actNone'), '']] : [])]
      .map(([k, v, c]) => `<div class="mcs-tile"><span>${esc(k)}</span><b class="${c}">${esc(v)}</b></div>`).join('');
    return `${head}${apex}<div class="mcs-tiles">${tiles}</div>
      <div data-mcyrs>${yearsHTML()}</div>
      <div class="mcs-hist">${histSVG(d)}</div>
      <div class="mcs-stage" data-mcstage>${S.path < 0 ? `<p class="mcs-hint">${esc(t('mc.hint', { n: d.paths.length, m: num(st.paths) }))}</p>` : ''}</div>
      <p class="mcs-note">${esc(t(d.note ? `mc.${d.note}` : d.real ? 'mc.noteReal' : 'mc.note', { n: d.paths.length, m: num(st.paths), g: d.gen }))}</p>${pfHTML()}`;
  }

  function histSVG(d) {
    const nets = d.nets, lo = nets[Math.floor(nets.length * 0.01)], hi = nets[Math.floor(nets.length * 0.99)];
    const B = 40, step = (hi - lo) / B || 1, bins = Array(B).fill(0);
    for (const v of nets) bins[Math.max(0, Math.min(B - 1, Math.floor((v - lo) / step)))]++;
    const mx = Math.max(...bins), w = 760, h = 70, bw = w / B;
    const bars = bins.map((c, i) => { const x0 = lo + i * step, bh = (h - 14) * c / mx; return `<rect x="${(i * bw + 0.5).toFixed(1)}" y="${(h - 12 - bh).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${bh.toFixed(1)}" class="${x0 + step / 2 >= 0 ? 'mcs-hb-up' : 'mcs-hb-dn'}"/>`; }).join('');
    const xv = (v) => ((v - lo) / (hi - lo)) * w;
    const zero = lo < 0 && hi > 0 ? `<line x1="${xv(0)}" x2="${xv(0)}" y1="0" y2="${h - 12}" class="mcs-zero"/>` : '';
    const cur = S.path >= 0 && S.cur ? d.paths[S.path]?.net : null;
    const mk = cur != null ? `<line x1="${xv(Math.max(lo, Math.min(hi, cur)))}" x2="${xv(Math.max(lo, Math.min(hi, cur)))}" y1="0" y2="${h - 12}" class="mcs-curline"/>` : '';
    return `<div class="mcs-cap">${esc(t('mc.histT', { m: num(d.stats.paths) }))}</div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(t('mc.histT', { m: num(d.stats.paths) }))}">${bars}${zero}${mk}
      <text x="2" y="${h - 1}" class="mcs-ax">${fmt(lo)}</text><text x="${w - 2}" y="${h - 1}" text-anchor="end" class="mcs-ax">${fmt(hi)}</text></svg>`;
  }

  function stageHTML() {
    const d = S.data[S.cur], M = S.model;
    const ctrl = `<div class="mcs-ctrl"><button type="button" data-mcplay>${S.playing ? '⏸' : '▶'}</button>
      ${SPEEDS.map((v, i) => `<button type="button" data-mcspd="${i}" aria-pressed="${S.speed === i}">×${[1, 4, 12][i]}</button>`).join('')}
      <button type="button" data-mcend>⏭ ${esc(t('mc.end'))}</button><span class="mcs-pno">${esc(t('mc.pathNo', { i: S.path + 1, n: d.paths.length }))}${d.paths[S.path]?.from ? ` · ${esc(t('mc.from', { d: new Date(`${d.paths[S.path].from}T12:00:00Z`).toLocaleDateString(document.documentElement.lang || 'fr') }))}` : ''}</span></div>`;
    const months = Array.from({ length: 13 }, (_, i) => { const x = xOf(d, (i * d.days) / 12); return `<line x1="${x}" x2="${x}" y1="6" y2="${H1 - 14}" class="mcs-gv"/>${i < 12 ? `<text x="${x + 2}" y="${H1 - 3}" class="mcs-ax">${esc(t('mc.mo', { m: i + 1 }))}</text>` : ''}`; }).join('');
    return `${ctrl}<div class="mcs-banner" data-mcban></div>
      <svg class="mcs-svg" viewBox="0 0 ${W} ${H1}" role="img" aria-label="${esc(t('mc.balT'))}"><text x="${PADL}" y="7" class="mcs-ax mcs-ttl" dy="0">${esc(t('mc.balT'))}</text><g data-mcgrid></g>${months}<g data-mcsegs></g><g data-mcmarks></g><line data-mccur x1="0" x2="0" y1="6" y2="${H1 - 14}" class="mcs-cur"/></svg>
      <svg class="mcs-svg" viewBox="0 0 ${W} ${H2}" role="img" aria-label="${esc(t('mc.netT'))}"><text x="${PADL}" y="7" class="mcs-ax mcs-ttl">${esc(t('mc.netT'))}</text><g data-mcngrid></g><path data-mcnet class="mcs-net" d=""/></svg>
      <div class="mcs-legend"><i class="mcs-le"></i>${esc(t('mc.lgE'))} <i class="mcs-lf"></i>${esc(t('mc.lgF'))} ${d.steps === 2 ? `<span>½ ${esc(t('mc.lgQ'))}</span> ` : ''}<span>✓ ${esc(t('mc.lgP'))}</span> <span>✗ ${esc(t('mc.lgX'))}</span> <span>💸 ${esc(t('mc.lgW'))}</span> <span>☠ ${esc(t('mc.lgL'))}</span>${d.maxEv ? ` <span>🏁 ${esc(t('mc.lgZ'))}</span>` : ''}</div>
      <div class="mcs-counts" data-mccount></div>
      <div class="mcs-trades"><table><thead><tr><th>${esc(t('mc.thDay'))}</th><th>${esc(t('mc.thPh'))}</th><th>${esc(t('mc.thMk'))}</th><th>${esc(t('mc.thSt'))}</th><th>${esc(t('mc.thSide'))}</th><th>${esc(t('mc.thRes'))}</th><th>${esc(t('mc.thBal'))}</th></tr></thead><tbody data-mclog></tbody></table></div>`;
  }

  /* Dessine l'état au jour S.day (appelé à chaque image) */
  function frame() {
    const d = S.data[S.cur], M = S.model, root = S.el;
    if (!d || !M || !root?.isConnected) return;
    const D = S.day;
    // échelles qui s'élargissent au fil de l'année (la courbe reste lisible au début)
    let lo = d.cap - (d.maxLoss || 2000) - 200, hi = d.cap + (d.target || 3000) * 1.12 + 200, nlo = 0, nhi = 500;
    for (const s of M.segs) for (const [x, b] of s.pts) { if (x > D) break; if (b < lo) lo = b; if (b > hi) hi = b; }
    for (const [x, v] of M.net) { if (x > D) break; if (v < nlo) nlo = v; if (v > nhi) nhi = v; }
    const yb = (b) => 10 + (H1 - 24) * (1 - (b - lo) / (hi - lo)), yn = (v) => 10 + (H2 - 20) * (1 - (v - nlo) / (nhi - nlo));
    const gk = `${lo}|${hi}|${nlo}|${nhi}`;
    if (gk !== S.gk) {
      S.gk = gk;
      const k = (v) => `${(v / 1000).toFixed(Math.abs(v) < 10000 && v % 1000 ? 1 : 0)}k`;
      root.querySelector('[data-mcgrid]').innerHTML = [[d.cap - (d.maxLoss || 2000), 0], [d.cap, 1], [d.cap + (d.target || 3000), 0], [hi, 2], ...(d.target2 && d.target2 > (hi - lo) * 0.06 ? [[d.cap + d.target2, 0]] : [])].filter(([b], i) => i !== 3 || b > d.cap + (d.target || 3000) + (hi - lo) * 0.12)
        .map(([b, z]) => `<line x1="${PADL}" x2="${W - PADR}" y1="${yb(b)}" y2="${yb(b)}" class="mcs-g${z === 1 ? ' mcs-g0' : ''}"/><text x="${PADL - 4}" y="${yb(b) + 3}" text-anchor="end" class="mcs-ax">${k(b)}</text>`).join('');
      root.querySelector('[data-mcngrid]').innerHTML = [[0, 1], [nhi, 0], ...(nlo < 0 ? [[nlo, 0]] : [])]
        .map(([v, z]) => `<line x1="${PADL}" x2="${W - PADR}" y1="${yn(v)}" y2="${yn(v)}" class="mcs-g${z ? ' mcs-g0' : ''}"/><text x="${PADL - 4}" y="${yn(v) + 3}" text-anchor="end" class="mcs-ax">${v ? k(v) : '0'}</text>`).join('');
    }
    const segs = M.segs.filter((s) => s.pts[0][0] <= D).map((s) => {
      const pts = s.pts.filter(([x]) => x <= D);
      return `<path class="${s.ph === 'e' ? 'mcs-se' : 'mcs-sf'}" d="${pts.map(([x, b], i) => `${i ? 'L' : 'M'}${xOf(d, x).toFixed(1)},${yb(b).toFixed(1)}`).join('')}"/>`;
    }).join('');
    const ic = { P: '✓', Q: '½', F: '✗', W: '💸', L: '☠', Z: '🏁' };
    const marks = M.marks.filter((m) => m.day <= D && ic[m.k]).map((m) => `<text x="${xOf(d, m.day).toFixed(1)}" y="${Math.max(17, yb(m.bal ?? d.cap) - 6).toFixed(1)}" text-anchor="middle" class="mcs-mk mcs-mk-${m.k}">${ic[m.k]}</text>`).join('');
    root.querySelector('[data-mcsegs]').innerHTML = segs;
    root.querySelector('[data-mcmarks]').innerHTML = marks;
    const cx = xOf(d, Math.min(D, d.days)), cur = root.querySelector('[data-mccur]');
    cur.setAttribute('x1', cx); cur.setAttribute('x2', cx);
    let nd = '', last = 0;
    for (const [x, v] of M.net) { if (x > D) break; nd += `${nd ? 'L' : 'M'}${xOf(d, x).toFixed(1)},${yn(last).toFixed(1)}L${xOf(d, x).toFixed(1)},${yn(v).toFixed(1)}`; last = v; }
    nd += `L${cx.toFixed(1)},${yn(last).toFixed(1)}`;
    const np = root.querySelector('[data-mcnet]'); np.setAttribute('d', nd); np.setAttribute('class', `mcs-net ${last >= 0 ? 'mcs-net-up' : 'mcs-net-dn'}`);
    // phase en cours
    const segNow = [...M.segs].reverse().find((s) => s.pts[0][0] <= D);
    const ev = M.marks.filter((m) => m.day <= D), lastEv = ev.at(-1);
    let ph = t('mc.phWait');
    if (segNow) {
      const bal = segNow.pts.filter(([x]) => x <= D).at(-1)[1];
      const closed = lastEv && ['P', 'F', 'X', 'L', 'Z'].includes(lastEv.k) && lastEv.day >= segNow.pts[0][0];
      const stop = closed && d.maxEv && 'FL'.includes(lastEv.k) && !M.marks.some((m) => m.k === 'B' && m.day > lastEv.day); // plus de rachat (nombre d'évals par an limité)
      ph = closed ? (stop ? t('mc.phStop') : { P: t('mc.phPass'), F: t('mc.phFail'), X: t('mc.phOpen'), L: t('mc.phLost'), Z: t('mc.phMax') }[lastEv.k])
        : `${segNow.ph === 'e' ? t('mc.phE', { n: segNow.no }) + (d.steps === 2 ? ` · ${t('bot.p2step', { n: segNow.step || 1 })}` : '') : t('mc.phF', { n: segNow.no })} · ${t('mc.bal')} ${fmt(bal)} (${sgn(bal - d.cap)})`;
      root.querySelector('[data-mcban]').className = `mcs-banner mcs-ban-${closed ? (lastEv.k === 'Z' ? 'P' : lastEv.k) : segNow.ph}`;
    }
    root.querySelector('[data-mcban]').textContent = `${t('mc.day', { d: Math.min(Math.floor(D), d.days) })} · ${ph}`;
    const c = { nb: 0, np: 0, nf: 0, nw: 0, nl: 0, paid: 0 };
    for (const m of ev) { if (m.k === 'B') c.nb++; else if (m.k === 'P') c.np++; else if (m.k === 'F') c.nf++; else if (m.k === 'W') { c.nw++; c.paid += m.mine; } else if (m.k === 'L') c.nl++; }
    root.querySelector('[data-mccount]').innerHTML = [[t('mc.cB'), `${c.nb} (${fmt(-c.nb * d.price)})`], [t('mc.cP'), c.np], [t('mc.cF'), c.nf], [t('mc.cW'), `${c.nw} (${fmt(c.paid)})`], [t('mc.cL'), c.nl], [t('mc.cN'), `<b class="${cl(last)}">${sgn(last)}</b>`]]
      .map(([k, v]) => `<span>${esc(k)} <b>${typeof v === 'string' && v.startsWith('<') ? v : esc(String(v))}</b></span>`).join('');
    // derniers trades (les plus récents en haut)
    let nt = M.trades.length; while (nt > 0 && M.trades[nt - 1].day > D) nt--;
    if (nt !== S.shownT) {
      S.shownT = nt;
      const rows = [];
      for (let i = nt - 1; i >= Math.max(0, nt - 300); i--) {
        const r = M.trades[i];
        rows.push(`<tr><td>${r.day.toFixed(1)}</td><td><span class="mcs-ph mcs-ph-${r.ph}">${esc(r.ph === 'e' ? t('mc.thE', { n: r.no }) : t('mc.thF', { n: r.no }))}</span></td><td>${esc(r.m)}</td><td class="mcs-sid">${esc(r.s.split(':')[1] || r.s)}</td><td>${r.side > 0 ? '▲' : '▼'}</td><td class="${cl(r.gain)}">${sgn(r.gain)}</td><td>${fmt(r.bal)}</td></tr>`);
      }
      root.querySelector('[data-mclog]').innerHTML = rows.join('') || `<tr><td colspan="7" class="tm-empty">—</td></tr>`;
    }
  }

  function tick(ts) {
    S.raf = 0;
    if (!S.playing || !S.el?.isConnected) { S.playing = S.playing && !!S.el?.isConnected; return; }
    const dt = S.last ? Math.min(0.1, (ts - S.last) / 1000) : 0; S.last = ts;
    S.day = Math.min(S.data[S.cur].days, S.day + dt * SPEEDS[S.speed]);
    frame();
    if (S.day >= S.data[S.cur].days) { S.playing = false; syncBtn(); return; }
    S.raf = requestAnimationFrame(tick);
  }
  const play = () => { if (S.raf) cancelAnimationFrame(S.raf); S.playing = true; S.last = 0; S.raf = requestAnimationFrame(tick); syncBtn(); };
  const syncBtn = () => { const b = S.el?.querySelector('[data-mcplay]'); if (b) b.textContent = S.playing ? '⏸' : '▶'; };

  function start() {
    const d = S.data[S.cur]; if (!d) return;
    let k; do { k = Math.floor(Math.random() * d.paths.length); } while (d.paths.length > 1 && k === S.path);
    S.path = k; S.model = build(d, d.paths[k]); S.day = 0; S.shownT = -1; S.gk = '';
    paint(); play();
  }

  function repaintKeep() {
    const box = S.el?.querySelector('.mcs-pf');
    if (!box) { paint(); return; }
    const tmp = document.createElement('div'); tmp.innerHTML = pfHTML(); box.replaceWith(tmp.firstElementChild);
  }
  function paint() {
    if (!S.el?.isConnected) return;
    S.el.innerHTML = shell();
    const stg = S.el.querySelector('[data-mcstage]');
    if (stg && S.model && S.path >= 0) { stg.innerHTML = stageHTML(); S.shownT = -1; S.gk = ''; frame(); }
  }

  function onClick(e) {
    const yb = e.target.closest('[data-mcyr]');
    if (yb) { S.el.querySelectorAll('[data-mcyr]').forEach((x) => x.setAttribute('aria-pressed', String(x === yb))); S.el.querySelectorAll('[data-mcyrtip]').forEach((x) => { x.textContent = yb.closest('[data-mcyrbox]').contains(x) ? yb.title : ''; }); return; }
    const pfb = e.target.closest('[data-mcpf],[data-pfh],[data-pfm]');
    if (pfb) { if (pfb.hasAttribute('data-mcpf')) S.pfOpen = !S.pfOpen; else if (pfb.dataset.pfm) S.pfMode = pfb.dataset.pfm; else S.pfH = Number(pfb.dataset.pfh); repaintKeep(); return; }
    const b = e.target.closest('[data-mcrun],[data-mcplay],[data-mcspd],[data-mcend]');
    if (!b) return;
    if (b.hasAttribute('data-mcrun')) start();
    else if (b.hasAttribute('data-mcplay')) { if (S.playing) { S.playing = false; syncBtn(); } else { if (S.day >= S.data[S.cur].days) S.day = 0, S.shownT = -1; play(); } }
    else if (b.dataset.mcspd) { S.speed = Number(b.dataset.mcspd); S.el.querySelectorAll('[data-mcspd]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
    else if (b.hasAttribute('data-mcend')) { S.day = S.data[S.cur].days; S.playing = false; syncBtn(); frame(); }
  }
  function onChange(e) {
    const pa = e.target.closest('[data-pfacct]'), pn = e.target.closest('[data-pfn]');
    if (pa) { const f = PF_FIRMS.find((x) => x.firm === pa.dataset.pfacct), sel = S.pfSel[f.firm]; sel.id = pa.value; sel.n = Math.min(sel.n, pfMax(f, sel.id)); repaintKeep(); return; }
    if (pn) { const f = PF_FIRMS.find((x) => x.firm === pn.dataset.pfn), sel = S.pfSel[f.firm]; sel.n = Math.max(0, Math.min(pfMax(f, sel.id), Math.round(Number(pn.value) || 0))); repaintKeep(); return; }
    const s = e.target.closest('[data-mcacct]');
    if (!s) return;
    S.playing = false; S.cur = s.value; S.path = -1; S.model = null; loadAcct(S.cur);
  }

  return {
    html: () => '<div class="mcs" data-mcs></div>',
    /** Choisit un compte (bouton « Voir la simulation » de sa carte) ; l'onglet est affiché juste après. */
    open(id) { S.playing = false; S.cur = id; S.path = -1; S.model = null; if (S.list) loadAcct(id); },
    mount(el) {
      if (!el) return;
      if (S.el !== el) { el.addEventListener('click', onClick); el.addEventListener('change', onChange); }
      S.el = el; loadList(); paint();
      if (S.playing) play();
    },
  };
}
