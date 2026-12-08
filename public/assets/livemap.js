// Carte du monde en direct (onglet « En bref ») : places boursières ouvertes / fermées, jour et nuit, variation du jour
// de l'indice principal de chaque pays, liaisons animées entre les grandes places. SVG pur, aucune dépendance.
// Projection Equal Earth, calée sur les points de public/data/world.json (même projection que la carte des indices).

import { createGlobe } from './globe.js';

const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
const RAD = Math.PI / 180;
function eqRaw(lon, lat) {
  const l = Math.asin(M * Math.sin(lat * RAD)), l2 = l * l, l6 = l2 * l2 * l2;
  return [(lon * RAD * Math.cos(l)) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2))), l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2))];
}
// Calage (échelle et décalage) sur deux points connus de world.json : Hong Kong et Singapour
function makeProj(dots) {
  const a = eqRaw(114.17, 22.32), b = eqRaw(103.82, 1.35);
  const [ax, ay] = dots['344'], [bx, by] = dots['702'];
  const k = (ay - by) / (b[1] - a[1]);
  const tx = ax - k * a[0], ty = ay + k * a[1];
  return (lon, lat) => { const [x, y] = eqRaw(lon, lat); return [tx + k * x, ty - k * y]; };
}

// Grandes places : [indice, ville, longitude, latitude, position de l'étiquette]
export const PLACES = [
  ['spx', 'New York', -74.01, 40.71, 'br'], ['tsx', 'Toronto', -79.38, 43.65, 'tl'], ['ipc', 'Mexico', -99.13, 19.43, 'l'], ['ibov', 'São Paulo', -46.63, -23.55, 'r'],
  ['ftse', 'London', -0.13, 51.51, 'tl'], ['cac', 'Paris', 2.35, 48.86, 'bl'], ['dax', 'Frankfurt', 8.68, 50.11, 'tr'], ['smi', 'Zurich', 8.54, 47.37, 'br'],
  ['jse40', 'Johannesburg', 28.05, -26.2, 'r'], ['tasi', 'Riyadh', 46.68, 24.71, 'r'], ['nifty', 'Mumbai', 72.88, 19.08, 'l'],
  ['sse', 'Shanghai', 121.47, 31.23, 'r'], ['hsi', 'Hong Kong', 114.17, 22.32, 'b'], ['n225', 'Tokyo', 139.69, 35.68, 'r'], ['kospi', 'Seoul', 126.98, 37.57, 't'],
  ['sti', 'Singapore', 103.82, 1.35, 'l'], ['asx200', 'Sydney', 151.21, -33.87, 'r'],
  // Autres places (nom affiché en zoomant, au survol ou au toucher : 6e valeur = place secondaire)
  ['ibex', 'Madrid', -3.70, 40.42, 'bl', 1], ['ftsemib', 'Milan', 9.19, 45.46, 'b', 1], ['aex', 'Amsterdam', 4.90, 52.37, 't', 1], ['bel20', 'Brussels', 4.35, 50.85, 'l', 1],
  ['psi', 'Lisbon', -9.14, 38.72, 'l', 1], ['atx', 'Vienna', 16.37, 48.21, 'r', 1], ['omx', 'Stockholm', 18.07, 59.33, 'r', 1], ['osebx', 'Oslo', 10.75, 59.91, 'tl', 1],
  ['wig20', 'Warsaw', 21.01, 52.23, 'r', 1], ['xu100', 'Istanbul', 28.98, 41.01, 'r', 1], ['ta125', 'Tel Aviv', 34.78, 32.08, 'l', 1], ['egx30', 'Cairo', 31.24, 30.04, 'b', 1],
  ['merval', 'Buenos Aires', -58.38, -34.60, 'l', 1], ['taiex', 'Taipei', 121.56, 25.03, 'r', 1], ['jkse', 'Jakarta', 106.85, -6.21, 'b', 1],
  ['klci', 'Kuala Lumpur', 101.69, 3.14, 'tl', 1], ['set', 'Bangkok', 100.50, 13.76, 'l', 1], ['nz50', 'Wellington', 174.78, -41.29, 'r', 1], ['szse', 'Shenzhen', 114.06, 22.54, 'l', 1],
];
// Liaisons dessinées entre les places (le flux s'allume quand les deux sont ouvertes)
const LINKS = [['spx', 'ftse'], ['ftse', 'dax'], ['spx', 'ibov'], ['spx', 'tsx'], ['ftse', 'nifty'], ['nifty', 'hsi'], ['hsi', 'n225'], ['n225', 'asx200'],
  ['dax', 'tasi'], ['tasi', 'nifty'], ['hsi', 'sti'], ['sti', 'asx200'], ['ftse', 'jse40'], ['spx', 'n225']];

/** Position du soleil (déclinaison, longitude du point subsolaire), précision suffisante pour la ligne jour / nuit. */
function sun(now) {
  const d = now / 86400000 - 10957.5; // jours depuis J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let lon = (ra / RAD - gmst * 15) % 360;
  if (lon < -180) lon += 360; if (lon > 180) lon -= 360;
  return { dec, lon };
}

// Marché du bot → place boursière où il s'affiche
const BOT_PLACE = { nas100: 'spx', spx: 'spx', dow: 'spx', russell: 'spx', nasx: 'spx', googl: 'spx', pltr: 'spx', lly: 'spx', ba: 'spx', tlt: 'spx', tsla: 'spx', ung: 'spx',
  gold: 'ftse', silver: 'ftse', eurusd: 'dax' };

export function createLiveMap(h) {
  // h : { t, esc, fmtLevel, fmtPct, indexName, country, marketClock, cdHTML, onOpen(item), reduced() }
  let world = null, loading = false, root = null, proj = null, items = [], tip = null, timer = null, sel = null;
  let globe = null, openSet = new Set();
  // Activité du bot : { place: { pos, trades } } ; éclair (heure) quand un nouveau trade s'ouvre ou se ferme
  let botAct = {}, botSeen = null, botTimer = null; const flash = {};
  async function loadBot() {
    if (!root?.isConnected || document.hidden) return;
    let d = null;
    try { const r = await fetch('/api/bot', { cache: 'no-store' }); d = r.ok ? (await r.json())?.data : null; } catch { /* plus tard */ }
    if (!d?.accounts) return;
    const t0 = (() => { const x = new Date(); x.setHours(0, 0, 0, 0); return x.getTime() / 1000; })();
    const act = {}, keys = new Set(), seenPos = new Set(), seenTr = new Set();
    for (const a of d.accounts) {
      for (const p of a.open || []) {
        const k = `o|${p.market}|${p.sid}|${Math.round((p.entryT || 0) / 60)}`; keys.add(k);
        const pl = BOT_PLACE[p.market]; if (!pl || seenPos.has(k)) continue; seenPos.add(k);
        (act[pl] ||= { pos: 0, trades: 0 }).pos++;
      }
      for (const x of a.closed || []) {
        if (x.exitT < t0) continue;
        const k = `c|${x.market}|${x.sid}|${Math.round(x.entryT / 60)}`; keys.add(k);
        const pl = BOT_PLACE[x.market]; if (!pl || seenTr.has(k)) continue; seenTr.add(k);
        (act[pl] ||= { pos: 0, trades: 0 }).trades++;
      }
    }
    if (botSeen) for (const k of keys) if (!botSeen.has(k)) { const pl = BOT_PLACE[k.split('|')[1]]; if (pl) flash[pl] = Date.now(); }
    botSeen = keys; botAct = act;
    paint();
  }
  const uid = Math.random().toString(36).slice(2, 7); // identifiants SVG propres à chaque carte (accueil, indices)
  const MODE_KEY = h.modeKey || 'marches:mapMode';
  let mode = (() => { try { return localStorage.getItem(MODE_KEY) || h.defaultMode || 'globe'; } catch { return h.defaultMode || 'globe'; } })();

  function load() {
    if (world || loading) return;
    loading = true;
    fetch('/data/world.json').then((r) => (r.ok ? r.json() : null)).then((d) => { world = d; })
      .catch(() => { world = null; }).finally(() => { loading = false; if (root?.isConnected && world) build(); });
  }

  function nightPath(now) {
    const { dec, lon } = sun(now);
    const tanD = Math.tan(Math.abs(dec) < 0.001 ? 0.001 : dec);
    const pts = [];
    for (let x = -180; x <= 180; x += 3) pts.push([x, Math.atan(-Math.cos((x - lon) * RAD) / tanD) / RAD]);
    const pole = dec > 0 ? -90 : 90; // côté nuit : pôle opposé au soleil
    const ring = [...pts, [180, pole], [-180, pole]];
    return `M${ring.map(([a, b]) => proj(a, b).map((v) => v.toFixed(1)).join(',')).join('L')}Z`;
  }

  function arc(p, q) {
    const [x1, y1] = p, [x2, y2] = q;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy), bend = Math.min(90, len * 0.28);
    return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${(mx + (dy / len) * bend * 0.15).toFixed(1)},${(my - bend).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }

  function build() {
    if (!root || !world) return;
    proj = makeProj(world.dots);
    const W = world.w, H = world.h;
    const pos = Object.fromEntries(PLACES.map(([id, , lon, lat]) => [id, proj(lon, lat)]));
    const grat = [];
    for (let lon = -150; lon <= 150; lon += 30) { const p = []; for (let lat = -80; lat <= 80; lat += 5) p.push(proj(lon, lat)); grat.push(`M${p.map((v) => v.map((n) => n.toFixed(1)).join(',')).join('L')}`); }
    for (let lat = -60; lat <= 60; lat += 30) { const p = []; for (let lon = -180; lon <= 180; lon += 5) p.push(proj(lon, lat)); grat.push(`M${p.map((v) => v.map((n) => n.toFixed(1)).join(',')).join('L')}`); }
    const land = world.countries.map((c) => `<path d="${c.d}" data-cid="${c.id}"/>`).join('');
    const links = LINKS.map(([a, b], i) => `<path class="lm-link" data-a="${a}" data-b="${b}" d="${arc(pos[a], pos[b])}" style="--i:${i}"/>`).join('');
    const places = PLACES.map(([id, city, , , lp, minor], i) => {
      const [x, y] = pos[id];
      return `<g class="lm-place lp-${lp}${minor ? ' minor' : ''}" data-ix="${id}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})" style="--i:${i}" tabindex="0" role="button">
        <circle class="lm-halo" r="14"/><circle class="lm-ring" r="5"/><circle class="lm-dot" r="3.6"/>
        <text class="lm-city">${h.esc(city)}</text><text class="lm-pct"></text></g>`;
    }).join('');
    root.innerHTML = `
      <div class="lm-head">
        <div><h2>${h.t('lm.title')}</h2><p class="lm-sub"><span class="lm-live"></span><span id="lm-open"></span></p></div>
        <div class="lm-side"><div class="lm-mode" role="group" aria-label="${h.esc(h.t('lm.view'))}">
          <button type="button" data-lm-mode="globe" aria-pressed="${mode === 'globe'}">◍ ${h.t('lm.globe')}</button><button type="button" data-lm-mode="flat" aria-pressed="${mode === 'flat'}">▭ ${h.t('lm.flat')}</button></div>
          <div class="lm-clocks" id="lm-clocks"></div></div>
      </div>
      <div class="lm-stage" data-mode="${mode}">
        <div class="lm-globe" id="lm-globe"></div>
        <svg class="lm-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="${h.esc(h.t('lm.title'))}">
          <defs>
            <pattern id="lm-dots-${uid}" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="1.05" class="lm-pat"/></pattern>
            <radialGradient id="lm-glow-${uid}"><stop offset="0" stop-color="var(--accent)" stop-opacity=".55"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></radialGradient>
            <linearGradient id="lm-flow-${uid}" x1="0" x2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity="0"/><stop offset=".5" stop-color="var(--accent)"/><stop offset="1" stop-color="#5ee0ff" stop-opacity=".2"/></linearGradient>
            <filter id="lm-blur-${uid}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="6"/></filter>
          </defs>
          <path class="lm-grat" d="${grat.join('')}"/>
          <g class="lm-land" style="--dots:url(#lm-dots-${uid})">${land}</g>
          <g class="lm-heat" id="lm-heat"></g>
          <path class="lm-night" id="lm-night" filter="url(#lm-blur-${uid})"/>
          <g class="lm-sun" id="lm-sun"><circle r="26" fill="url(#lm-glow-${uid})"/><circle r="4" class="lm-sun-core"/></g>
          <g class="lm-names" id="lm-names"></g>
          <g class="lm-links" style="--flow:url(#lm-flow-${uid})">${links}</g>
          <g class="lm-places">${places}</g>
        </svg>
        <div class="lm-tip" id="lm-tip" hidden></div>
        <div class="lm-zoom" role="group" aria-label="${h.esc(h.t('lm.zoom'))}">
          <button type="button" data-z="in" aria-label="${h.esc(h.t('lm.zoomIn'))}">+</button><button type="button" data-z="out" aria-label="${h.esc(h.t('lm.zoomOut'))}">−</button><button type="button" data-z="reset" aria-label="${h.esc(h.t('lm.zoomReset'))}">⟲</button>
          <span class="lm-zl" aria-live="polite"></span></div>
        <div class="lm-whint" hidden>${h.esc(h.t('lm.wheel'))}</div>
      </div>
      <p class="lm-legend"><span><i class="lm-k open"></i>${h.t('lm.open')}</span><span><i class="lm-k closed"></i>${h.t('lm.closed')}</span><span><i class="lm-k night"></i>${h.t('lm.night')}</span><span class="lm-hint">${h.t('lm.hint')}</span></p>`;
    tip = root.querySelector('#lm-tip');
    const svg = root.querySelector('svg');
    const stage = root.querySelector('.lm-stage');
    // Infobulle d'une place, placée près d'un rectangle à l'écran (point de la carte plate ou du globe)
    const showAt = (id, r, sticky) => {
      const x = items.find((y) => y.id === id);
      if (!x) return;
      sel = sticky ? id : sel;
      const c = h.marketClock(x);
      const open = c?.kind === 'close';
      tip.innerHTML = `<b>${h.esc(h.indexName(x))}</b><small>${h.esc(h.country(x.country))} · ${h.esc(PLACES.find((p) => p[0] === id)[1])}</small>
        <span class="lm-tip-v">${x.outdated ? '—' : h.fmtLevel(x.price)} <em class="${x.changePct > 0 ? 'up' : x.changePct < 0 ? 'down' : ''}">${x.outdated ? '' : h.fmtPct(x.changePct)}</em></span>
        <span class="lm-tip-s ${open ? 'open' : ''}">${open ? h.t('lm.open') : h.t('lm.closed')} ${c ? h.cdHTML(c, 'cd lm-cd') : ''}</span>
        <button type="button" class="lm-tip-go" data-go-ix="${h.esc(id)}">${h.t('lm.chart')} →</button>`;
      tip.hidden = false;
      const s = stage.getBoundingClientRect();
      const left = Math.min(Math.max(8 + stage.scrollLeft, r.left - s.left + stage.scrollLeft + r.width / 2 - 95), stage.scrollLeft + s.width - 198);
      const top = r.top - s.top > s.height / 2 ? r.top - s.top - tip.offsetHeight - 12 : r.bottom - s.top + 12;
      tip.style.left = `${left}px`; tip.style.top = `${Math.max(4, top)}px`;
    };
    // ---------- Zoom (carte plate : cadre SVG ; globe : échelle de la projection) ----------
    const zl = root.querySelector('.lm-zl'), whint = root.querySelector('.lm-whint');
    const showZ = (k) => { zl.textContent = k > 1.02 ? `×${k.toFixed(1)}` : ''; root.classList.toggle('zoomed', k > 1.02); };
    let hintTimer = 0;
    const wheelHint = () => { whint.hidden = false; clearTimeout(hintTimer); hintTimer = setTimeout(() => { whint.hidden = true; }, 1400); };
    const fz = { k: 1, cx: W / 2, cy: H / 2 };
    const placeG = [...root.querySelectorAll('.lm-place')];
    const applyFlat = () => {
      fz.k = Math.max(1, Math.min(8, fz.k));
      const vw = W / fz.k, vh = H / fz.k;
      fz.cx = Math.max(vw / 2, Math.min(W - vw / 2, fz.cx)); fz.cy = Math.max(vh / 2, Math.min(H - vh / 2, fz.cy));
      svg.setAttribute('viewBox', `${(fz.cx - vw / 2).toFixed(2)} ${(fz.cy - vh / 2).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
      for (const g of placeG) { const [x, y] = pos[g.dataset.ix]; g.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${(1 / fz.k).toFixed(4)})`); }
      svg.style.touchAction = fz.k > 1.02 ? 'none' : '';
      // Points des terres et noms des pays à taille fixe à l'écran
      root.querySelector(`#lm-dots-${uid}`)?.setAttribute('patternTransform', `scale(${(1 / fz.k).toFixed(4)})`);
      flatNames();
      stage.classList.toggle('flat-zoomed', fz.k > 1.02);
      svg.classList.toggle('z2', fz.k >= 2);
      showZ(fz.k); tip.hidden = true; if (!sel) root.querySelectorAll('.lm-place.on').forEach((n) => n.classList.remove('on'));
    };
    let nameData = null;
    function flatNames() {
      const g = root.querySelector('#lm-names'); if (!g) return;
      if (fz.k < 1.8) { g.innerHTML = ''; return; }
      if (!nameData) {
        const paths = [...root.querySelectorAll('.lm-land path')];
        // Pays aux territoires lointains : nom placé sur la partie principale
        const AT = { 250: [2.5, 46.6], 840: [-98, 39], 578: [9, 61.5], 643: [95, 62], 124: [-100, 57], 554: [172.5, -42], 360: [114, -1], 152: [-71, -33], 826: [-1.8, 52.8], 528: [5.6, 52.2], 208: [9.3, 56], 724: [-3.7, 40.3], 620: [-8, 39.6] };
        nameData = world.countries.map((c, i) => {
          const b = paths[i]?.getBBox(); if (!b || !c.name) return null;
          const at = AT[Number(c.id)] ? proj(...AT[Number(c.id)]) : [b.x + b.width / 2, b.y + b.height / 2];
          return { name: c.name.toUpperCase(), x: at[0], y: at[1], a: AT[Number(c.id)] ? Math.min(b.width * b.height, 4000) : b.width * b.height };
        })
          .filter(Boolean).sort((a, b) => b.a - a.a);
      }
      const r = svg.getBoundingClientRect(); const upx = (W / fz.k) / Math.max(1, r.width); // unités de carte par pixel
      const fs = 10 * upx, vw = W / fz.k, vh = H / fz.k, x0 = fz.cx - vw / 2, y0 = fz.cy - vh / 2;
      const taken = [], out = [];
      for (const n of nameData) {
        if (n.a * fz.k * fz.k < 900) break;
        if (n.x < x0 || n.x > x0 + vw || n.y < y0 || n.y > y0 + vh) continue;
        const w = n.name.length * fs * 0.62 + 6 * upx, b = [n.x - w / 2, n.y - fs, n.x + w / 2, n.y + fs];
        if (taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
        taken.push(b); out.push(`<text x="${n.x.toFixed(1)}" y="${n.y.toFixed(1)}" style="font-size:${fs.toFixed(3)}px">${h.esc(n.name)}</text>`);
      }
      g.innerHTML = out.join('');
    }
    const svgPt = (cx, cy) => { const m = svg.getScreenCTM(); return m ? new DOMPoint(cx, cy).matrixTransform(m.inverse()) : { x: W / 2, y: H / 2 }; };
    const flatZoomAt = (px, py, f) => { const k2 = Math.max(1, Math.min(8, fz.k * f)); fz.cx = px - (px - fz.cx) * fz.k / k2; fz.cy = py - (py - fz.cy) * fz.k / k2; fz.k = k2; applyFlat(); };
    svg.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.metaKey)) { wheelHint(); return; }
      e.preventDefault(); const pt = svgPt(e.clientX, e.clientY);
      flatZoomAt(pt.x, pt.y, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)));
    }, { passive: false });
    svg.addEventListener('dblclick', (e) => { e.preventDefault(); const pt = svgPt(e.clientX, e.clientY); flatZoomAt(pt.x, pt.y, 2); });
    // Doigts : pincer pour zoomer, glisser pour se déplacer quand on est zoomé
    const fp = new Map(); let fpinch = null, fpan = null, panned = false;
    svg.addEventListener('pointerdown', (e) => {
      fp.set(e.pointerId, [e.clientX, e.clientY]); panned = false;
      if (fp.size === 2) { const [a, b] = [...fp.values()]; fpinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k0: fz.k }; fpan = null; return; }
      if (fz.k > 1.02) fpan = { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    svg.addEventListener('pointermove', (e) => {
      if (!fp.has(e.pointerId)) return;
      fp.set(e.pointerId, [e.clientX, e.clientY]);
      if (fpinch && fp.size === 2) {
        const [a, b] = [...fp.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const pt = svgPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        flatZoomAt(pt.x, pt.y, (fpinch.k0 * d / fpinch.d0) / fz.k); panned = true; return;
      }
      if (fpan && fpan.id === e.pointerId) {
        const dx = e.clientX - fpan.x, dy = e.clientY - fpan.y;
        if (!panned && Math.hypot(dx, dy) < 5) return;
        if (!panned) { panned = true; try { svg.setPointerCapture(e.pointerId); } catch { /* rien */ } }
        const r = svg.getBoundingClientRect(), u = (W / fz.k) / r.width;
        fz.cx -= dx * u; fz.cy -= dy * u; fpan.x = e.clientX; fpan.y = e.clientY; applyFlat();
      }
    });
    const fend = (e) => { fp.delete(e.pointerId); if (fp.size < 2) fpinch = null; if (fpan?.id === e.pointerId) fpan = null; };
    svg.addEventListener('pointerup', fend); svg.addEventListener('pointercancel', fend);
    svg.addEventListener('click', (e) => { if (panned) { e.stopImmediatePropagation(); panned = false; } }, true);
    root.querySelector('.lm-zoom').addEventListener('click', (e) => {
      const b = e.target.closest('[data-z]'); if (!b) return;
      const f = b.dataset.z === 'in' ? 1.7 : 1 / 1.7;
      if (mode === 'globe') { if (b.dataset.z === 'reset') globe.resetZoom(); else globe.zoomBy(f); return; }
      if (b.dataset.z === 'reset') { fz.k = 1; fz.cx = W / 2; fz.cy = H / 2; applyFlat(); return; }
      flatZoomAt(fz.cx, fz.cy, f);
    });
    const canvasRect = (x, y) => { const b = root.querySelector('.lm-canvas').getBoundingClientRect(); return { left: b.left + x - 4, top: b.top + y - 4, width: 8, height: 8, bottom: b.top + y + 4 }; };
    globe = createGlobe(root.querySelector('#lm-globe'), {
      places: PLACES, links: LINKS, heat: h.heat, onZoom: (k) => { if (mode === 'globe') showZ(k); }, onWheelHint: wheelHint, mapIndex: h.mapIndex, reduced: () => !!h.reduced?.(),
      sun: (now) => { const v = sun(now); return { lon: v.lon, decDeg: v.dec / RAD }; },
      state: () => ({ items, openSet, bot: (id) => (botAct[id] ? { label: botLabel(botAct[id]), flash: flash[id] || 0 } : null), pct: (id) => items.find((y) => y.id === id)?.changePct, label: (id) => { const x = items.find((y) => y.id === id); return x && !x.outdated && Number.isFinite(x.changePct) ? h.fmtPct(x.changePct) : ''; } }),
      onHover: (id, x, y) => { if (sel) return; if (id) showAt(id, canvasRect(x, y), false); else tip.hidden = true; },
      onPick: (id, x, y) => {
        if (!id) { sel = null; tip.hidden = true; globe.clear(); return; }
        if (sel === id) { const it = items.find((v) => v.id === id); if (it) h.onOpen(it); return; }
        showAt(id, canvasRect(x, y), true);
        globe.focus(id);
        setTimeout(() => { const w = sel === id && globe.where(id); if (w) showAt(id, canvasRect(w.x, w.y), true); }, 950);
      },
    });
    const setMode = (m) => {
      mode = m; try { localStorage.setItem(MODE_KEY, m); } catch { /* rien */ }
      stage.dataset.mode = m; root.dataset.mode = m; sel = null; tip.hidden = true;
      showZ(m === 'globe' ? globe.zoom : fz.k);
      root.querySelectorAll('[data-lm-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lmMode === m)));
      if (m === 'globe') globe.start().then((ok) => { if (!ok) setMode('flat'); }); else globe.stop();
    };
    root.querySelector('.lm-mode').addEventListener('click', (e) => { const b = e.target.closest('[data-lm-mode]'); if (b && b.dataset.lmMode !== mode) setMode(b.dataset.lmMode); });
    const show = (g, sticky) => {
      const id = g.dataset.ix, x = items.find((y) => y.id === id);
      if (!x) return;
      sel = sticky ? id : sel;
      const c = h.marketClock(x);
      const open = c?.kind === 'close';
      tip.innerHTML = `<b>${h.esc(h.indexName(x))}</b><small>${h.esc(h.country(x.country))} · ${h.esc(PLACES.find((p) => p[0] === id)[1])}</small>
        <span class="lm-tip-v">${x.outdated ? '—' : h.fmtLevel(x.price)} <em class="${x.changePct > 0 ? 'up' : x.changePct < 0 ? 'down' : ''}">${x.outdated ? '' : h.fmtPct(x.changePct)}</em></span>
        <span class="lm-tip-s ${open ? 'open' : ''}">${open ? h.t('lm.open') : h.t('lm.closed')} ${c ? h.cdHTML(c, 'cd lm-cd') : ''}</span>
        <button type="button" class="lm-tip-go" data-go-ix="${h.esc(id)}">${h.t('lm.chart')} →</button>`;
      tip.hidden = false;
      const r = g.getBoundingClientRect(), s = root.querySelector('.lm-stage').getBoundingClientRect();
      const sc = root.querySelector('.lm-stage');
      const left = Math.min(Math.max(8 + sc.scrollLeft, r.left - s.left + sc.scrollLeft + r.width / 2 - 95), sc.scrollLeft + s.width - 198);
      const top = r.top - s.top > s.height / 2 ? r.top - s.top - tip.offsetHeight - 10 : r.bottom - s.top + 10;
      tip.style.left = `${left}px`; tip.style.top = `${Math.max(4, top)}px`;
      root.querySelectorAll('.lm-place.on').forEach((n) => n.classList.remove('on'));
      g.classList.add('on');
    };
    const hide = () => { if (sel) return; tip.hidden = true; root.querySelectorAll('.lm-place.on').forEach((n) => n.classList.remove('on')); };
    let hov = null;
    svg.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const g = nearest(e);
      if (g === hov) return;
      hov = g;
      if (g) show(g, false); else hide();
      svg.style.cursor = g ? 'pointer' : '';
    });
    svg.addEventListener('pointerleave', () => { hov = null; hide(); });
    // Place la plus proche du doigt (les places d'Europe sont serrées) : à moins de 22 unités de la carte
    const nearest = (e) => {
      const m = svg.getScreenCTM(); if (!m) return null;
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      let best = null, bd = 22;
      for (const [id] of PLACES) { const [x, y] = pos[id]; const d = Math.hypot(x - pt.x, y - pt.y); if (d < bd) { bd = d; best = id; } }
      return best ? root.querySelector(`.lm-place[data-ix="${best}"]`) : null;
    };
    svg.addEventListener('click', (e) => {
      const g = (e.detail === 0 && e.target.closest('.lm-place')) || nearest(e);
      if (!g) { sel = null; hide(); return; }
      if (sel === g.dataset.ix) { const x = items.find((y) => y.id === sel); if (x) h.onOpen(x); return; }
      show(g, true);
    });
    svg.addEventListener('keydown', (e) => { const g = e.target.closest('.lm-place'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const x = items.find((y) => y.id === g.dataset.ix); if (x) h.onOpen(x); } });
    svg.addEventListener('focusin', (e) => { const g = e.target.closest('.lm-place'); if (g) show(g, false); });
    tip.addEventListener('click', (e) => { const b = e.target.closest('[data-go-ix]'); if (b) { const x = items.find((y) => y.id === b.dataset.goIx); if (x) h.onOpen(x); } });
    root.classList.add('ready');
    if (mode === 'globe') setMode('globe');
    paint();
    clearInterval(timer);
    timer = setInterval(() => { if (root?.isConnected) tick(); else clearInterval(timer); }, 30_000);
    tick();
  }

  function tick() {
    if (!proj || !root) return;
    const now = Date.now();
    root.querySelector('#lm-night')?.setAttribute('d', nightPath(now));
    const s = sun(now), [sx, sy] = proj(s.lon, s.dec / RAD);
    root.querySelector('#lm-sun')?.setAttribute('transform', `translate(${sx.toFixed(1)},${sy.toFixed(1)})`);
    const zones = [['New York', 'America/New_York'], ['London', 'Europe/London'], ['Tokyo', 'Asia/Tokyo']];
    const box = root.querySelector('#lm-clocks');
    if (box) box.innerHTML = zones.map(([n, tz]) => `<span><small>${n}</small>${new Date(now).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' })}</span>`).join('');
    paint();
  }

  function paint() {
    if (!root?.classList.contains('ready')) return;
    let nOpen = 0, nAll = 0;
    openSet = new Set();
    for (const [id] of PLACES) {
      const g = root.querySelector(`.lm-place[data-ix="${id}"]`);
      const x = items.find((y) => y.id === id);
      if (!g) continue;
      if (!x) { g.classList.add('na'); continue; }
      nAll++;
      const c = h.marketClock(x), open = c?.kind === 'close';
      if (open) { nOpen++; openSet.add(id); }
      const ch = x.outdated ? null : x.changePct;
      g.classList.toggle('open', open);
      g.classList.toggle('up', ch > 0.05);
      g.classList.toggle('down', ch < -0.05);
      g.classList.remove('na');
      g.querySelector('.lm-pct').textContent = ch == null ? '' : h.fmtPct(ch);
      g.setAttribute('aria-label', `${h.indexName(x)} · ${open ? h.t('lm.open') : h.t('lm.closed')}${ch == null ? '' : ` · ${h.fmtPct(ch)}`}`);
    }
    root.querySelectorAll('.lm-link').forEach((p) => p.classList.toggle('live', openSet.has(p.dataset.a) || openSet.has(p.dataset.b)));
    // Carte plate : activité du bot sous la place, éclair pendant 3 s après un nouveau trade
    for (const g of root.querySelectorAll('.lm-place')) {
      const b = botAct[g.dataset.ix];
      let el = g.querySelector('.lm-bot');
      if (!b) { el?.remove(); g.classList.remove('bot'); continue; }
      if (!el) { el = document.createElementNS('http://www.w3.org/2000/svg', 'text'); el.setAttribute('class', 'lm-bot'); g.appendChild(el); }
      el.textContent = botLabel(b);
      g.classList.add('bot');
      g.classList.toggle('flash', Date.now() - (flash[g.dataset.ix] || 0) < 3000);
    }
    globe?.redraw();
    const o = root.querySelector('#lm-open');
    if (o) o.textContent = nAll ? h.t('lm.openN', { n: nOpen, m: nAll }) : '';
    const st = root.querySelector('.lm-stage');
    if (st && !st.dataset.centered && st.scrollWidth > st.clientWidth + 4 && world) {
      st.dataset.centered = '1';
      const xs = PLACES.filter(([id]) => openSet.has(id)).map(([, , lon, lat]) => proj(lon, lat)[0]);
      const cx = xs.length ? xs.reduce((a, v) => a + v, 0) / xs.length : world.w / 2;
      st.scrollLeft = Math.max(0, (cx / world.w) * st.scrollWidth - st.clientWidth / 2);
    }
    // Pays coloriés selon la variation du jour (même échelle que la carte des indices)
    const heat = root.querySelector('#lm-heat');
    if (heat && world) {
      const html = [];
      for (const c of world.countries) {
        const id = h.mapIndex[Number(c.id)]; if (!id) continue;
        const x = items.find((y) => y.id === id); if (!x || x.outdated || !Number.isFinite(x.changePct)) continue;
        html.push(`<path d="${c.d}" style="fill:${h.heat(x.changePct, 2.5)}"/>`);
      }
      heat.innerHTML = html.join('');
    }
  }

  function botLabel(b) { return `◆ BOT ${[b.pos ? h.t('lm.botPos', { n: b.pos }) : '', b.trades ? h.t('lm.botTrades', { n: b.trades }) : ''].filter(Boolean).join(' · ')}`; }

  return {
    /** Place la carte dans `el` (une seule fois ; les mises à jour gardent les animations). */
    mount(el) {
      if (root === el && root.classList.contains('ready')) return;
      root = el; root.classList.add('livemap');
      clearInterval(botTimer); botTimer = setInterval(loadBot, 60_000); setTimeout(loadBot, 1500);
      if (world) build(); else { root.innerHTML = `<div class="lm-skel"></div>`; load(); }
    },
    update(list) { items = list || []; paint(); },
  };
}
