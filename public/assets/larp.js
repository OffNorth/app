// Thème « LARP » (thème sombre seulement) : paillettes qui flottent en fond, étincelles sur la marque, reflet qui balaie
// les cartes, écran d'intro « Private desk », choix de la couleur (noir, rose, or, violet), confettis et son « cha-ching »
// quand le bot prend un objectif, réussit une évaluation ou touche un retrait (comptes simulés).
// Purement décoratif : rien n'est envoyé ; seuls la couleur et le son choisis sont gardés sur l'appareil.
// Animations coupées si l'appareil demande moins d'animations (prefers-reduced-motion) ou si l'onglet est caché.
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  var dark = function () { return root.dataset.theme === 'dark'; };
  var get = function (k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  var put = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } };
  var COLORS = ['noir', 'rose', 'gold', 'violet'];
  var NAMES = { fr: { noir: 'Noir', rose: 'Rose', gold: 'Or', violet: 'Violet', color: 'Couleur', sound: 'Son des gains', on: 'activé', off: 'coupé', title: 'Style larp' },
    en: { noir: 'Black', rose: 'Pink', gold: 'Gold', violet: 'Violet', color: 'Colour', sound: 'Win sound', on: 'on', off: 'off', title: 'Larp style' },
    zh: { noir: '黑色', rose: '粉色', gold: '金色', violet: '紫色', color: '颜色', sound: '盈利音效', on: '开', off: '关', title: '风格' } };
  var L = function () { var l = (root.lang || 'fr').slice(0, 2); return NAMES[l] || NAMES.fr; };
  var rgb = '166,166,171';
  function readRgb() { var v = getComputedStyle(root).getPropertyValue('--l-main-rgb').trim(); if (v) rgb = v.replace(/\s+/g, ''); }

  // ---- Paillettes (canvas plein écran, derrière le contenu) ----
  var cv = document.createElement('canvas');
  cv.className = 'larp-dust';
  cv.setAttribute('aria-hidden', 'true');
  var ctx = cv.getContext('2d');
  var W = 0, H = 0, dpr = 1, parts = [], raf = 0;
  function size() {
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.round(Math.min(50, (W * H) / 16000));
    parts = [];
    for (var i = 0; i < n; i++) parts.push(spawn(true));
  }
  function spawn(any) {
    return {
      x: Math.random() * W, y: any ? Math.random() * H : H + 10,
      r: 0.4 + Math.random() * 1.8, vy: 0.08 + Math.random() * 0.32, vx: (Math.random() - 0.5) * 0.12,
      a: 0.15 + Math.random() * 0.55, tw: Math.random() * Math.PI * 2, ts: 0.01 + Math.random() * 0.03,
    };
  }
  // Un seul grain dessiné d'avance puis recopié ; 20 images/s suffisent, en pause pendant le défilement
  var grain = null, grainRgb = '', last = 0, scrolled = 0;
  function makeGrain() {
    grain = document.createElement('canvas'); grain.width = grain.height = 32; grainRgb = rgb;
    var c = grain.getContext('2d'), g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(' + rgb + ',.5)'); g.addColorStop(1, 'rgba(' + rgb + ',0)');
    c.fillStyle = g; c.fillRect(0, 0, 32, 32);
  }
  function frame(now) {
    raf = 0;
    if (!dark() || document.hidden) return;
    raf = requestAnimationFrame(frame);
    if (now - last < 49 || now - scrolled < 160) return;
    var k = Math.min(6, (now - last) / 16.7); last = now;
    if (!grain || grainRgb !== rgb) makeGrain();
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y -= p.vy * k; p.x += p.vx * k; p.tw += p.ts * k;
      if (p.y < -10) parts[i] = p = spawn(false);
      ctx.globalAlpha = p.a * (0.55 + 0.45 * Math.sin(p.tw));
      ctx.drawImage(grain, p.x - p.r * 4, p.y - p.r * 4, p.r * 8, p.r * 8);
    }
    ctx.globalAlpha = 1;
  }
  function kick() { readRgb(); if (!raf && dark() && !document.hidden && !reduce) raf = requestAnimationFrame(frame); if (!dark()) ctx.clearRect(0, 0, W, H); }

  // ---- Étincelles sur la marque ----
  function sparkle() {
    var h = document.querySelector('.brand h1');
    if (!h || !dark() || document.hidden) return;
    var s = document.createElement('i');
    s.className = 'larp-spark';
    s.style.left = Math.round(Math.random() * 100) + '%';
    s.style.top = Math.round(10 + Math.random() * 70) + '%';
    h.appendChild(s);
    setTimeout(function () { s.remove(); }, 1400);
  }

  // ---- Reflet qui balaie une carte au hasard de temps en temps ----
  function sweep() {
    if (!dark() || document.hidden) return;
    var cards = document.querySelectorAll('.view:not([hidden]) :is(.home .card, .paper .card, .stat, .movers)');
    if (!cards.length) return;
    var c = cards[Math.floor(Math.random() * cards.length)];
    c.classList.remove('larp-sweep'); void c.offsetWidth; c.classList.add('larp-sweep');
    setTimeout(function () { c.classList.remove('larp-sweep'); }, 1600);
  }

  // ---- Écran d'intro « Private desk » (une fois par session, 1,2 s) ----
  function intro() {
    if (!dark() || reduce) return;
    try { if (sessionStorage.getItem('marches:intro')) return; sessionStorage.setItem('marches:intro', '1'); } catch (e) { return; }
    var d = document.createElement('div');
    d.className = 'larp-intro';
    d.setAttribute('aria-hidden', 'true');
    d.innerHTML = '<div class="larp-intro-c"><b>MARKETS</b><span>PRIVATE DESK</span><i></i></div>';
    document.body.appendChild(d);
    setTimeout(function () { d.classList.add('out'); }, 1150);
    setTimeout(function () { d.remove(); }, 1800);
    d.addEventListener('click', function () { d.remove(); });
  }

  // ---- Choix de la couleur et du son (bouton 💎 dans l'en-tête) ----
  function setColor(c) {
    if (c === 'rose') delete root.dataset.larp; else root.dataset.larp = c;
    put('marches:color', c); readRgb();
    window.dispatchEvent(new CustomEvent('marches-theme', { detail: { color: c } })); // graphiques et globe recolorés
  }
  function soundOn() { return get('marches:larpSound', true) !== false; }
  function menu(btn) {
    var old = document.querySelector('.larp-menu'); if (old) { old.remove(); return; }
    var n = L(), cur = get('marches:color', 'noir');
    var m = document.createElement('div');
    m.className = 'larp-menu'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', n.title);
    m.innerHTML = '<p>' + n.color + '</p><div class="larp-sw">' + COLORS.map(function (c) {
      return '<button type="button" data-c="' + c + '" class="lc-' + c + '" aria-pressed="' + (c === cur) + '">' + n[c] + '</button>';
    }).join('') + '</div><label class="larp-snd"><input type="checkbox" ' + (soundOn() ? 'checked' : '') + '> ' + n.sound + '</label>';
    document.body.appendChild(m);
    var r = btn.getBoundingClientRect();
    m.style.top = Math.round(r.bottom + 8) + 'px';
    m.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    m.addEventListener('click', function (e) {
      var b = e.target.closest('[data-c]'); if (!b) return;
      setColor(b.dataset.c);
      m.querySelectorAll('[data-c]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    });
    m.querySelector('input').addEventListener('change', function (e) { put('marches:larpSound', e.target.checked); if (e.target.checked) chaching(); });
    setTimeout(function () {
      document.addEventListener('click', function off(e) { if (!m.contains(e.target) && e.target !== btn) { m.remove(); document.removeEventListener('click', off); } });
    });
  }
  function addButton() {
    var anchor = document.getElementById('theme-btn');
    if (!anchor || document.getElementById('larp-btn')) return;
    var b = document.createElement('button');
    b.id = 'larp-btn'; b.type = 'button'; b.className = 'icon-btn larp-btn'; b.textContent = '💎';
    b.setAttribute('aria-label', L().title);
    b.addEventListener('click', function () { menu(b); });
    anchor.parentNode.insertBefore(b, anchor);
  }

  // ---- Son « cha-ching » (synthétisé, aucun fichier) ----
  var ac = null;
  function chaching(big) {
    if (!soundOn()) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var t0 = ac.currentTime;
      var notes = big ? [1318.5, 1568, 2093, 2637] : [1568, 2093];
      notes.forEach(function (f, i) {
        var o = ac.createOscillator(), g = ac.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        var s = t0 + i * 0.09;
        g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.18, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.5);
        o.connect(g); g.connect(ac.destination); o.start(s); o.stop(s + 0.55);
      });
      // petit bruit métallique de caisse enregistreuse
      var len = Math.floor(ac.sampleRate * 0.08), buf = ac.createBuffer(1, len, ac.sampleRate), ch = buf.getChannelData(0);
      for (var k = 0; k < len; k++) ch[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / len, 3);
      var src = ac.createBufferSource(), hp = ac.createBiquadFilter(), gn = ac.createGain();
      src.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 3000; gn.gain.value = 0.25;
      src.connect(hp); hp.connect(gn); gn.connect(ac.destination); src.start(t0);
    } catch (e) { /* son indisponible */ }
  }

  // ---- Confettis (canvas temporaire au-dessus de la page) ----
  function confetti(n) {
    if (reduce) return;
    var c = document.createElement('canvas'), x = c.getContext('2d');
    c.className = 'larp-confetti'; c.setAttribute('aria-hidden', 'true');
    var w = window.innerWidth, h = window.innerHeight, r = Math.min(2, window.devicePixelRatio || 1);
    c.width = w * r; c.height = h * r; x.setTransform(r, 0, 0, r, 0, 0);
    document.body.appendChild(c);
    var css = getComputedStyle(root);
    var cols = ['--l-main', '--l-light', '--l-pale', '--l-mid'].map(function (k) { return css.getPropertyValue(k).trim() || '#ff4fa3'; }).concat(['#2ee59d', '#ffffff']);
    var ps = [];
    for (var i = 0; i < n; i++) {
      var left = i % 2 === 0;
      ps.push({ x: left ? -10 : w + 10, y: h * (0.55 + Math.random() * 0.3), vx: (left ? 1 : -1) * (6 + Math.random() * 9), vy: -(9 + Math.random() * 11),
        s: 5 + Math.random() * 7, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[i % cols.length], shape: i % 3 });
    }
    var t = 0;
    (function step() {
      t++; x.clearRect(0, 0, w, h);
      ps.forEach(function (p) {
        p.vy += 0.32; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.c;
        if (p.shape === 0) x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        else if (p.shape === 1) { x.beginPath(); x.arc(0, 0, p.s / 3, 0, Math.PI * 2); x.fill(); }
        else { x.beginPath(); x.moveTo(0, -p.s / 2); x.lineTo(p.s / 3, 0); x.lineTo(0, p.s / 2); x.lineTo(-p.s / 3, 0); x.closePath(); x.fill(); }
        x.restore();
      });
      if (t < 200) requestAnimationFrame(step); else c.remove();
    })();
  }
  var lastCel = 0;
  function celebrate(kind) {
    if (!dark() || document.hidden) return;
    var now = Date.now(); if (now - lastCel < 4000) return; lastCel = now;
    var big = kind === 'pass' || kind === 'payout';
    chaching(big);
    confetti(big ? 220 : 90);
  }
  window.marchesLarp = { celebrate: celebrate, setColor: setColor };

  function start() {
    document.body.prepend(cv);
    size(); kick(); intro(); addButton();
    window.addEventListener('resize', function () { size(); kick(); });
    window.addEventListener('scroll', function () { scrolled = performance.now(); }, { passive: true });
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('marches-theme', kick);
    if (!reduce) { setInterval(sparkle, 2500); setInterval(sweep, 6000); }
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
