// Thème « LARP » (thème sombre seulement) : paillettes roses qui flotte en fond, étincelles sur la marque,
// reflet doré qui balaie les cartes. Purement décoratif : rien n'est envoyé, rien n'est stocké.
// Coupé si l'appareil demande moins d'animations (prefers-reduced-motion) ou si l'onglet est caché.
(function () {
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var root = document.documentElement;
  var dark = function () { return root.dataset.theme === 'dark'; };

  // ---- Poussière d'or (canvas plein écran, derrière le contenu) ----
  var cv = document.createElement('canvas');
  cv.className = 'larp-dust';
  cv.setAttribute('aria-hidden', 'true');
  var ctx = cv.getContext('2d');
  var W = 0, H = 0, dpr = 1, parts = [], raf = 0;
  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.round(Math.min(90, (W * H) / 16000));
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
  function frame() {
    raf = 0;
    if (!dark() || document.hidden) return;
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y -= p.vy; p.x += p.vx; p.tw += p.ts;
      if (p.y < -10) parts[i] = p = spawn(false);
      var a = p.a * (0.55 + 0.45 * Math.sin(p.tw));
      var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
      g.addColorStop(0, 'rgba(255,200,230,' + a + ')');
      g.addColorStop(0.4, 'rgba(255,79,163,' + a * 0.5 + ')');
      g.addColorStop(1, 'rgba(255,79,163,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, Math.PI * 2); ctx.fill();
    }
    raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && dark() && !document.hidden && !reduce) raf = requestAnimationFrame(frame); if (!dark()) ctx.clearRect(0, 0, W, H); }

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

  function start() {
    document.body.prepend(cv);
    size(); kick();
    window.addEventListener('resize', function () { size(); kick(); });
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('marches-theme', kick);
    if (!reduce) { setInterval(sparkle, 900); setInterval(sweep, 4200); }
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
