// Réseau de l'IA neuronale en direct (page /ia.html) : refait dans le navigateur le calcul d'un des 15 réseaux du moteur
// (16 entrées + plongement du marché → 64 ReLU → 32 ReLU → 1) avec les vraies entrées du jour publiées dans net.json,
// et l'anime : liens colorés selon leur contribution réelle, impulsions qui traversent les couches, entrée qui pèse le plus en vert.
const FEAT = {
  m1: ['1 jour', 'Rendement sur 1 jour'], m2: ['2 jours', 'Rendement sur 2 jours'], m3: ['3 jours', 'Rendement sur 3 jours'],
  m5: ['1 semaine', 'Rendement sur 5 jours'], m10: ['2 semaines', 'Rendement sur 10 jours'], m20: ['1 mois', 'Rendement sur 20 jours (la règle)'],
  m40: ['2 mois', 'Rendement sur 40 jours'], m60: ['3 mois', 'Rendement sur 60 jours'], m120: ['6 mois', 'Rendement sur 120 jours'],
  m250: ['1 an', 'Rendement sur 250 jours'], vr: ['Volatilité', 'Volatilité récente / habituelle'], dd: ['Sous le haut', 'Écart au plus haut d\'un an'],
  up: ['Sur le bas', 'Écart au plus bas d\'un an'], all_m5: ['Tous · 1 sem.', 'Moyenne des 11 marchés, 5 jours'],
  all_m20: ['Tous · 1 mois', 'Moyenne des 11 marchés, 20 jours'], all_m120: ['Tous · 6 mois', 'Moyenne des 11 marchés, 120 jours'],
};
const MOB = { m1: '1 j', m2: '2 j', m3: '3 j', m5: '1 sem', m10: '2 sem', m20: '1 mois', m40: '2 mois', m60: '3 mois', m120: '6 mois', m250: '1 an', vr: 'Vol.', dd: 'Ss haut', up: 'Sur bas', all_m5: '∑ 1 sem', all_m20: '∑ 1 mois', all_m120: '∑ 6 mois' };
const SHORT = { btc: 'BTC', eth: 'ETH', sol: 'SOL', bnb: 'BNB', xrp: 'XRP', nas100: 'NAS100', spx: 'S&P500', dow: 'DOW', gold: 'OR', silver: 'ARGENT', oil: 'PÉTROLE', eurusd: 'EURUSD' };
const C = { bg0: '#0b0f24', bg1: '#1a1240', panel: '#3d7bff', node: '#dfe8ff', orange: [255, 170, 70], pink: [214, 120, 255], green: '#b6f36a', text: '#c9d4ff', mut: '#7f8ab8' };

const lin = (w, b, a) => b.data.map((bb, r) => { let s = bb; const n = a.length; for (let k = 0; k < n; k++) s += w.data[r * n + k] * a[k]; return s; });
const relu = (v) => v.map((a) => Math.max(0, a));

/** Calcul d'un réseau : activations de chaque couche et contributions w × entrée de chaque lien. */
export function forward(net, x, mid) {
  const ed = net.emb.shape[1];
  const inp = [...x, ...net.emb.data.slice(mid * ed, (mid + 1) * ed)];
  const h1 = relu(lin(net.w1, net.b1, inp)), h2 = relu(lin(net.w2, net.b2, h1)), out = lin(net.w3, net.b3, h2)[0];
  return { inp, h1, h2, out };
}

export function mountNet(root, data) {
  const reduce = false; // animations toujours actives (demande de l'utilisateur), même si le système demande moins d'animations
  const markets = data.markets || [];
  if (!markets.length || !data.nets?.length) { root.innerHTML = '<p class="empty">Le réseau apparaît au prochain passage du moteur.</p>'; return () => {}; }
  let sel = Math.max(0, markets.findIndex((m) => Math.abs(m.adj) === Math.max(...markets.map((q) => Math.abs(q.adj)))));
  let netIdx = 0, auto = true, raf = 0, visible = true, last = 0, t0 = performance.now(), hover = -1, fadeT = 1, selT = 0, autoT = performance.now(), hold = 6000;
  const old = document.createElement('canvas'), octx = old.getContext('2d'); // image d'avant, pour le fondu
  const rings = [], stars = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random(), r: 0.4 + Math.random() * 1.1, s: 0.004 + Math.random() * 0.012, p: Math.random() * 7 }));
  root.innerHTML = `<div class="nn-wrap"><canvas class="nn" role="img"></canvas></div>
    <div class="nn-bar"><button class="btn" data-n="-1" aria-label="Réseau précédent">‹</button><span class="nn-k"></span><button class="btn" data-n="1" aria-label="Réseau suivant">›</button>
    <span class="nn-sp"></span><button class="btn nn-auto" aria-pressed="true">⏵ défilement</button><span class="nn-prog"><i></i></span><button class="btn nn-fs" aria-label="Plein écran">⛶ plein écran</button></div><p class="nn-txt"></p>`;
  const cv = root.querySelector('canvas'), ctx = cv.getContext('2d');
  const stat = document.createElement('canvas'), sctx = stat.getContext('2d');
  let G = null; // géométrie et calcul courants

  function layout(fade = false) {
    if (fade && G && !reduce) { old.width = cv.width; old.height = cv.height; octx.drawImage(cv, 0, 0); fadeT = 0; }
    selT = performance.now();
    const fs = document.fullscreenElement === root.closest('.nn-card');
    const W = cv.clientWidth, small = W < 640, H = small ? 620 : fs ? Math.max(500, innerHeight - 70) : W >= 900 ? Math.max(560, innerHeight - 200) : 560, dpr = Math.min(2, devicePixelRatio || 1);
    cv.style.height = `${H}px`;
    for (const c of [cv, stat]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = markets[sel], net = data.nets[netIdx], f = forward(net, m.x, m.mid);
    const nets = data.nets.map((n) => forward(n, m.x, m.mid).out), mean = nets.reduce((a, b) => a + b, 0) / nets.length;
    const Lw = small ? 62 : 178, Rw = small ? 92 : 150, top = small ? 64 : 70, bot = H - 16;
    const xIn = Lw, xMk = W - Rw, span = xMk - xIn;
    const X = [xIn, xIn + span * 0.3, xIn + span * 0.57, xIn + span * 0.8, xMk];
    const ys = (n, a = top, b = bot) => Array.from({ length: n }, (_, i) => (n === 1 ? (a + b) / 2 : a + ((b - a) * i) / (n - 1)));
    const outNames = small ? [`Rés. ${netIdx + 1}`, 'Moy. 15', 'Arbres', 'Règle'] : [`Réseau ${netIdx + 1}`, 'Moyenne ×15', `Arbres (${data.trees || 0})`, 'Règle 1 mois'];
    const outVals = [f.out, mean, m.gbm, m.base];
    const L = [
      { x: X[0], y: ys(f.inp.length), a: f.inp },
      { x: X[1], y: ys(64), a: f.h1 },
      { x: X[2], y: ys(32, top + 30, bot - 30), a: f.h2 },
      { x: X[3], y: ys(4, top + 120, bot - 120), a: outVals },
      { x: X[4], y: ys(markets.length, top + 20, bot - 20), a: markets.map((q) => q.pos) },
    ];
    // contributions |w × entrée| de chaque lien, normalisées par couche
    const edges = [[], [], [], []];
    const push = (l, i, j, c) => edges[l].push({ i, j, c });
    for (let j = 0; j < 64; j++) for (let i = 0; i < f.inp.length; i++) push(0, i, j, net.w1.data[j * f.inp.length + i] * f.inp[i]);
    for (let j = 0; j < 32; j++) for (let i = 0; i < 64; i++) push(1, i, j, net.w2.data[j * 64 + i] * f.h1[i]);
    for (let i = 0; i < 32; i++) push(2, i, 0, net.w3.data[i] * f.h2[i]);
    for (let i = 0; i < 4; i++) for (let j = 0; j < markets.length; j++) push(3, i, j, j === sel ? 1 : 0.18);
    for (const e of edges) { const mx = Math.max(1e-9, ...e.map((q) => Math.abs(q.c))); for (const q of e) q.n = Math.abs(q.c) / mx; }
    // entrée qui pèse le plus : somme des |contributions| vers les neurones actifs de la 1re couche
    const imp = f.inp.map((_, i) => edges[0].filter((q) => q.i === i && f.h1[q.j] > 0).reduce((s, q) => s + Math.abs(q.c), 0));
    const top1 = imp.indexOf(Math.max(...imp.slice(0, data.feats.length)));
    G = { W, H, small, X, L, edges, f, m, mean, outNames, outVals, top1, Lw, Rw, top };
    drawStatic();
    root.querySelector('.nn-k').textContent = `réseau ${netIdx + 1} / ${data.nets.length}`;
    const pct = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2).replace('.', ',');
    root.querySelector('.nn-txt').innerHTML = `<b>${SHORT[m.id] || m.id}</b> : règle <b>${m.base}</b> (${m.base >= 1 ? 'a monté sur 1 mois' : m.base > 0 ? 'neutre' : 'a baissé sur 1 mois'})
      · réseaux ${pct(mean)} · arbres ${pct(m.gbm)} → ajustement IA <b class="${m.adj > 0 ? 'up' : m.adj < 0 ? 'dn' : ''}">${pct(m.adj)}</b>
      → position <b class="${m.pos > 0 ? 'up' : m.pos < 0 ? 'dn' : ''}">${pct(m.pos)}</b>.
      Entrée qui pèse le plus dans ce réseau : <b>${(FEAT[data.feats[top1]] || [data.feats[top1]])[1]}</b>.`;
    cv.setAttribute('aria-label', `Réseau de neurones : ${data.feats.length} entrées, 64 et 32 neurones, décision pour ${SHORT[m.id] || m.id} : position ${pct(m.pos)}`);
  }

  function spark(c, x, y, w, h, v, col) {
    const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
    c.beginPath();
    v.forEach((a, k) => { const px = x + (k / Math.max(1, v.length - 1)) * w, py = y + h - ((a - lo) / r) * h; k ? c.lineTo(px, py) : c.moveTo(px, py); });
    c.strokeStyle = col; c.lineWidth = 1.2; c.stroke();
  }

  function drawStatic() {
    const { W, H, L, edges, small, X, top } = G, c = sctx;
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, C.bg0); g.addColorStop(0.55, C.bg1); g.addColorStop(1, '#2a1033');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // cadres des couches
    const panel = (x0, x1, t1, t2) => {
      c.strokeStyle = C.panel; c.globalAlpha = 0.75; c.lineWidth = 1.2; c.beginPath(); c.roundRect(x0, top - 40, x1 - x0, H - top + 26, 6); c.stroke(); c.globalAlpha = 1;
      c.fillStyle = C.text; c.font = `600 ${small ? 9 : 11}px ui-monospace, monospace`; c.fillText(t1, x0 + 6, top - 26);
      c.fillStyle = C.mut; c.font = `${small ? 8.5 : 10}px ui-monospace, monospace`; c.fillText(t2, x0 + 6, top - 13);
    };
    const pw = small ? Math.min(26, (X[2] - X[1]) * 0.42) : 70;
    panel(X[1] - pw, X[1] + pw, small ? 'C1' : 'Couche cachée 1', small ? '64' : '64 neurones · ReLU');
    panel(X[2] - pw, X[2] + pw, small ? 'C2' : 'Couche cachée 2', small ? '32' : '32 neurones · ReLU');
    panel(X[3] - (small ? pw : 62), X[3] + (small ? pw : 62), small ? 'Fin' : 'Combinaison', small ? '' : 'réseaux + arbres + règle');
    // liens : orange (entrées, sorties), violet (couches cachées), intensité = contribution réelle
    const lines = (l, col, a0, a1, wMax) => {
      const A = L[l], B = L[l + 1];
      for (const e of edges[l]) {
        if (e.n < 0.02 && l < 3) continue;
        c.strokeStyle = `rgba(${col.join(',')},${(a0 + a1 * e.n).toFixed(3)})`; c.lineWidth = 0.4 + wMax * e.n;
        c.beginPath(); c.moveTo(A.x, A.y[e.i]); c.lineTo(B.x, B.y[e.j]); c.stroke();
      }
    };
    c.globalCompositeOperation = 'lighter';
    lines(0, C.orange, 0.05, 0.55, 1.4); lines(1, C.pink, 0.03, 0.5, 1.2); lines(2, C.pink, 0.08, 0.7, 2);
    c.strokeStyle = 'rgba(214,120,255,.5)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(L[3].x, L[3].y[0]); c.lineTo(L[3].x, L[3].y[1]); c.stroke();
    lines(3, C.orange, 0.0, 0.85, 2.2);
    c.globalCompositeOperation = 'source-over';
    // entrées : nom, petite courbe sur 40 jours, valeur
    const m = G.m, nf = data.feats.length;
    c.textBaseline = 'middle';
    L[0].y.forEach((y, i) => {
      const isF = i < nf, name = isF ? (FEAT[data.feats[i]] || [data.feats[i]])[0] : `Marché ${'ABCD'[i - nf] || i - nf + 1}`;
      const hot = i === G.top1;
      if (hot) { c.fillStyle = 'rgba(182,243,106,.18)'; c.fillRect(2, y - 9, G.Lw - 8, 18); }
      c.fillStyle = hot ? C.green : C.text; c.font = `${small ? 9 : 11}px ui-monospace, monospace`;
      c.fillText(small && isF ? MOB[data.feats[i]] || name : small ? name.replace('Marché ', 'Mkt ') : name, 4, y);
      if (isF && !small && m.hist?.length > 2) spark(c, 104, y - 6, 40, 12, m.hist.map((r) => r[i]), hot ? C.green : 'rgba(182,243,106,.7)');
      if (!small) { c.fillStyle = C.mut; c.font = '9px ui-monospace, monospace'; c.textAlign = 'right'; c.fillText(G.f.inp[i].toFixed(2), G.Lw - 12, y); c.textAlign = 'left'; }
    });
    // sorties : les 11 marchés et leur position, celui qui est calculé en vert
    L[4].y.forEach((y, j) => {
      const q = markets[j], on = j === sel, x = L[4].x + 8;
      c.fillStyle = on ? 'rgba(182,243,106,.2)' : 'rgba(255,255,255,.04)'; c.fillRect(x, y - 9, G.Rw - 14, 18);
      c.strokeStyle = on ? C.green : 'rgba(255,170,70,.35)'; c.strokeRect(x, y - 9, G.Rw - 14, 18);
      c.fillStyle = on ? C.green : C.text; c.font = `${on ? 600 : 400} ${small ? 8.5 : 11}px ui-monospace, monospace`;
      c.fillText(SHORT[q.id] || q.id, x + 5, y);
      c.textAlign = 'right'; c.fillStyle = q.pos > 0.05 ? '#2fd08a' : q.pos < -0.05 ? '#ff5d6c' : C.mut;
      c.fillText((q.pos >= 0 ? '+' : '−') + Math.abs(q.pos).toFixed(2).replace('.', ','), x + G.Rw - 18, y); c.textAlign = 'left';
    });
    // combinaison : réseau affiché, moyenne des 15, arbres, règle
    L[3].y.forEach((y, k) => {
      c.fillStyle = C.text; c.font = `${small ? 7.5 : 10}px ui-monospace, monospace`; c.textAlign = 'center';
      c.fillText(G.outNames[k], L[3].x, y - 13);
      c.fillStyle = C.mut; c.fillText((G.outVals[k] >= 0 ? '+' : '−') + Math.abs(G.outVals[k]).toFixed(k === 3 ? 1 : 3).replace('.', ','), L[3].x, y + 13);
      c.textAlign = 'left';
    });
  }

  // impulsions : parcourent les liens les plus forts, couche après couche (cycle de 2,4 s)
  const parts = [];
  function spawn(now) {
    const ph = ((now - t0) / 2400) % 1, l = Math.min(3, Math.floor(ph * 4));
    const pool = G.edges[l].filter((e) => e.n > (l === 3 ? 0.5 : 0.25));
    for (let k = 0; k < (G.small ? 2 : 4) && pool.length; k++) {
      const e = pool[Math.floor(Math.random() ** 1.5 * pool.length)];
      parts.push({ l, e, t: 0, sp: 0.9 + Math.random() * 0.6 });
    }
  }
  function frame(now) {
    raf = 0;
    if (!visible || !G) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    ctx.drawImage(stat, 0, 0, G.W, G.H);
    const ph = ((now - t0) / 2400) % 1; // phase du cycle : la vague avance d'une couche par quart
    if (!reduce) {
      // fond : poussière d'étoiles qui scintille et dérive lentement
      for (const st of stars) {
        st.x = (st.x + st.s * dt * 0.3) % 1;
        ctx.fillStyle = `rgba(200,210,255,${(0.15 + 0.25 * (0.5 + 0.5 * Math.sin(now / 900 + st.p))).toFixed(3)})`;
        ctx.fillRect(st.x * G.W, st.y * G.H, st.r, st.r);
      }
      // survol d'une entrée : ses liens vers la 1re couche en surbrillance
      if (hover >= 0) {
        ctx.globalCompositeOperation = 'lighter';
        for (const e of G.edges[0]) if (e.i === hover && e.n > 0.03) {
          ctx.strokeStyle = `rgba(182,243,106,${(0.15 + 0.8 * e.n).toFixed(3)})`; ctx.lineWidth = 0.6 + 2 * e.n;
          ctx.beginPath(); ctx.moveTo(G.L[0].x, G.L[0].y[e.i]); ctx.lineTo(G.L[1].x, G.L[1].y[e.j]); ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      spawn(now);
      ctx.globalCompositeOperation = 'lighter';
      for (let k = parts.length - 1; k >= 0; k--) {
        const p = parts[k]; p.t += dt * p.sp * 1.6;
        if (p.t >= 1) {
          const B = G.L[p.l + 1];
          if (rings.length < 60 && Math.random() < (p.l >= 2 ? 1 : 0.3)) rings.push({ x: B.x, y: B.y[p.e.j], t: 0, big: p.l === 3 && p.e.j === sel });
          parts.splice(k, 1); continue;
        }
        const A = G.L[p.l], B = G.L[p.l + 1], x = A.x + (B.x - A.x) * p.t, y = A.y[p.e.i] + (B.y[p.e.j] - A.y[p.e.i]) * p.t;
        const col = p.l === 0 || p.l === 3 ? '255,210,140' : '240,190,255';
        const gr = ctx.createRadialGradient(x, y, 0, x, y, 6); gr.addColorStop(0, `rgba(${col},.95)`); gr.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = gr; ctx.fillRect(x - 6, y - 6, 12, 12);
      }
      // ondes là où les impulsions arrivent
      for (let k = rings.length - 1; k >= 0; k--) {
        const r = rings[k]; r.t += dt * (r.big ? 1.1 : 1.8);
        if (r.t >= 1) { rings.splice(k, 1); continue; }
        ctx.strokeStyle = r.big ? `rgba(182,243,106,${(0.9 * (1 - r.t)).toFixed(3)})` : `rgba(240,200,255,${(0.6 * (1 - r.t)).toFixed(3)})`;
        ctx.lineWidth = r.big ? 2 : 1; ctx.beginPath(); ctx.arc(r.x, r.y, 3 + r.t * (r.big ? 26 : 10), 0, 7); ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      // marché calculé : halo qui pulse
      const y = G.L[4].y[sel], x = G.L[4].x + 8, a = 0.35 + 0.35 * Math.sin(now / 320);
      ctx.shadowColor = C.green; ctx.shadowBlur = 14 * a + 4; ctx.strokeStyle = `rgba(182,243,106,${a.toFixed(3)})`; ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - 10, G.Rw - 12, 20); ctx.shadowBlur = 0;
      // barre de défilement automatique
      root.querySelector('.nn-prog i').style.transform = `scaleX(${auto ? Math.min(1, (now - autoT) / hold) : 0})`;
    }
    // neurones : plus clairs quand ils sont actifs, respiration légère
    G.L.slice(0, 4).forEach((A, l) => {
      const mx = Math.max(1e-9, ...A.a.map(Math.abs));
      // vague d'activation : la couche s'allume quand la vague l'atteint (l/4 du cycle), puis s'éteint doucement
      const dph = (ph - l / 4 + 1) % 1, wave = reduce ? 0 : Math.exp(-dph * 9);
      const br = reduce ? 1 : 0.75 + 0.5 * wave;
      A.y.forEach((y, i) => {
        const v = Math.min(1, Math.abs(A.a[i]) / mx), r = (l === 3 ? 4.5 : G.small ? 2.2 : 3) * (1 + 0.5 * wave * v);
        ctx.beginPath(); ctx.arc(A.x, y, r, 0, 7);
        ctx.fillStyle = `rgba(223,232,255,${Math.min(1, 0.25 + 0.75 * v * br).toFixed(3)})`; ctx.fill();
        if (v > 0.6) { ctx.strokeStyle = `rgba(255,255,255,${(0.5 * v).toFixed(2)})`; ctx.lineWidth = 1; ctx.stroke(); }
      });
    });
    // fondu depuis l'image d'avant (changement de marché ou de réseau)
    if (fadeT < 1) {
      fadeT = Math.min(1, fadeT + dt / 0.45);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1 - fadeT * fadeT; ctx.drawImage(old, 0, 0); ctx.restore();
    }
    if (!reduce) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && visible) raf = requestAnimationFrame(frame); };
  const select = (j) => { hold = 6000; sel = (j + markets.length) % markets.length; parts.length = 0; rings.length = 0; autoT = performance.now(); layout(true); kick(); };

  root.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => { netIdx = (netIdx + Number(b.dataset.n) + data.nets.length) % data.nets.length; parts.length = 0; rings.length = 0; autoT = performance.now(); hold = 20000; layout(true); kick(); }));
  const autoBtn = root.querySelector('.nn-auto');
  const setAuto = (v) => { auto = v; autoT = performance.now(); autoBtn.setAttribute('aria-pressed', String(v)); autoBtn.textContent = v ? '⏸ défilement' : '⏵ défilement'; };
  autoBtn.addEventListener('click', () => setAuto(!auto));
  setAuto(!reduce);
  cv.addEventListener('click', (ev) => { // clic sur un marché à droite : le choisir
    const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    if (x < G.L[4].x) return;
    const j = G.L[4].y.reduce((b, yy, k) => (Math.abs(yy - y) < Math.abs(G.L[4].y[b] - y) ? k : b), 0);
    select(j); hold = 20000; // reste 20 s sur le marché choisi, puis le défilement reprend
  });
  cv.addEventListener('pointermove', (ev) => { // survol d'une entrée à gauche
    if (!G || ev.pointerType === 'touch') return;
    const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
    let h = -1;
    if (x < G.L[0].x + 10) h = G.L[0].y.reduce((b, yy, k) => (Math.abs(yy - y) < Math.abs(G.L[0].y[b] - y) ? k : b), 0);
    if (h >= 0 && Math.abs(G.L[0].y[h] - y) > 12) h = -1;
    if (h !== hover) {
      hover = h;
      cv.title = h >= 0 && h < data.feats.length ? `${(FEAT[data.feats[h]] || [data.feats[h], data.feats[h]])[1]} : ${G.f.inp[h].toFixed(2)}` : '';
    }
  });
  cv.addEventListener('pointerleave', () => { hover = -1; });
  // défilement : marché suivant toutes les 6 s ; tous les 11 marchés, réseau suivant
  const timer = setInterval(() => {
    if (!auto || !visible || document.hidden || performance.now() - autoT < hold) return;
    if (sel === markets.length - 1) netIdx = (netIdx + 1) % data.nets.length;
    select(sel + 1);
  }, 250);
  const fsBtn = root.querySelector('.nn-fs'), card = root.closest('.nn-card');
  fsBtn.addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : card?.requestFullscreen?.()).catch?.(() => {}));
  const onFs = () => { fsBtn.textContent = document.fullscreenElement ? '✕ quitter' : '⛶ plein écran'; layout(); kick(); };
  document.addEventListener('fullscreenchange', onFs);
  addEventListener('resize', onFs);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); });
  io.observe(cv);
  const ro = new ResizeObserver(() => { layout(); kick(); });
  ro.observe(root);
  layout(); kick();
  return () => { document.removeEventListener('fullscreenchange', onFs); removeEventListener('resize', onFs); clearInterval(timer); io.disconnect(); ro.disconnect(); cancelAnimationFrame(raf); };
}
