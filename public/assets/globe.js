// Globe 3D de la carte en direct (canvas, projection orthographique d3-geo, chargée à la demande depuis /vendor/geo).
// Rotation automatique lente, glisser pour tourner (avec inertie), nuit côté opposé au soleil, arcs animés entre les
// places ouvertes, places qui pulsent. Coupé hors écran, onglet caché ou animations réduites (rotation automatique).

const RAD = Math.PI / 180;
let libs = null;
function script(src) {
  return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
}
/** d3-array → d3-geo → topojson-client, puis les contours des pays (Natural Earth 1:110m). */
function loadLibs() {
  libs ??= (async () => {
    if (!window.d3?.geoOrthographic) { await script('/vendor/geo/d3-array.min.js'); await script('/vendor/geo/d3-geo.min.js'); }
    if (!window.topojson) await script('/vendor/geo/topojson-client.min.js');
    const topo = await (await fetch('/data/countries-110m.json')).json();
    const countries = window.topojson.feature(topo, topo.objects.countries).features.filter((f) => f.id !== '010');
    const borders = window.topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b);
    const d3 = window.d3;
    const names = countries.map((f) => ({ name: f.properties?.name || '', c: d3.geoCentroid(f), area: d3.geoArea(f) })).filter((n) => n.name).sort((a, b) => b.area - a.area);
    // Calotte qui contient chaque pays (centre + rayon) : les pays de la face cachée ne sont pas projetés
    const caps = new Map(countries.map((f) => {
      const c = d3.geoCentroid(f); let r = 0;
      const walk = (a) => { if (typeof a[0] === 'number') r = Math.max(r, d3.geoDistance(c, a)); else a.forEach(walk); };
      walk(f.geometry.coordinates); return [f, { c, r }];
    }));
    return { d3, countries, borders, names, caps };
  })();
  return libs;
}

function css(el, name, fb) { return getComputedStyle(el).getPropertyValue(name).trim() || fb; }

/**
 * h : { places: [[id, city, lon, lat]], links: [[a, b]], sun(now) → {dec, lon} en radians / degrés, heat(pct, max),
 *       mapIndex, reduced(), onHover(id|null, x, y), onPick(id, x, y), state() → { items, openSet, pct(id), label(id) } }
 */
export function createGlobe(box, h) {
  let L = null, proj = null, path = null, ctx = null, cv = null, W = 0, H = 0, R = 0, dpr = 1;
  let rot = [-10, -22], vel = [0, 0], drag = null, lastInteract = 0, raf = 0, visible = true, running = false, tween = null, hover = null, sel = null;
  let landPat = null, colors = {};
  let z = 1; const ZMAX = 9; const pointers = new Map(); let pinch = null, lastTap = { t: 0, x: 0, y: 0 };
  const clampZ = (v) => Math.max(1, Math.min(ZMAX, v));
  const grat = { type: 'MultiLineString', coordinates: [] };
  for (let lon = -180; lon < 180; lon += 20) grat.coordinates.push(Array.from({ length: 37 }, (_, i) => [lon, -90 + i * 5]));
  for (let lat = -60; lat <= 60; lat += 20) grat.coordinates.push(Array.from({ length: 73 }, (_, i) => [-180 + i * 5, lat]));

  cv = document.createElement('canvas');
  cv.className = 'lm-canvas';
  cv.setAttribute('role', 'img');
  const base = document.createElement('canvas'); base.className = 'lm-canvas lm-base'; base.setAttribute('aria-hidden', 'true');
  box.append(base, cv);
  ctx = cv.getContext('2d');
  // Fond du globe (halo, océan, terres, nuit) dans un canvas à part : redessiné seulement si la vue change (ou toutes les 2 s)
  const main = ctx, bctx = base.getContext('2d');
  let baseKey = '', lastDraw = 0, lastScroll = 0;

  function readColors() {
    const el = box; baseKey = '';
    colors = { accent: css(el, '--accent', '#b197fc'), up: css(el, '--up', '#2ebd85'), down: css(el, '--down', '#f6465d'), muted: css(el, '--muted', '#7b8795'),
      border: css(el, '--border', '#1c232b'), bg: css(el, '--bg', '#07090c'), hi: css(el, '--hi', '#eef2f6'), cyan: css(el, '--cyan', '#5ee0ff'),
      rgb: css(el, '--l-main-rgb', '177,151,252').replace(/\s+/g, ''), noir: document.documentElement.dataset.larp === 'noir',
      light: document.documentElement.dataset.theme === 'light' };
    // Motif de points pour les terres (style de la carte plate)
    const p = document.createElement('canvas'); p.width = p.height = Math.round(4 * dpr);
    const c = p.getContext('2d'); c.fillStyle = colors.light ? 'rgba(60,72,88,.55)' : 'rgba(150,160,175,.55)';
    c.beginPath(); c.arc(p.width / 2, p.height / 2, 0.85 * dpr, 0, Math.PI * 2); c.fill();
    landPat = ctx.createPattern(p, 'repeat');
    landPat?.setTransform?.(new DOMMatrix().scale(1 / dpr)); // motif en pixels d'écran, pas agrandi par la densité
  }

  const bdpr = () => Math.min(1.5, dpr); // fond un peu moins dense que les textes et les arcs
  function resize() {
    const r = box.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(200, r.width); H = Math.max(220, Math.min(560, r.width < 640 ? r.width * 0.92 : r.width * 0.5));
    cv.style.height = `${H}px`;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    R = Math.min(W, H) / 2 * 0.86;
    if (proj) proj.scale(R * z).translate([W / 2, H / 2]);
    base.style.height = cv.style.height; const bd = bdpr(); base.width = Math.round(W * bd); base.height = Math.round(H * bd); baseKey = '';
    readColors();
  }

  const visibleAt = (lon, lat) => L.d3.geoDistance([lon, lat], [-rot[0], -rot[1]]) < Math.PI / 2 - 0.02;

  function paintBase(now, st) {
    const { d3 } = L, RZ = R * z, view = [-rot[0], -rot[1]], bd = bdpr();
    ctx.setTransform(bd, 0, 0, bd, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2;
    // Halo de l'atmosphère
    const atm = ctx.createRadialGradient(cx, cy, RZ * 0.92, cx, cy, RZ * 1.22);
    atm.addColorStop(0, `${colors.accent}55`); atm.addColorStop(0.45, `${colors.cyan}18`); atm.addColorStop(1, 'transparent');
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, RZ * 1.22, 0, Math.PI * 2); ctx.fill();
    // Océan : dégradé éclairé du côté du soleil
    const s = h.sun(now);
    const sp = proj([s.lon, s.decDeg]);
    const lit = sp && visibleAt(s.lon, s.decDeg) ? sp : [cx - RZ * 0.35, cy - RZ * 0.4];
    const sea = ctx.createRadialGradient(lit[0], lit[1], RZ * 0.05, cx, cy, RZ * 1.05);
    if (colors.light) { sea.addColorStop(0, '#f7f9ff'); sea.addColorStop(1, '#d6deea'); } else if (colors.noir) { sea.addColorStop(0, '#262628'); sea.addColorStop(0.6, '#121213'); sea.addColorStop(1, '#070708'); } else { sea.addColorStop(0, '#1a2134'); sea.addColorStop(0.6, '#0d121c'); sea.addColorStop(1, '#06080c'); }
    ctx.fillStyle = sea; ctx.beginPath(); ctx.arc(cx, cy, RZ, 0, Math.PI * 2); ctx.fill();
    // Grille
    ctx.beginPath(); path(grat); ctx.strokeStyle = colors.light ? 'rgba(60,72,88,.12)' : `rgba(${colors.rgb},.10)`; ctx.lineWidth = 0.6; ctx.stroke();
    // Terres (points) puis pays coloriés selon la variation du jour
    ctx.beginPath(); const near = L.countries.filter((f) => { const c = L.caps.get(f); return d3.geoDistance(c.c, view) < Math.PI / 2 + c.r; }); // pays de la face visible
    for (const f of near) path(f);
    ctx.fillStyle = colors.light ? 'rgba(230,234,240,.9)' : colors.noir ? 'rgba(28,28,30,.95)' : 'rgba(20,26,36,.95)'; ctx.fill();
    ctx.fillStyle = landPat; ctx.fill();
    for (const f of near) {
      const id = h.mapIndex[Number(f.id)]; if (!id) continue;
      const x = st.items.find((y) => y.id === id); if (!x || x.outdated || !Number.isFinite(x.changePct)) continue;
      ctx.beginPath(); path(f); ctx.globalAlpha = colors.light ? 0.4 : 0.5; ctx.fillStyle = h.heat(x.changePct, 2.5); ctx.fill(); ctx.globalAlpha = 1;
    }
    ctx.beginPath(); path(L.borders); ctx.strokeStyle = colors.light ? 'rgba(60,72,88,.25)' : `rgba(${colors.rgb},.18)`; ctx.lineWidth = 0.5; ctx.stroke();
    // Nuit : demi-sphère opposée au soleil, avec crépuscule
    const anti = [s.lon + 180, -s.decDeg];
    for (const [r, a] of [[90, colors.light ? 0.12 : 0.42], [84, colors.light ? 0.06 : 0.18]]) {
      ctx.beginPath(); path(d3.geoCircle().center(anti).radius(r)()); ctx.fillStyle = `rgba(0,0,8,${a})`; ctx.fill();
    }
    // Reflet sur le bord
    const rim = ctx.createRadialGradient(cx, cy, RZ * 0.75, cx, cy, RZ);
    rim.addColorStop(0, 'transparent'); rim.addColorStop(1, colors.light ? 'rgba(110,69,201,.12)' : `rgba(${colors.rgb},.16)`);
    ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(cx, cy, RZ, 0, Math.PI * 2); ctx.fill();
  }

  function draw(now) {
    if (!L || !proj) return;
    const { d3 } = L;
    const st = h.state();
    proj.rotate([rot[0], rot[1], 0]).scale(R * z);
    const cx = W / 2, cy = H / 2;
    const key = `${rot[0].toFixed(3)},${rot[1].toFixed(3)},${z},${Math.floor(now / 2000)}`;
    if (key !== baseKey) {
      baseKey = key; ctx = bctx; path.context(bctx);
      try { paintBase(now, st); } finally { ctx = main; path.context(main); }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // Noms des pays : apparaissent en zoomant (plus on zoome, plus il y en a)
    if (z >= 1.8) {
      const nb = []; const minArea = 0.05 / (z * z);
      ctx.font = `600 ${z > 4 ? 11 : 10}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const n of L.names) {
        if (n.area < minArea) break;
        if (!visibleAt(n.c[0], n.c[1])) continue;
        const [x, y] = proj(n.c); if (x < 0 || x > W || y < 0 || y > H) continue;
        const label = n.name.toUpperCase(); const w = ctx.measureText(label).width + 8;
        const b = [x - w / 2, y - 8, x + w / 2, y + 8];
        if (nb.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
        nb.push(b);
        ctx.globalAlpha = Math.min(0.75, (z - 1.8) * 0.9);
        ctx.fillStyle = colors.light ? 'rgba(40,50,64,1)' : 'rgba(215,215,220,1)'; ctx.fillText(label, x, y);
      }
      ctx.globalAlpha = 1; ctx.textAlign = 'start';
    }
    // Arcs : grands cercles entre places, un éclat circule quand l'une des deux est ouverte
    const pos = Object.fromEntries(h.places.map(([id, , lon, lat]) => [id, [lon, lat]]));
    h.links.forEach(([a, b], i) => {
      const live = st.openSet.has(a) || st.openSet.has(b);
      const ip = d3.geoInterpolate(pos[a], pos[b]);
      const n = 48, pts = [];
      for (let k = 0; k <= n; k++) { const ll = ip(k / n); const lift = 1 + 0.05 * Math.sin((k / n) * Math.PI); pts.push({ ll, lift, vis: L.d3.geoDistance(ll, [-rot[0], -rot[1]]) < Math.PI / 2 - 0.18 }); }
      const xy = (p) => { const q = proj(p.ll); return [cx + (q[0] - cx) * p.lift, cy + (q[1] - cy) * p.lift]; };
      ctx.lineWidth = 1; ctx.strokeStyle = colors.light ? 'rgba(110,69,201,.25)' : `rgba(${colors.rgb},.22)`;
      ctx.beginPath(); let on = false;
      for (const p of pts) { if (!p.vis) { on = false; continue; } const [x, y] = xy(p); if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y); on = true; }
      ctx.stroke();
      if (!live) return;
      const head = ((now / 2600 + i * 0.37) % 1.3) - 0.15;
      for (let k = 1; k <= n; k++) {
        const t0 = (k - 1) / n, d = head - t0;
        if (d < 0 || d > 0.22 || !pts[k].vis || !pts[k - 1].vis) continue;
        const a2 = 1 - d / 0.22;
        const [x0, y0] = xy(pts[k - 1]), [x1, y1] = xy(pts[k]);
        ctx.strokeStyle = `rgba(${colors.light ? '110,69,201' : colors.rgb},${a2})`; ctx.lineWidth = 1 + 1.6 * a2;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
    });
    // Places : point, onde si ouverte ; étiquettes ensuite, sans chevauchement
    ctx.textBaseline = 'middle';
    const labels = [];
    for (const [id, city, lon, lat, , minor] of h.places) {
      if (!visibleAt(lon, lat)) continue;
      const [x, y] = proj([lon, lat]);
      const open = st.openSet.has(id), ch = st.pct(id);
      const col = open ? (ch > 0.05 ? colors.up : ch < -0.05 ? colors.down : colors.accent) : colors.muted;
      if (open && !h.reduced()) {
        const ph = ((now / 2200) + id.length * 0.13) % 1;
        ctx.beginPath(); ctx.arc(x, y, 4 + ph * 14, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.globalAlpha = 1 - ph; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (id === hover || id === sel) { ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = `${colors.accent}40`; ctx.fill(); }
      ctx.beginPath(); ctx.arc(x, y, open ? 4 : 3.2, 0, Math.PI * 2); ctx.fillStyle = col; if (open) { ctx.save(); ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.restore(); ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); } ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = colors.bg; ctx.stroke();
      // Activité du bot sur cette place : losange mauve, éclair qui s'étend après un nouveau trade
      const bt = st.bot?.(id);
      if (bt) {
        ctx.save(); ctx.translate(x, y - 11); ctx.rotate(Math.PI / 4); ctx.fillStyle = colors.accent; ctx.globalAlpha = 0.25; ctx.fillRect(-6, -6, 12, 12); ctx.globalAlpha = 1; ctx.fillRect(-3, -3, 6, 6); ctx.restore();
        const age = Date.now() - bt.flash;
        if (bt.flash && age < 3000) { const k = age / 3000; ctx.beginPath(); ctx.arc(x, y, 6 + k * 40, 0, Math.PI * 2); ctx.strokeStyle = colors.accent; ctx.globalAlpha = 1 - k; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1; }
      }
      // places secondaires : leur nom seulement en zoomant (×1,8), au survol ou si choisies ; les grandes places d'abord
      if (minor && z < 1.8 && id !== sel && id !== hover && !bt) continue;
      labels.push({ id, city, x, y, open, ch, bot: bt?.label || '', rank: (id === sel || id === hover ? 0 : bt ? 1 : (open ? 1 : 2) + (minor ? 2 : 0)) });
    }
    labels.sort((a, b) => a.rank - b.rank);
    const taken = [];
    for (const { id, city, x, y, open, ch, bot } of labels) {
      { // étiquette : ville (claire si ouverte) et variation du jour
        const pc = st.label(id), strong = open || id === hover || id === sel;
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        const w = Math.max(ctx.measureText(city).width, pc ? 46 : 0) + 10;
        const box = [x + 5, y - 12, x + 5 + Math.max(w, bot ? ctx.measureText(bot).width + 10 : 0), y + (bot ? 25 : 13)];
        if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
        taken.push(box);
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.lineWidth = 3; ctx.strokeStyle = colors.bg; ctx.strokeText(city, x + 8, y - 5); ctx.fillStyle = strong ? colors.hi : colors.muted; ctx.fillText(city, x + 8, y - 5);
        if (pc) { ctx.font = '600 10px ui-monospace, Menlo, monospace'; ctx.strokeText(pc, x + 8, y + 7); ctx.fillStyle = ch > 0 ? colors.up : ch < 0 ? colors.down : colors.muted; ctx.fillText(pc, x + 8, y + 7); }
        if (bot) { ctx.font = '700 9.5px Inter, system-ui, sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = colors.bg; ctx.strokeText(bot, x + 8, y + 19); ctx.fillStyle = colors.accent; ctx.fillText(bot, x + 8, y + 19); }
      }
    }
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    const auto = !tween && !drag && !pinch && Math.abs(vel[0]) + Math.abs(vel[1]) <= 0.01;
    // Animation décorative : 12 images/s, en pause pendant le défilement ; pleine vitesse quand on manipule le globe
    if (auto && (now - lastDraw < 79 || now - lastScroll < 160)) { if (visible && !document.hidden) raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(100, now - lastDraw); lastDraw = now;
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / 900), e = 1 - (1 - k) ** 3;
      rot = [tween.from[0] + (tween.to[0] - tween.from[0]) * e, tween.from[1] + (tween.to[1] - tween.from[1]) * e];
      if (tween.toZ) setZ(tween.fromZ * (tween.toZ / tween.fromZ) ** e);
      if (k >= 1) tween = null;
    } else if (!drag) {
      if (Math.abs(vel[0]) + Math.abs(vel[1]) > 0.01) { rot[0] += vel[0]; rot[1] = Math.max(-70, Math.min(70, rot[1] + vel[1])); vel = [vel[0] * 0.94, vel[1] * 0.94]; }
      else if (!h.reduced() && now - lastInteract > 5000 && !sel && z < 1.3) rot[0] += 0.0036 * dt; // rotation lente vers l'est
    }
    draw(now);
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function setZ(v) {
    z = clampZ(v);
    cv.style.touchAction = z > 1.05 ? 'none' : 'pan-y'; // zoomé : le doigt déplace le globe, pas la page
    h.onZoom?.(z);
  }
  /** Zoome vers un point de l'écran (le globe tourne pour l'amener au centre). */
  function zoomAt(x, y, f) {
    const ll = proj.invert([x, y]);
    const to = ll && Number.isFinite(ll[0]) && L.d3.geoDistance(ll, [-rot[0], -rot[1]]) < Math.PI / 2 ? [-ll[0], Math.max(-70, Math.min(70, -ll[1]))] : [...rot];
    while (to[0] - rot[0] > 180) to[0] -= 360;
    while (rot[0] - to[0] > 180) to[0] += 360;
    tween = { t0: performance.now(), from: [...rot], to, fromZ: z, toZ: clampZ(z * f) };
    lastInteract = performance.now(); kick();
  }
  function kick() { if (running && !raf && visible && !document.hidden) raf = requestAnimationFrame(frame); }

  function pickAt(px, py) {
    let best = null, bd = 20;
    for (const [id, , lon, lat] of h.places) {
      if (!visibleAt(lon, lat)) continue;
      const [x, y] = proj([lon, lat]); const d = Math.hypot(x - px, y - py);
      if (d < bd) { bd = d; best = { id, x, y }; }
    }
    return best;
  }
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', (e) => {
    const [x, y] = local(e);
    pointers.set(e.pointerId, [x, y]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      drag = null; tween = null; try { cv.setPointerCapture(e.pointerId); } catch { /* rien */ }
      return;
    }
    drag = { x, y, x0: x, y0: y, t: performance.now(), moved: false, id: e.pointerId };
    vel = [0, 0]; tween = null; lastInteract = performance.now();
  });
  cv.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [x, y]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      setZ(pinch.z0 * d / pinch.d0);
      const k = 90 / (R * z);
      rot = [rot[0] + (m[0] - pinch.m[0]) * k, Math.max(-70, Math.min(70, rot[1] - (m[1] - pinch.m[1]) * k))];
      pinch.m = m; lastInteract = performance.now(); kick();
      return;
    }
    if (drag && drag.id === e.pointerId) {
      const dx = x - drag.x, dy = y - drag.y;
      if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) > 6) { drag.moved = true; try { cv.setPointerCapture(e.pointerId); } catch { /* rien */ } }
      if (drag.moved) {
        const k = 90 / (R * z);
        rot = [rot[0] + dx * k, Math.max(-70, Math.min(70, rot[1] - dy * k))];
        vel = [dx * k * 0.6, -dy * k * 0.6];
        drag.x = x; drag.y = y; lastInteract = performance.now();
        kick();
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const p = pickAt(x, y);
      const id = p?.id || null;
      cv.style.cursor = id ? 'pointer' : 'grab';
      if (id !== hover) { hover = id; h.onHover(id, p?.x, p?.y); kick(); }
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) { pinch = null; drag = null; } return; }
    if (!drag || drag.id !== e.pointerId) return;
    const was = drag; drag = null; lastInteract = performance.now();
    if (!was.moved && e.type === 'pointerup') {
      const [x, y] = local(e);
      const p = pickAt(x, y);
      const now = performance.now(), dbl = now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30;
      lastTap = { t: now, x, y };
      if (p) { h.onPick(p.id, p.x, p.y); } else if (dbl) { zoomAt(x, y, 2); lastTap.t = 0; } else { sel = null; h.onPick(null); }
    }
    kick();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) { h.onWheelHint?.(); return; } // la molette seule fait défiler la page
    e.preventDefault();
    setZ(z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)));
    tween = null; lastInteract = performance.now(); kick();
  }, { passive: false });
  cv.addEventListener('dblclick', (e) => { const [x, y] = local(e); if (!pickAt(x, y)) zoomAt(x, y, 2); });
  cv.addEventListener('pointerleave', () => { if (hover) { hover = null; h.onHover(null); } });

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { visible = es.some((x) => x.isIntersecting); kick(); }) : null;
  io?.observe(cv);
  const onVis = () => kick();
  document.addEventListener('visibilitychange', onVis);
  const onScroll = () => { lastScroll = performance.now(); };
  window.addEventListener('scroll', onScroll, { passive: true });
  const ro = 'ResizeObserver' in window ? new ResizeObserver(() => { resize(); kick(); }) : null;
  ro?.observe(box);
  const themeObs = new MutationObserver(() => { readColors(); kick(); });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-larp'] });

  return {
    async start() {
      running = true;
      if (!L) {
        try { L = await loadLibs(); } catch { box.classList.add('lm-globe-na'); return false; }
        proj = L.d3.geoOrthographic().clipAngle(90).precision(0);
        path = L.d3.geoPath(proj, ctx);
        resize();
      }
      kick();
      return true;
    },
    stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    /** Tourne le globe pour centrer une place (et la garde choisie). */
    focus(id) {
      const p = h.places.find((x) => x[0] === id);
      sel = id;
      if (!p) return;
      let to0 = -p[2];
      while (to0 - rot[0] > 180) to0 -= 360;
      while (rot[0] - to0 > 180) to0 += 360;
      tween = { t0: performance.now(), from: [...rot], to: [to0, Math.max(-60, Math.min(60, -p[3]))], fromZ: z, toZ: Math.max(z, 1.6) };
      lastInteract = performance.now();
      kick();
    },
    clear() { sel = null; kick(); },
    zoomBy(f) { if (proj) zoomAt(W / 2, H / 2, f); },
    resetZoom() { tween = { t0: performance.now(), from: [...rot], to: [...rot], fromZ: z, toZ: 1 }; sel = null; kick(); },
    get zoom() { return z; },
    /** Position actuelle d'une place à l'écran (pour l'infobulle). */
    where(id) { const p = h.places.find((x) => x[0] === id); if (!p || !proj || !visibleAt(p[2], p[3])) return null; const [x, y] = proj([p[2], p[3]]); return { x, y }; },
    redraw() { kick(); },
  };
}
