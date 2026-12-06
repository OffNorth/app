// AXON — terminal de marché crypto (tranche 1 : socle, terminal, graphiques).
// Règle d'or : chaque chiffre affiché vient d'une source réelle nommée ; ce qui n'existe pas est écrit « n/a » / « non implémenté », jamais simulé.
import { AxonChart, INDICATORS, TOOLS } from './chart.js';
import * as HL from './lib/hl.js';
import { LiveAggregator, applyCandle } from './lib/candles.js';
import { scan, aggregateFunding } from './lib/scan.js';
import { squarify } from './lib/treemap.js';
import { realizedVol } from './lib/indicators.js';
import * as CHAIN from './lib/chain.js';
import * as OKX from './lib/okx.js';
import { LiqStore, liqBuckets } from './lib/liq.js';
import { FlowTracker } from './lib/flow.js';
import { evaluateLive, STRATS_LIVE as STRATS, STRATS_ALL as STRATS_BT, PaperBook, CFG as ACFG, backtest, BT_IDS, makeBtcFilter, exitCheck } from './lib/agent.js';
import { px as fmtPx, pct as fmtPct, usdK, sgnUsd, ago, esc } from './lib/fmt.js';

const $ = (s, r = document) => r.querySelector(s);
const BUILD = 'AXON 0.1 · slice 1';
const TFS = ['1s', '5s', '15s', '30s', '1m', '5m', '15m', '1h', '4h', '1d', '1w'];
const SUBSEC = { '1s': 1, '5s': 5, '15s': 15, '30s': 30 };
const ZONES = [['LOS ANGELES', 'America/Los_Angeles', '#5aa0e0'], ['NEW YORK', 'America/New_York', '#e0b04c'], ['LONDON', 'Europe/London', '#e0605c'], ['MILAN', 'Europe/Rome', '#2ebd85'], ['MOSCOW', 'Europe/Moscow', '#8c7ae6'], ['HONG KONG', 'Asia/Hong_Kong', '#e08a4c'], ['TOKYO', 'Asia/Tokyo', '#5ec8c8'], ['SYDNEY', 'Australia/Sydney', '#c9a0ff'], ['UTC', 'UTC', '#8b95a3']];
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible : ignoré */ } } };

const prefs = store.get('axon.prefs', {});
const S = {
  sym: prefs.sym || 'BTC', tf: prefs.tf || '15m', type: prefs.type || 'candles', ind: prefs.ind || { vwap: false }, log: !!prefs.log, view: 'chart', rtab: prefs.rtab || 'stream', btab: prefs.btab || 'positions',
  ctxs: [], map: new Map(), mids: new Map(), pins: prefs.pins || ['BTC', 'ETH', 'SOL'], sort: { k: 'volUsd', d: -1 }, q: '', scan: [], seen: new Map(), news: [], newsErr: null, bot: null, botErr: null, botAt: 0,
  alerts: store.get('axon.alerts', []), fired: [], filter: 'all', global: null, fng: null, rv: null, ctxAt: 0, ctxErr: null, rest: { ms: null }, book: null, cmp: null, xv: {}, log_: [], health: {},
  chain: { stables: null, btc: null, eth: null, err: {}, at: {} }, liqMark: prefs.liqMark !== false, okx: { status: 'idle', insts: null, err: null }, lw: prefs.lw || 330, rw: prefs.rw || 340, bh: prefs.bh || 230, hide: prefs.hide || {},
};
const savePrefs = () => store.set('axon.prefs', { sym: S.sym, tf: S.tf, type: S.type, ind: S.ind, log: S.log, rtab: S.rtab, btab: S.btab, pins: S.pins, liqMark: S.liqMark, lw: S.lw, rw: S.rw, bh: S.bh, hide: S.hide });
const log = (m, lvl = 'info') => { S.log_.unshift({ t: Date.now(), m, lvl }); S.log_.length = Math.min(S.log_.length, 200); if (S.btab === 'log') renderBottom(); };
const toast = (m) => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = m; $('#toast').appendChild(d); setTimeout(() => d.remove(), 6000); };
const get = async (url, ms = 9000) => { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); if (r.headers.get('X-SW-Cache')) throw new Error('réponse du cache hors ligne (périmée)'); return r.json(); };
const canon = (s) => S.ctxs.find((c) => c.coin.toUpperCase() === String(s || '').toUpperCase())?.coin;
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'mut');

// ====================================================== démarrage : vérifications réelles
const CHECKS = [
  ['Hyperliquid REST (contexts)', async () => { const t = performance.now(); S.ctxs = await HL.contexts(); indexCtx(); S.rest.ms = Math.round(performance.now() - t); S.ctxAt = Date.now(); return `${S.ctxs.length} perps · ${S.rest.ms} ms`; }],
  ['Hyperliquid WebSocket', () => new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('pas de réponse en 8 s')), 8000); startSocket((st) => { if (st === 'open') { clearTimeout(to); res('connecté'); } }); })],
  ['Marches API · crypto (cap., dominance)', async () => { const d = await get('/api/crypto'); S.global = d.global || null; if (!S.global) throw new Error('données globales absentes'); return d.source || 'ok'; }],
  ['Marches API · sentiment (Fear & Greed)', async () => { const d = await get('/api/sentiment'); S.fng = d.fng?.now || null; if (!S.fng) throw new Error('indice absent'); return `${S.fng.value} ${S.fng.label}`; }],
  ['Marches API · bot paper (comptes)', async () => { await loadBot(); return `${S.bot?.accounts?.length ?? 0} comptes`; }],
  ['Actualités (Yahoo Finance via Marches)', async () => { await loadNews(); if (S.newsErr) throw new Error(S.newsErr); return `${S.news.length} titres`; }],
  ['OKX (liquidations + flux d\'ordres)', async () => { S.okx.insts = await OKX.instruments(); if (!S.okx.insts.size) throw new Error('aucun contrat'); const h = await OKX.liqHistory('BTC', S.okx.insts); LIQ.addHistory('BTC', h); startOkx(); return `${S.okx.insts.size} perps USDT · ${h.length} liq. BTC récentes`; }],
  ['On-chain (DefiLlama, mempool.space, Ethereum RPC)', async () => { await loadChain(); const bad = Object.keys(S.chain.err); if (bad.length === 3) throw new Error('aucune source on-chain'); if (bad.length) throw new Error(`indisponible : ${bad.join(', ')}`); return `stablecoins ${usdK(S.chain.stables.total)} · BTC bloc ${S.chain.btc.height} · ETH bloc ${S.chain.eth.height}`; }],
  ['Coinbase Exchange (spot, comparaison)', async () => { const t = await get('https://api.exchange.coinbase.com/products/BTC-USD/ticker', 6000); if (!(+t.price > 0)) throw new Error('prix invalide'); return `BTC ${fmtPx(+t.price)}`; }],
];
const DISABLED = [['Baleines / adresses étiquetées', 'aucune source gratuite fiable (Blockchair bloque, Whale Alert exige une clé)'], ['Options / volatilité implicite', 'non implémenté'], ['Agents IA autonomes', 'non implémenté — seul l\'agent papier « Clawd » (règles fixes) existe'], ['Exécution réelle', 'désactivée par politique : paper uniquement']];

async function boot() {
  const box = $('#boot-lines'); const row = (name) => { const d = document.createElement('div'); d.className = 'bl'; d.innerHTML = `<span>${esc(name)}</span><span class="d"></span><span class="s WAIT">WAIT</span>`; box.appendChild(d); return d; };
  const rows = CHECKS.map(([n]) => row(n)); const set = (r, st, d) => { r.querySelector('.s').className = `s ${st}`; r.querySelector('.s').textContent = st; r.querySelector('.d').textContent = d; };
  const crit = [0, 1]; const res = await Promise.all(CHECKS.map(async ([n, fn], i) => {
    const t = performance.now();
    try { const d = await fn(); const ms = performance.now() - t; set(rows[i], ms > 4000 ? 'DEGRADED' : 'READY', `${d} · ${Math.round(ms)} ms`); S.health[n] = 'READY'; log(`${n}: ${d}`); return true; }
    catch (e) { set(rows[i], crit.includes(i) ? 'OFFLINE' : 'DEGRADED', String(e.message || e)); S.health[n] = crit.includes(i) ? 'OFFLINE' : 'DEGRADED'; log(`${n}: ${e.message || e}`, 'warn'); return false; }
  }));
  for (const [n, why] of DISABLED) { const r = row(n); set(r, 'DISABLED', why); }
  const ok = res.every(Boolean), crits = crit.every((i) => res[i]);
  $('#boot-state').textContent = ok ? 'ALL SYSTEMS READY' : crits ? 'DEGRADED — non-critical sources unavailable' : 'OFFLINE — market data unavailable';
  const enter = () => { $('#boot').hidden = true; startApp(); };
  if (ok) setTimeout(enter, 700); else { const b = $('#boot-enter'); b.hidden = false; b.textContent = crits ? 'ENTER (degraded)' : 'ENTER (no market data)'; b.onclick = enter; }
}

// ====================================================== données
function indexCtx() { S.map = new Map(S.ctxs.map((c) => [c.coin, c])); S.scan = scan(S.ctxs); const now = Date.now(); const ids = new Set(S.scan.map((s) => s.id)); for (const s of S.scan) if (!S.seen.has(s.id)) S.seen.set(s.id, now); for (const k of [...S.seen.keys()]) if (!ids.has(k)) S.seen.delete(k); for (const s of S.scan) s.since = S.seen.get(s.id); }
const markOf = (coin) => S.mids.get(coin) ?? S.map.get(coin)?.mark ?? null;
async function loadCtx() { try { const t = performance.now(); S.ctxs = await HL.contexts(); S.rest.ms = Math.round(performance.now() - t); S.ctxAt = Date.now(); S.ctxErr = null; indexCtx(); } catch (e) { S.ctxErr = String(e.message || e); log(`contexts: ${S.ctxErr}`, 'warn'); } renderAll(); }
async function loadBot() { try { const d = await get('/api/bot'); S.bot = d.data || d; S.botAt = Date.now(); S.botErr = null; } catch (e) { S.botErr = String(e.message || e); throw e; } }
async function loadNews() {
  const out = new Map(); let err = null;
  await Promise.all(['bitcoin', 'ethereum', 'solana'].map(async (q) => { try { const d = await get(`/api/news?q=${q}`); for (const n of d.items || []) out.set(n.link, n); } catch (e) { err = String(e.message || e); } }));
  if (out.size) { S.news = [...out.values()].sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 40); S.newsErr = null; } else S.newsErr = err || 'aucun titre';
}
async function loadChain() {
  const C = S.chain, job = async (k, fn) => { try { C[k] = await fn(); if (!C[k]) throw new Error('réponse inexploitable'); delete C.err[k]; C.at[k] = Date.now(); } catch (e) { C.err[k] = String(e.message || e); } };
  await Promise.all([job('stables', () => CHAIN.stables()), job('btc', () => CHAIN.btc()), job('eth', () => CHAIN.eth())]);
}
async function loadRv() { try { const c = await HL.candles('BTC', '1h', Date.now() - 100 * 3600e3); S.rv = realizedVol(c.slice(-49).map((x) => x.close), 8760); } catch { S.rv = null; } }
async function loadXv() { const coins = [...new Set(['BTC', 'ETH', 'SOL', S.sym])]; await Promise.all(coins.map(async (c) => { try { const t = await get(`https://api.exchange.coinbase.com/products/${c}-USD/ticker`, 5000); S.xv[c] = { px: +t.price, at: Date.now() }; } catch { S.xv[c] = { px: null, at: Date.now() }; } })); if (S.rtab === 'xven') renderRight(); }

// ====================================================== WebSocket
let sock = null, unsubs = [];
function startSocket(onStatus) {
  if (sock) { onStatus?.(sock.status); return; }
  sock = new HL.HLSocket({ onStatus: (st) => { onStatus?.(st); if (st === 'stale' || st === 'reconnecting') log(`WebSocket ${st}`, 'warn'); renderTop(); renderStatus(); $('#stale').hidden = !(st === 'stale' || st === 'reconnecting'); } });
  sock.connect();
  sock.subscribe({ type: 'allMids' }, (d) => { for (const [k, v] of Object.entries(d.mids || {})) { const n = +v; if (n > 0) S.mids.set(k, n); } checkAlerts(); agentTick(); });
}

// ====================================================== graphique
let chart = null, chartTok = 0, liveUnsub = null, agg = null, busyMore = false, exhausted = false, firstCandle = null;
const barSecOf = (tf) => SUBSEC[tf] || HL.INTERVALS[tf];
const hlInterval = (tf) => tf;
function drKey(s) { return `axon.dr.${s}`; }
{ const th = store.get('axon.theme', 'dark'), fs = store.get('axon.fs', 0); if (th === 'light') document.documentElement.dataset.theme = 'light'; if (fs === 1 || fs === 2) document.documentElement.dataset.fs = String(fs); }
function initChart() {
  chart = new AxonChart($('#chart'), {
    onLegend: renderLegend, onNeedMore: loadMore,
    onDrawings: (list, tool) => { store.set(drKey(S.sym), list); document.querySelectorAll('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.t === tool)); },
    onAlert: (price) => addAlert(S.sym, price),
  });
  chart.setIndicators(S.ind); chart.setType(S.type); chart.setLog(S.log); if (document.documentElement.dataset.theme === 'light') chart.setTheme(true);
}
async function loadChart() {
  const tok = ++chartTok; liveUnsub?.(); liveUnsub = null; agg = null; exhausted = false; firstCandle = null;
  const tf = S.tf, sym = S.sym, sec = barSecOf(tf), key = `${sym}|${tf}`;
  chart.setDrawings(store.get(drKey(sym), [])); chart.setAlerts(S.alerts.filter((a) => a.sym === sym)); renderBar(); $('#stale').hidden = true;
  if (SUBSEC[tf]) {
    agg = new LiveAggregator(sec, 900); chart.setData([], { barSec: sec, key }); S.sinceT = Date.now();
    liveUnsub = sock?.subscribe({ type: 'trades', coin: sym }, (arr) => { if (tok !== chartTok) return; for (const t of HL.tradesFromWs(arr)) { const c = agg.push(t); if (c) chart.update(c); } renderLegend(null); });
    renderBar(); return;
  }
  try {
    const span = sec * 1500 * 1000, cs = await HL.candles(sym, hlInterval(tf), Date.now() - span);
    if (tok !== chartTok) return; if (!cs.length) { toast(`${sym} ${tf}: aucune bougie reçue`); return; }
    chart.setData(cs, { barSec: sec, key }); firstCandle = cs[0].time;
    liveUnsub = sock?.subscribe({ type: 'candle', coin: sym, interval: hlInterval(tf) }, (d) => { if (tok !== chartTok) return; const c = HL.normCandle(d); if (c) chart.update(c); });
    if (S.cmp) loadCompare();
  } catch (e) { toast(`Graphique indisponible : ${e.message || e}`); log(`chart ${key}: ${e.message || e}`, 'warn'); }
  renderBar(); renderLegend(null); updateMarkers();
}
async function loadMore() {
  if (busyMore || exhausted || SUBSEC[S.tf] || !chart.candles.length) return; busyMore = true; const tok = chartTok;
  try { const sec = barSecOf(S.tf), end = chart.candles[0].time * 1000 - 1, older = await HL.candles(S.sym, hlInterval(S.tf), end - sec * 1000 * 1000, end); if (tok !== chartTok) return; if (!chart.prepend(older)) exhausted = true; } catch (e) { log(`historique: ${e.message || e}`, 'warn'); } finally { busyMore = false; }
}
async function loadCompare() { if (!S.cmp) { chart.setCompare(null); return; } try { const c = await HL.candles(S.cmp, hlInterval(SUBSEC[S.tf] ? '1m' : S.tf), Date.now() - barSecOf(SUBSEC[S.tf] ? '1m' : S.tf) * 1500 * 1000); chart.setCompare(c, S.cmp); } catch (e) { toast(`Comparaison indisponible : ${e.message}`); S.cmp = null; chart.setCompare(null); renderBar(); } }
function renderLegend(c) {
  const last = c || chart?.candles?.[chart.candles.length - 1]; const el = $('#legend'); if (!last) { el.innerHTML = `<div class="l1"><b>${esc(S.sym)}</b> <span class="mut">${SUBSEC[S.tf] ? `en attente d'échanges réels (${esc(S.tf)})…` : 'chargement…'}</span></div>`; return; }
  const up = last.close >= last.open, k = up ? 'up' : 'down';
  const ind = chart.indLegend(c?.time).map((i) => `<span style="color:${i.color}">${esc(i.label)} ${fmtPx(i.v)}</span>`).join('');
  el.innerHTML = `<div class="l1"><b>${esc(S.sym)}-PERP · ${esc(S.tf)}</b><span class="${k}">O ${fmtPx(last.open)} H ${fmtPx(last.high)} L ${fmtPx(last.low)} C ${fmtPx(last.close)}</span>${last.chg != null ? `<span class="${cls(last.chg)}">${fmtPct(last.chg)}</span>` : ''}<span class="mut">V ${last.volume >= 1000 ? (last.volume / 1000).toFixed(1) + 'K' : last.volume.toFixed(2)}</span></div>${ind ? `<div class="l2">${ind}</div>` : ''}`;
}
function setSym(s0) { const s = canon(s0); if (!s) { toast(`Symbole inconnu : ${s0}`); return false; } S.sym = s; S.book = null; savePrefs(); S.cmp = S.cmp === s ? null : S.cmp; loadChart(); subscribeBook(); rebindFlow(); renderWatch(); renderBar(); if (S.view !== 'chart') setView('chart'); if (matchMedia('(max-width: 900px)').matches) setMobile('chart'); loadXv(); return true; }
function setTf(tf) { if (!TFS.includes(tf)) { toast(`Unité inconnue : ${tf}`); return; } S.tf = tf; savePrefs(); loadChart(); if (S.view === 'norm') renderNorm(); }
function setType(t) { if (!['candles', 'ohlc', 'line', 'area', 'ha'].includes(t)) { toast(`Type inconnu : ${t}`); return; } S.type = t; savePrefs(); chart.setType(t); renderBar(); }
function toggleInd(k) { S.ind = { ...S.ind, [k]: !S.ind[k] }; savePrefs(); chart.setIndicators(S.ind); renderLegend(null); renderBar(); }
function setLog() { S.log = !S.log; savePrefs(); chart.setLog(S.log); renderBar(); }

function renderBar() {
  const c = S.map.get(S.sym), tfs = TFS.map((t) => `<button type="button" data-tf="${t}" class="${t === S.tf ? 'on' : ''}">${t}</button>`).join('');
  const types = ['candles', 'ohlc', 'line', 'area', 'ha'].map((t) => `<option value="${t}" ${t === S.type ? 'selected' : ''}>${t === 'ha' ? 'Heikin-Ashi' : t}</option>`).join('');
  const src = SUBSEC[S.tf] ? `bougies ${S.tf} construites des échanges réels depuis ${S.sinceT ? new Date(S.sinceT).toISOString().slice(11, 19) + ' UTC' : 'maintenant'} (pas d'historique sous la minute)` : 'Hyperliquid · historique + flux';
  $('#chart-bar').innerHTML = `<span class="sym">${esc(S.sym)}-PERP</span><span class="mono ${cls(c?.change24hPct)}">${c ? fmtPx(markOf(S.sym)) + ' ' + fmtPct(c.change24hPct) : '—'}</span><div class="grp">${tfs}</div><select id="type-sel" aria-label="Chart type">${types}</select><button type="button" id="ind-btn">Indicators (${Object.values(S.ind).filter(Boolean).length})</button><button type="button" id="log-btn" class="${S.log ? 'on' : ''}">LOG</button><button type="button" id="cmp-btn" class="${S.cmp ? 'on' : ''}">${S.cmp ? 'VS ' + esc(S.cmp) + ' ✕' : 'COMPARE'}</button><button type="button" id="liq-btn" class="${S.liqMark ? 'on' : ''}" title="Liquidations OKX sur le graphique">LIQ</button><button type="button" id="fit-btn">FIT</button><button type="button" id="fs-btn">FULL</button><span class="sp"></span><span class="src">${esc(src)}</span>`;
}
function indMenu(btn) {
  let m = $('#ind-menu'); if (m) { m.remove(); return; } m = document.createElement('div'); m.id = 'ind-menu';
  m.innerHTML = Object.entries(INDICATORS).map(([k, d]) => `<label><input type="checkbox" data-k="${k}" ${S.ind[k] ? 'checked' : ''}> <span style="color:${d.color}">■</span> ${esc(d.label)} ${Object.values(d.params).length ? `<i class="mut">(${Object.values(d.params).join(',')})</i>` : ''}</label>`).join('');
  const r = btn.getBoundingClientRect(); m.style.left = `${r.left}px`; m.style.top = `${r.bottom + 2}px`; document.body.appendChild(m);
  m.addEventListener('change', (e) => { toggleInd(e.target.dataset.k); }); setTimeout(() => document.addEventListener('pointerdown', function h(e) { if (!m.contains(e.target) && e.target !== btn) { m.remove(); document.removeEventListener('pointerdown', h); } }), 0);
}
function renderTools() { const short = { cursor: '☝', select: '✎', hline: '─', vline: '│', trend: '╱', channel: '▱', arrow: '→', rect: '▭', fib: 'Fib', fan: 'Fan', measure: '↔', position: 'L/S', text: 'T', free: '✐', alert: '🔔' }; $('#tools').innerHTML = Object.entries(TOOLS).map(([k, n]) => `<button type="button" data-t="${k}" title="${n}" aria-label="${/^[A-Za-z/]+$/.test(short[k]) ? short[k] + ' — ' + n : n}" class="${k === 'cursor' ? 'on' : ''}">${short[k]}</button>`).join('') + '<hr><button type="button" data-a="undo" title="Undo (Ctrl+Z)">↶</button><button type="button" data-a="redo" title="Redo (Ctrl+Y)">↷</button><button type="button" data-a="clear" title="Delete all drawings on this symbol">✕</button>'; }

// ====================================================== alertes de prix
function addAlert(sym, price) { const last = markOf(sym); if (!(price > 0) || !(last > 0)) return; S.alerts.push({ id: Date.now(), sym, price, dir: price > last ? 'above' : 'below', done: false, at: Date.now() }); store.set('axon.alerts', S.alerts); chart.setAlerts(S.alerts.filter((a) => a.sym === S.sym)); toast(`Alerte ${sym} ${price > last ? '≥' : '≤'} ${fmtPx(price)}`); renderBottom(); }
function checkAlerts() {
  let ch = false; for (const a of S.alerts) { if (a.done) continue; const p = markOf(a.sym); if (!(p > 0)) continue; if ((a.dir === 'above' && p >= a.price) || (a.dir === 'below' && p <= a.price)) { a.done = true; a.firedAt = Date.now(); a.firedPx = p; S.fired.unshift(a); ch = true; toast(`ALERTE ${a.sym} ${a.dir === 'above' ? '≥' : '≤'} ${fmtPx(a.price)} (marque ${fmtPx(p)})`); log(`Alerte déclenchée ${a.sym} ${fmtPx(a.price)}`); } }
  if (ch) { store.set('axon.alerts', S.alerts); chart.setAlerts(S.alerts.filter((a) => a.sym === S.sym)); renderBottom(); if (S.rtab === 'stream') renderRight(); }
}

// ====================================================== profondeur / carnet
let bookUnsub = null;
function subscribeBook() { bookUnsub?.(); bookUnsub = sock?.subscribe({ type: 'l2Book', coin: S.sym }, (d) => { const b = HL.parseBook(d); if (!b) return; S.book = { ...b, at: Date.now() }; if (S.rtab === 'book') renderRight(); if (S.view === 'depth') drawDepth(); }); }
function drawDepth() {
  const cv = $('#depth'), b = S.book; const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; } const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#07090c'; g.fillRect(0, 0, W, H);
  if (!b) { g.fillStyle = '#6f7b89'; g.font = '12px monospace'; g.fillText('Carnet en attente (l2Book)…', 20, 30); return; }
  const cum = (a) => { let s = 0; return a.map((l) => ({ px: l.px, c: (s += l.sz) })); }; const bids = cum(b.bids), asks = cum(b.asks), mid = (b.bids[0].px + b.asks[0].px) / 2;
  const lo = bids.at(-1).px, hi = asks.at(-1).px, span = Math.min(mid - lo, hi - mid) * 1.0 || 1, xmin = mid - span, xmax = mid + span, ymax = Math.max(bids.filter((l) => l.px >= xmin).at(-1)?.c || 0, asks.filter((l) => l.px <= xmax).at(-1)?.c || 0) * 1.05 || 1;
  const X = (p) => ((p - xmin) / (xmax - xmin)) * (W - 70), Y = (c) => H - 24 - (c / ymax) * (H - 44);
  const area = (arr, col, f) => { g.beginPath(); g.moveTo(X(arr[0].px), Y(0)); let prev = 0; for (const l of arr) { if (l.px < xmin || l.px > xmax) continue; g.lineTo(X(l.px), Y(prev)); g.lineTo(X(l.px), Y(l.c)); prev = l.c; } g.lineTo(X(arr.filter((l) => l.px >= xmin && l.px <= xmax).at(-1)?.px ?? mid), Y(0)); g.closePath(); g.fillStyle = f; g.fill(); g.strokeStyle = col; g.lineWidth = 1.2; g.stroke(); };
  area(bids, '#2ebd85', 'rgba(46,189,133,.22)'); area(asks, '#f6465d', 'rgba(246,70,93,.22)');
  g.fillStyle = '#6f7b89'; g.font = '10px monospace'; g.strokeStyle = '#151a21'; for (let i = 0; i <= 4; i++) { const p = xmin + ((xmax - xmin) * i) / 4; g.fillText(fmtPx(p), X(p) - 18, H - 8); g.beginPath(); g.moveTo(X(p), 0); g.lineTo(X(p), H - 24); g.stroke(); }
  g.fillStyle = '#f5a623'; g.fillText(`${S.sym} mid ${fmtPx(mid)} · spread ${((b.asks[0].px - b.bids[0].px) / mid * 1e4).toFixed(2)} bps · cumulative size (coins) · Hyperliquid l2Book`, 8, 14);
}

// ====================================================== horloges, barre supérieure, statut
const fmtZ = {}; const zf = (tz) => (fmtZ[tz] ||= new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
const zn = (tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
function renderClocks() {
  const el = $('#clocks'); if (!el.children.length) el.innerHTML = ZONES.map(([n, , c]) => `<div class="clk" style="--c:${c}"><span class="z">${n}<i></i></span><span class="t"></span></div>`).join('');
  const now = new Date(); ZONES.forEach(([, tz], i) => { const d = el.children[i]; d.querySelector('.t').textContent = zf(tz).format(now); if (now.getSeconds() === 0 || !d.dataset.z) { d.querySelector('i').textContent = zn(tz); d.dataset.z = 1; } });
}
const statusDot = (st) => `<span class="dot ${st === 'open' ? 'ok' : st === 'stale' || st === 'reconnecting' || st === 'connecting' ? 'warn' : 'bad'}"></span>`;
function renderTop() {
  const stbl = S.chain.stables; const t = (k, v, c = '', extra = '') => `<span class="tb ${extra}"><span class="k">${k}</span><span class="v ${c}">${v}</span></span>`;
  const px3 = ['BTC', 'ETH', 'SOL'].map((s) => { const c = S.map.get(s); return `<span class="tb click" data-sym="${s}"><span class="k">${s}</span><span class="v">${c ? fmtPx(markOf(s)) : '—'}</span><span class="v ${cls(c?.change24hPct)}">${c ? fmtPct(c.change24hPct, 1) : ''}</span></span>`; }).join('');
  const vol = S.ctxs.reduce((s, c) => s + (c.volUsd || 0), 0), fund = aggregateFunding(S.ctxs.filter((c) => c.volUsd >= 20e6));
  const g = S.global;
  $('#topbar').innerHTML = `<span class="brand">AXON</span>${px3}${t('MCAP', g ? usdK(g.totalMarketCap) : 'n/a')}${t('BTC.D', g ? g.btcDominance.toFixed(1) + '%' : 'n/a')}${t('F&G', S.fng ? `${S.fng.value}` : 'n/a', S.fng && S.fng.value < 25 ? 'down' : S.fng && S.fng.value > 60 ? 'up' : '')}${t('HL VOL 24H', S.ctxs.length ? usdK(vol) : 'n/a')}${t('FUND (OI-W)', fund == null ? 'n/a' : fmtPct(fund, 1) + '/y', fund > 25 ? 'up' : fund < 0 ? 'down' : '')}${t('BTC RV', S.rv == null ? 'n/a' : S.rv.toFixed(0) + '%')}${liqTop()}${t('STBL 7D', stbl?.chg7d == null ? 'n/a' : fmtPct(stbl.chg7d, 2), cls(stbl?.chg7d))}<span class="sp" style="flex:1"></span><span class="tb">${statusDot(sock?.status)}<span class="k">HL WS</span><span class="v">${esc(sock?.status || 'off')}</span></span><span class="tb"><span class="badge on">PAPER</span><span class="badge">LIVE OFF</span></span><span class="tb"><span class="v" id="utc"></span></span>`;
  tickUtc();
}
const tickUtc = () => { const e = $('#utc'); if (e) e.textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + 'Z'; };
function liqTop() { let tot = 0, full = true; for (const c of ['BTC', 'ETH', 'SOL']) { const w = LIQ.window(3600e3, { coin: c }); tot += w.total; full = full && w.complete; } return `<span class="tb click" data-rtab="liq" title="Liquidations OKX BTC+ETH+SOL sur 1 h${full ? '' : ' (couverture partielle)'}"><span class="k">LIQ 1H</span><span class="v">${S.okx.insts ? usdK(tot) + (full ? '' : '*') : 'n/a'}</span></span>`; }
function renderStatus() {
  const age = S.ctxAt ? ago(Date.now() - S.ctxAt) : '—';
  $('#status').innerHTML = `<span>${statusDot(sock?.status)} WS <b>${esc(sock?.status || 'off')}</b> · msgs <b>${sock?.msgCount ?? 0}</b> · reconnects <b>${sock?.reconnects ?? 0}</b></span><span>REST <b>${S.rest.ms ?? '—'} ms</b> · contexts <b>${age}</b>${S.ctxErr ? ' <span class="down">ERR</span>' : ''}</span><span>OKX <b>${esc(S.okx.status)}</b> · liq <b>${LIQ.list.length}</b></span><span>bot <b>${S.botAt ? ago(Date.now() - S.botAt) : 'n/a'}</b>${S.botErr ? ' <span class="down">ERR</span>' : ''}</span><span style="flex:1"></span><span>Mode <b>PAPER</b> · live execution disabled · sources: Hyperliquid, CoinGecko, Coinbase, Yahoo</span><span>${BUILD}</span>`;
}

// ====================================================== liste de suivi
function llmOpen() { return (S.bot?.accounts?.find((a) => a.id === 'llm')?.open || []); }
function renderWatch() {
  const q = S.q.trim().toUpperCase(), head = [['', ''], ['SYM', 'coin'], ['OI', 'oiUsd'], ['LAST', 'mark'], ['24H', 'change24hPct'], ['VOL', 'volUsd'], ['FUND/Y', 'fundingAnnPct'], ['', '']];
  $('#wl-head').innerHTML = head.map(([n, k], i) => `<span data-k="${k}" class="${i >= 2 && i < 7 ? 'r' : ''}">${n}${S.sort.k === k ? (S.sort.d > 0 ? '▲' : '▼') : ''}</span>`).join('');
  let rows = S.ctxs.filter((c) => !q || c.coin.toUpperCase().includes(q)); const { k, d } = S.sort;
  rows = rows.sort((a, b) => ((S.pins.includes(b.coin) ? 1 : 0) - (S.pins.includes(a.coin) ? 1 : 0)) || (k === 'coin' ? a.coin.localeCompare(b.coin) * d : ((a[k] ?? -Infinity) - (b[k] ?? -Infinity)) * d)).slice(0, 400);
  const mx = Math.max(1, ...S.ctxs.map((c) => c.volUsd)), sig = new Map(S.scan.map((s) => [s.coin, s.severity])), bot = new Map(llmOpen().map((p) => [String(p.market).toUpperCase(), p.side]));
  $('#wl-count').textContent = `${rows.length}/${S.ctxs.length} perps`;
  const wb = $('#wl-body'), kf = wb.contains(document.activeElement) ? document.activeElement.dataset?.sym : null;
  wb.innerHTML = rows.map((c) => `<div class="wl-row ${c.coin === S.sym ? 'sel' : ''}${A.on && c.coin === A.cur ? ' spider' : ''}" role="option" tabindex="-1" aria-selected="${c.coin === S.sym}" aria-label="${esc(c.coin)}" data-sym="${esc(c.coin)}"><span class="pin ${S.pins.includes(c.coin) ? 'on' : ''}" data-pin="${esc(c.coin)}">★</span><span class="sym">${esc(c.coin)}${bot.has(c.coin) ? `<span class="${bot.get(c.coin) === 'long' ? 'up' : 'down'}" title="Bot LLM paper position (${bot.get(c.coin)})"> ${bot.get(c.coin) === 'long' ? '▲' : '▼'}</span>` : ''}</span><span class="r mono mut">${usdK(c.oiUsd)}</span><span class="r mono">${fmtPx(markOf(c.coin))}</span><span class="r mono ${cls(c.change24hPct)}">${fmtPct(c.change24hPct, 1)}</span><span class="r mono">${usdK(c.volUsd)}</span><span class="r mono ${c.fundingAnnPct > 40 ? 'up' : c.fundingAnnPct < -15 ? 'down' : 'mut'}">${c.fundingAnnPct.toFixed(0)}%</span><span>${sig.has(c.coin) ? `<span class="ev s${sig.get(c.coin)}" title="Scanner signal"></span>` : ''}</span><i class="vb" style="width:${(c.volUsd / mx * 100).toFixed(1)}%"></i></div>`).join('') || '<div class="empty">Aucun symbole.</div>';
  if (kf) wb.querySelector(`.wl-row[data-sym="${CSS.escape(kf)}"]`)?.focus({ preventScroll: true });
}

// ====================================================== vues : NORM / HEAT / DEPTH
const VIEWS = [['chart', 'CHART'], ['norm', 'NORM'], ['heat', 'HEAT'], ['depth', 'DEPTH']];
function renderViews() { $('#views').innerHTML = VIEWS.map(([k, n]) => `<button type="button" role="tab" data-v="${k}" aria-selected="${S.view === k}">${n}</button>`).join(''); }
function setView(v) {
  S.view = v; renderViews(); $('#chart').style.visibility = v === 'chart' ? '' : 'hidden'; $('#legend').hidden = v !== 'chart'; $('#tools').style.visibility = v === 'chart' ? '' : 'hidden'; $('#chart-bar').style.display = ''; $('#depth').hidden = v !== 'depth'; $('#norm').hidden = v !== 'norm'; $('#heat').hidden = v !== 'heat';
  if (v === 'heat') renderHeat(); if (v === 'norm') renderNorm(); if (v === 'depth') drawDepth();
}
const heatCol = (p) => { const a = Math.min(1, Math.abs(p) / 10); return p >= 0 ? `rgb(${Math.round(20 + 10 * (1 - a))},${Math.round(60 + 110 * a)},${Math.round(45 + 40 * a)})` : `rgb(${Math.round(70 + 170 * a)},${Math.round(30 + 10 * (1 - a))},${Math.round(40 + 25 * (1 - a))})`; };
function renderHeat() {
  const el = $('#heat'); if (!S.ctxs.length) { el.innerHTML = '<div class="empty">Aucune donnée de marché.</div>'; return; }
  const items = [...S.ctxs].sort((a, b) => b.volUsd - a.volUsd).slice(0, 70).map((c) => ({ id: c.coin, weight: c.volUsd, c })); const W = el.clientWidth, H = el.clientHeight;
  el.innerHTML = `<div class="treemap">${squarify(items, 0, 0, W, H).map((t) => `<div class="tm" data-sym="${esc(t.item.id)}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;background:${heatCol(t.item.c.change24hPct)}" title="${esc(t.item.id)} · 24h vol ${usdK(t.item.c.volUsd)}"><b>${esc(t.item.id)}</b>${t.w > 46 && t.h > 30 ? fmtPct(t.item.c.change24hPct, 1) : ''}</div>`).join('')}</div><div class="heat-note">Surface = volume 24 h (Hyperliquid perps) · couleur = variation 24 h · échelle ±10 %</div>`;
}
let normCharts = [];
async function renderNorm() {
  const el = $('#norm'); normCharts.forEach((c) => { try { c.remove(); } catch { /* retiré */ } }); normCharts = []; el.innerHTML = '<div class="empty">Chargement…</div>';
  const top = [...new Set([S.sym, 'BTC', 'ETH', 'SOL', ...[...S.ctxs].sort((a, b) => b.volUsd - a.volUsd).map((c) => c.coin)])].slice(0, 5), tf = SUBSEC[S.tf] ? '1m' : S.tf, sec = HL.INTERVALS[tf], tok = ++normTok;
  const data = await Promise.all(top.map((c) => HL.candles(c, tf, Date.now() - sec * 300 * 1000).catch(() => [])));
  if (tok !== normTok || S.view !== 'norm') return;
  el.innerHTML = `<div class="normwrap">${top.map((c) => `<div class="np"><div class="nl" data-l="${c}"></div><div class="nc" data-c="${c}" style="position:absolute;inset:0"></div></div>`).join('')}</div>`;
  top.forEach((c, i) => { const d = data[i]; const host = el.querySelector(`[data-c="${c}"]`); if (!d.length) { host.innerHTML = `<div class="empty">${esc(c)} : données indisponibles</div>`; return; }
    const ch = window.LightweightCharts.createChart(host, { autoSize: true, layout: { background: { color: '#07090c' }, textColor: '#8b95a3', fontSize: 10 }, grid: { vertLines: { color: '#0e1217' }, horzLines: { color: '#0e1217' } }, rightPriceScale: { borderColor: '#161b22' }, timeScale: { borderColor: '#161b22', timeVisible: true }, localization: { priceFormatter: (v) => v.toFixed(2) + '%' } });
    const s = ch.addSeries(window.LightweightCharts.BaselineSeries, { baseValue: { type: 'price', price: 0 }, topLineColor: '#2ebd85', topFillColor1: 'rgba(46,189,133,.38)', topFillColor2: 'rgba(46,189,133,.04)', bottomLineColor: '#f6465d', bottomFillColor1: 'rgba(246,70,93,.04)', bottomFillColor2: 'rgba(246,70,93,.38)', lineWidth: 1.5, priceLineVisible: false });
    const base = d[0].close; s.setData(d.map((x) => ({ time: x.time, value: (x.close / base - 1) * 100 }))); ch.timeScale().fitContent(); normCharts.push(ch);
    const last = (d.at(-1).close / base - 1) * 100; el.querySelector(`[data-l="${c}"]`).innerHTML = `<b>${esc(c)}</b> <span class="${cls(last)}">${fmtPct(last)}</span> <span class="mut">since ${new Date(d[0].time * 1000).toISOString().slice(5, 16).replace('T', ' ')}Z · ${tf}</span>`; });
}
let normTok = 0;


// ====================================================== liquidations (OKX) et flux d'ordres
const LIQ = new LiqStore(); let okxSock = null, liqBackfilled = new Set(), flowUnsubs = [], FLOW = { coin: null, hl: new FlowTracker(), okx: new FlowTracker(), okxInst: null, okxErr: null };
function startOkx() {
  if (okxSock) return; okxSock = new OKX.OkxSocket({ onStatus: (st) => { S.okx.status = st; if (st === 'stale' || st === 'reconnecting') log(`OKX WebSocket ${st}`, 'warn'); renderStatus(); } }); okxSock.connect();
  okxSock.subscribe({ channel: 'liquidation-orders', instType: 'SWAP' }, (data) => {
    let big = null; for (const l of OKX.parseLiqRows(data, S.okx.insts)) if (LIQ.add(l) && l.usd >= 1e6 && (!big || l.usd > big.usd)) big = l;
    if (big) toast(`LIQ ${big.coin} ${big.side.toUpperCase()} ${usdK(big.usd)} @ ${fmtPx(big.px)} (OKX)`); liqDirty = true;
  });
}
let liqDirty = false;
async function backfillLiq(coin) { if (!S.okx.insts || liqBackfilled.has(coin) || !S.okx.insts.has(`${coin}-USDT-SWAP`)) return; liqBackfilled.add(coin); try { LIQ.addHistory(coin, await OKX.liqHistory(coin, S.okx.insts)); liqDirty = true; } catch (e) { liqBackfilled.delete(coin); log(`liquidations ${coin}: ${e.message || e}`, 'warn'); } }
function rebindFlow() {
  flowUnsubs.forEach((u) => u()); flowUnsubs = []; const coin = S.sym; FLOW = { coin, hl: new FlowTracker(), okx: new FlowTracker(), okxInst: null, okxErr: null };
  const f = FLOW; flowUnsubs.push(sock?.subscribe({ type: 'trades', coin }, (arr) => { for (const t of HL.tradesFromWs(arr)) { const side = OKX.hlSide(t.side); if (side) f.hl.push({ ...t, side, tid: `hl${t.tid}` }); } }) || (() => {}));
  const inst = S.okx.insts?.get(`${coin}-USDT-SWAP`); if (!inst) { f.okxErr = S.okx.insts ? `pas de perp USDT ${coin} sur OKX` : 'OKX indisponible'; backfillLiq(coin); return; }
  f.okxInst = inst; backfillLiq(coin);
  OKX.tradesHistory(inst.instId, S.okx.insts).then((rows) => { if (FLOW === f) for (const r of rows) f.okx.push(r); }).catch((e) => { f.okxErr = `rattrapage : ${e.message || e}`; });
  if (okxSock) flowUnsubs.push(okxSock.subscribe({ channel: 'trades', instId: inst.instId }, (data) => { if (FLOW !== f) return; for (const d of data) { const t = OKX.normTrade(d, inst); if (t) f.okx.push(t); } }));
}
// Entrées / sorties de l'agent serveur (papier) sur la crypto affichée
function srvMarkers() {
  const d = S.srv; if (!d?.books || !chart) return []; const bs = barSecOf(S.tf), out = [], nm = d.names || {}, snap = (ms) => Math.floor(ms / 1000 / bs) * bs;
  for (const [id, b] of Object.entries(d.books)) for (const p of [...(b.closed || []), ...(b.pos || [])]) { if (p.coin !== S.sym) continue; const lg = p.side === 'long', tag = (nm[id] || id).split(' ')[0];
    out.push({ time: snap(p.t), position: lg ? 'belowBar' : 'aboveBar', color: '#4aa3df', shape: lg ? 'arrowUp' : 'arrowDown', text: `${tag} ${lg ? 'L' : 'S'}` });
    if (p.exitT) out.push({ time: snap(p.exitT), position: lg ? 'aboveBar' : 'belowBar', color: p.pnl >= 0 ? '#2ebd85' : '#f6465d', shape: 'circle', text: `${tag} ${p.pnl >= 0 ? '+' : ''}${Math.round(p.pnl)}$` }); }
  return out;
}
function updateMarkers() {
  if (!chart) return; const sm = srvMarkers(); if (!S.liqMark) { chart.setMarkers(sm); return; }
  const c = S.map.get(S.sym), thr = Math.max(25e3, (c?.volUsd || 0) * 5e-6), out = [...sm];
  for (const [time, v] of liqBuckets(LIQ.list, S.sym, barSecOf(S.tf))) { if (v.longUsd >= thr) out.push({ time, position: 'belowBar', color: '#f6465d', shape: 'circle', text: usdK(v.longUsd) }); if (v.shortUsd >= thr) out.push({ time, position: 'aboveBar', color: '#2ebd85', shape: 'circle', text: usdK(v.shortUsd) }); }
  chart.setMarkers(out);
}
const cvdSvg = (pts, w = 300, h = 46) => {
  if (pts.length < 2) return `<div class="mut" style="padding:6px 0">CVD : pas encore assez d'échanges</div>`; const v = pts.map((p) => p.cvd), lo = Math.min(...v, 0), hi = Math.max(...v, 0), sp = hi - lo || 1;
  const xy = pts.map((p, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${(h - 2 - ((p.cvd - lo) / sp) * (h - 4)).toFixed(1)}`).join(' '), z = (h - 2 - ((0 - lo) / sp) * (h - 4)).toFixed(1);
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:${h}px"><line x1="0" x2="${w}" y1="${z}" y2="${z}" stroke="#2a323d" stroke-dasharray="3 3"/><polyline fill="none" stroke="${v.at(-1) >= 0 ? '#2ebd85' : '#f6465d'}" stroke-width="1.5" points="${xy}"/></svg>`;
};
function flowBlock(title, tr, note, thr) {
  const w = tr.windows(), n = tr.t.length, since = tr.firstT ? new Date(tr.firstT * 1000).toISOString().slice(11, 19) : null;
  const rows = w.map((x) => `<tr><td>${x.sec / 60}m${x.complete ? '' : '*'}</td><td class="r mono up">${usdK(x.buyUsd)}</td><td class="r mono down">${usdK(x.sellUsd)}</td><td class="r mono ${cls(x.delta)}">${x.delta >= 0 ? '+' : '−'}${usdK(Math.abs(x.delta))}</td><td class="r mono">${x.buyPct == null ? '—' : x.buyPct.toFixed(0) + '%'}</td><td class="r mono mut">${x.n}</td></tr>`).join('');
  const tape = tr.big(thr, 12).map((x) => `<div class="lrow2"><span class="mono mut">${new Date(x.time * 1000).toISOString().slice(11, 19)}</span><span class="${x.side === 'buy' ? 'up' : 'down'}">${x.side === 'buy' ? 'BUY' : 'SELL'}</span><span class="r mono">${usdK(x.usd)}</span><span class="r mono">${fmtPx(x.px)}</span></div>`).join('');
  return `<div class="fl-h"><b>${esc(title)}</b><span class="mut">${n ? `${n} échanges depuis ${since}Z` : 'aucun échange reçu'}</span></div>${n ? `<table><tr><th></th><th class="r">BUY</th><th class="r">SELL</th><th class="r">DELTA</th><th class="r">BUY%</th><th class="r">N</th></tr>${rows}</table>${cvdSvg(tr.cvd(15).slice(-120))}<div class="mut" style="font-size:10px">CVD (delta cumulé, pas de 15 s) · gros échanges ≥ ${usdK(thr)}</div>${tape || '<div class="mut" style="padding:4px 0">Aucun gros échange.</div>'}` : '<div class="empty">En attente d\'échanges…</div>'}<div class="note">${esc(note)}</div>`;
}
function renderChain() {
  const C = S.chain, e = (k) => (C.err[k] ? `<div class="note down">${esc(k)} indisponible : ${esc(C.err[k])}</div>` : ''), pc = (v) => (v == null ? '<span class="mut">n/a</span>' : `<span class="${cls(v)}">${fmtPct(v)}</span>`), age = (k) => (C.at[k] ? ago(Date.now() - C.at[k]) : '—');
  const st = C.stables, b = C.btc, h = C.eth;
  const stH = st ? `<table><tr><th>STABLECOINS USD</th><th class="r">SUPPLY</th><th class="r">24H</th><th class="r">7D</th></tr><tr><td><b>TOTAL</b></td><td class="r mono">${usdK(st.total)}</td><td class="r mono">${pc(st.chg1d)}</td><td class="r mono">${pc(st.chg7d)}</td></tr>${st.top.map((a) => `<tr><td>${esc(a.symbol)}</td><td class="r mono">${usdK(a.now)}</td><td class="r mono">${pc(a.c1d)}</td><td class="r mono">${pc(a.c7d)}</td></tr>`).join('')}</table><div class="note">Variation 30 j du total : ${pc(st.chg30d)} · DefiLlama · maj ${age('stables')}. Offre qui monte = capitaux entrant dans l'écosystème, offre qui baisse = sorties : un contexte, pas un signal d'achat/vente.</div>` : '<div class="empty">Stablecoins : données indisponibles.</div>';
  const bH = b ? `<div class="fl-h"><b>BITCOIN</b><span class="mut">mempool.space · maj ${age('btc')}</span></div><table class="kv"><tr><td>Frais (sat/vB)</td><td class="r mono">rapide ${b.fees.fast} · 1 h ${b.fees.hour} · éco ${b.fees.eco}</td></tr><tr><td>Mempool</td><td class="r mono">${b.mempoolTx == null ? 'n/a' : b.mempoolTx.toLocaleString('en-US') + ' tx'}${b.mempoolMB == null ? '' : ' · ' + b.mempoolMB.toFixed(1) + ' MB'}</td></tr><tr><td>Dernier bloc</td><td class="r mono">#${b.height} · ${b.blockTx} tx · ${ago(Date.now() - b.blockTime)}</td></tr><tr><td>Puissance de calcul</td><td class="r mono">${b.hashEh == null ? 'n/a' : b.hashEh.toFixed(0) + ' EH/s'}</td></tr><tr><td>Ajustement difficulté</td><td class="r mono">${b.diffProgress == null ? 'n/a' : b.diffProgress.toFixed(0) + ' % · estimé ' + fmtPct(b.diffChange, 1) + (b.diffEta ? ' · ' + new Date(b.diffEta).toISOString().slice(0, 10) : '')}</td></tr></table>` : '<div class="empty">Bitcoin : données indisponibles.</div>';
  const hH = h ? `<div class="fl-h"><b>ETHEREUM</b><span class="mut">RPC public · maj ${age('eth')}</span></div><table class="kv"><tr><td>Frais de base</td><td class="r mono">${h.baseGwei.toFixed(2)} gwei</td></tr><tr><td>Dernier bloc</td><td class="r mono">#${h.height} · ${h.tx ?? '?'} tx · ${ago(Date.now() - h.blockTime)}</td></tr><tr><td>Gaz utilisé</td><td class="r mono">${h.gasUsedPct == null ? 'n/a' : h.gasUsedPct.toFixed(0) + ' %'}</td></tr></table>` : '<div class="empty">Ethereum : données indisponibles.</div>';
  return `${stH}${bH}${hH}${e('stables')}${e('btc')}${e('eth')}<div class="note"><b>Pas de suivi de « baleines »</b> : aucune source gratuite fiable d'adresses étiquetées (bourses, fonds) n'est disponible ; afficher des transferts anonymes comme des mouvements de baleines serait trompeur. Rien ici n'est une prévision.</div>`;
}
function renderFlow() {
  const c = S.map.get(S.sym), thr = FlowTracker.bigThreshold(c?.volUsd), f = FLOW;
  return `<div class="note" style="border-top:0">Delta = achats agressifs − ventes agressives (côté du taker de chaque échange réel). * = fenêtre pas encore couverte depuis l'ouverture. Seuil « gros échange » = 0,002 % du volume 24 h (bornes 10 K–500 K).</div>${flowBlock(`HYPERLIQUID · ${S.sym}-PERP`, f.hl, 'Flux WebSocket en direct, depuis l\'ouverture de la page (aucun historique disponible).', thr)}${f.okxInst ? flowBlock(`OKX · ${f.okxInst.instId}`, f.okx, 'Rattrapage REST des 500 derniers échanges puis flux WebSocket. Autre bourse : les deux colonnes ne se somment pas.', thr) : `<div class="fl-h"><b>OKX</b></div><div class="empty">${esc(f.okxErr || 'chargement…')}</div>`}`;
}
function renderLiq() {
  const c = S.sym, wins = [['15m', 15 * 60e3], ['1h', 3600e3], ['4h', 4 * 3600e3]], inst = S.okx.insts?.has(`${c}-USDT-SWAP`);
  const tbl = inst ? `<table><tr><th>${esc(c)}</th><th class="r">LONGS LIQ.</th><th class="r">SHORTS LIQ.</th><th class="r">N</th><th class="r">MAX</th></tr>${wins.map(([n, ms]) => { const w = LIQ.window(ms, { coin: c }); return `<tr><td>${n}${w.complete ? '' : '*'}</td><td class="r mono down">${usdK(w.longUsd)}</td><td class="r mono up">${usdK(w.shortUsd)}</td><td class="r mono mut">${w.n}</td><td class="r mono">${w.biggest ? usdK(w.biggest.usd) : '—'}</td></tr>`; }).join('')}</table>` : `<div class="empty">Pas de perp USDT ${esc(c)} sur OKX : aucune liquidation observable pour ce symbole.</div>`;
  const top = LIQ.byCoin(3600e3).slice(0, 8), mx = Math.max(1, ...top.map((o) => o.total));
  const topH = top.map((o) => `<div class="lq-row" data-sym="${esc(o.coin)}"><b>${esc(o.coin)}</b><span class="lq-bar"><i class="down" style="width:${(o.longUsd / mx * 100).toFixed(1)}%"></i><i class="up" style="width:${(o.shortUsd / mx * 100).toFixed(1)}%"></i></span><span class="mono">${usdK(o.total)}</span></div>`).join('') || '<div class="empty">Aucune liquidation observée sur la dernière heure.</div>';
  const tape = LIQ.recent(40).map((l) => `<div class="lrow2 click" data-sym="${esc(l.coin)}"><span class="mono mut">${new Date(l.t).toISOString().slice(11, 19)}</span><span><b>${esc(l.coin)}</b> <span class="${l.side === 'long' ? 'down' : 'up'}">${l.side === 'long' ? 'LONG LIQ' : 'SHORT LIQ'}</span></span><span class="r mono">${usdK(l.usd)}</span><span class="r mono">${fmtPx(l.px)}</span></div>`).join('') || '<div class="empty">Aucune liquidation reçue pour l\'instant.</div>';
  return `<div class="note" style="border-top:0">Liquidations forcées observées sur <b>OKX</b> (perps USDT). C'est une seule bourse : pas le total du marché. Long liquidé = vente forcée (rouge), short liquidé = achat forcé (vert). * = fenêtre partiellement couverte (rattrapage REST limité à 100 lignes, flux depuis l'ouverture ${new Date(LIQ.since).toISOString().slice(11, 19)}Z).</div>${tbl}<div class="fl-h"><b>TOP 1 H · TOUTES CRYPTOS OKX</b><span class="mut">flux en direct + rattrapage BTC/ETH/SOL/symbole vu</span></div>${topH}<div class="fl-h"><b>FLUX DES LIQUIDATIONS</b><span class="mut">WS ${esc(S.okx.status)}</span></div>${tape}`;
}


// ====================================================== agent Clawd (papier uniquement)
const A = (() => { const sv = store.get('axon.agent2', null), old = store.get('axon.agent', null); const books = {}; for (const st of STRATS) books[st.id] = new PaperBook(ACFG, sv?.books?.[st.id] || (st.id === 'trend' && old?.book ? old.book : null)); return { on: (sv?.on ?? true) && !Object.values(books).some((b) => b.s.halted === 'kill'), follow: sv?.follow ?? old?.follow ?? true, books, log: sv?.log || old?.log || [], idx: -1, cur: null, visited: {}, busy: false, lastTick: 0, sel: 'all', sound: sv?.sound ?? false, btcGate: sv?.btcGate ?? false, bt: store.get('axon.bt', null), btBusy: false }; })();
const EMAj = (a, n) => { const k = 2 / (n + 1); let e = a.slice(0, n).reduce((t, x) => t + x, 0) / n; for (let i = n; i < a.length; i++) e = a[i] * k + e * (1 - k); return e; };
const bookList = () => STRATS.map((st) => ({ ...st, book: A.books[st.id] }));
let lastTouch = 0; for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { lastTouch = Date.now(); }, true);
const marksObj = () => Object.fromEntries(S.mids);
const aSave = () => store.set('axon.agent2', { on: A.on, follow: A.follow, sound: A.sound, btcGate: A.btcGate, books: Object.fromEntries(STRATS.map((st) => [st.id, A.books[st.id].s])), log: A.log.slice(0, 200) });
function aLog(m, lvl = 'info', coin = null) { A.log.unshift({ t: Date.now(), m, lvl, coin }); if (A.log.length > 200) A.log.length = 200; aSave(); if (S.btab === 'agents') renderBottom(); }
const SPD = { x: null, y: null, el: null };
const visible = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 ? r : null; };
// ---- bulle de pensée, humeur, son
let bubTimer = 0;
function say(text, ms = 5000) { const b = $('#bubble'); if (!b || !SPD.el) return; b.textContent = text; b.classList.add('on'); placeBubble(0); clearTimeout(bubTimer); bubTimer = setTimeout(() => b.classList.remove('on'), ms); }
function placeBubble(dur) { const b = $('#bubble'); if (!b || SPD.x == null) return; b.style.transitionDuration = `${dur}s`; const w = b.offsetWidth || 120; b.style.transform = `translate(${Math.max(8, Math.min(innerWidth - w - 8, SPD.x - w / 2))}px, ${Math.max(8, SPD.y - 58)}px)`; }
let moodTimer = 0; function mood(k, ms = 8000) { const el = $('#spider'); if (!el) return; el.classList.remove('happy', 'sad'); if (k) { el.classList.add(k); clearTimeout(moodTimer); moodTimer = setTimeout(() => el.classList.remove(k), ms); } }
let actx = null; function beep(good) { if (!A.sound) return; try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime; o.type = 'square'; o.frequency.setValueAtTime(good ? 660 : 220, t); if (good) o.frequency.setValueAtTime(880, t + 0.1); g.gain.setValueAtTime(0.04, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 0.26); } catch { /* son indisponible : ignoré */ } }
function notify(title, body) { beep(!/stop/i.test(title)); try { if (A.sound && 'Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification(title, { body }); } catch { /* ignoré */ } }
function csv(name, rows) { const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, txt = rows.map((r) => r.map(q).join(',')).join('\n'), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function spiderRest() { const r = visible($('#center')); const x = r ? r.right - 60 : innerWidth - 60, y = r ? r.bottom - 50 : innerHeight - 80; return spiderMove(x, y, true); }
function spiderMove(x, y, quiet = false) {
  const el = SPD.el ||= $('#spider'); if (!el) return Promise.resolve(); x = Math.max(20, Math.min(innerWidth - 20, x)); y = Math.max(20, Math.min(innerHeight - 20, y));
  const px = SPD.x ?? x, py = SPD.y ?? y, dx = x - px, dy = y - py, dist = Math.hypot(dx, dy), dir = Math.abs(dx) > 6 ? (dx < 0 ? -1 : 1) : (SPD.dir || 1), dur = Math.max(1.2, Math.min(5.5, dist / 140));
  if (!quiet && dist > 30 && SPD.x != null) { const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line'); ln.setAttribute('x1', px); ln.setAttribute('y1', py); ln.setAttribute('x2', x); ln.setAttribute('y2', y); $('#web').appendChild(ln); setTimeout(() => { ln.style.opacity = 0; }, 800); setTimeout(() => ln.remove(), 4200); }
  SPD.x = x; SPD.y = y; SPD.dir = dir; el.style.transitionDuration = `${dur}s`; el.style.transform = `translate(${x - 22}px, ${y - 16}px) scaleX(${dir})`; el.classList.add('walk'); placeBubble(dur);
  return new Promise((res) => setTimeout(() => { el.classList.remove('walk'); setTimeout(res, quiet ? 0 : 1200); }, dist > 3 ? dur * 1000 + 60 : 0));
}
/** Clawd marche jusqu'au centre d'un élément réellement visible ; sinon ne bouge pas. */
async function spiderTo(el) { const r = visible(el); if (r) await spiderMove(r.left + Math.min(r.width / 2, 60), r.top + r.height / 2); }
function spiderWake(on) { const el = SPD.el ||= $('#spider'); el?.classList.toggle('awake', on); if (!on) spiderRest(); }
function patrolList() { const top = [...S.ctxs].filter((c) => c.volUsd >= ACFG.minVolUsd).sort((a, b) => b.volUsd - a.volUsd).slice(0, 12).map((c) => c.coin); for (const m of ['BTC', 'ETH', 'SOL']) if (!top.includes(m) && S.map.has(m)) top.push(m); for (const b of Object.values(A.books)) for (const p of b.s.pos) if (!top.includes(p.coin) && S.map.has(p.coin)) top.push(p.coin); return top; }
function agentTick() {
  const now = Date.now(); if (now - A.lastTick < 1000) return; A.lastTick = now; if (!bookList().some((b) => b.book.s.pos.length)) return;
  const marks = marksObj(); let any = false;
  for (const { id, name, book } of bookList()) {
    const closed = book.onTick(marks, now); any ||= closed.length > 0;
    for (const r of closed) { aLog(`SORTIE [${name}] ${r.coin} ${r.side} @ ${fmtPx(r.exit)} — ${r.reason} · P&L ${sgnUsd(r.pnl)} (${r.r == null ? '—' : r.r.toFixed(2)}R)`, r.pnl >= 0 ? 'info' : 'warn', r.coin); toast(`Clawd [${name}] : ${r.coin} ${r.reason} ${sgnUsd(r.pnl)}`); mood(r.pnl >= 0 ? 'happy' : 'sad'); say(r.pnl >= 0 ? `${r.coin} : ${r.reason} ${sgnUsd(r.pnl)} !` : `${r.coin} : ${r.reason} ${sgnUsd(r.pnl)}…`, 7000); notify(`Clawd — ${r.reason} ${r.coin}`, `${name} · ${sgnUsd(r.pnl)}`); }
    if (closed.length && book.s.halted === 'daily') aLog(`[${name}] perte journalière maximale atteinte : plus d'entrée pour cette stratégie aujourd'hui (UTC).`, 'warn');
  }
  if (any) aSave();
}
let btcCache = { at: 0, f: null };
async function btcGate() { if (Date.now() - btcCache.at > 120e3) { try { btcCache = { at: Date.now(), f: makeBtcFilter(await HL.candles('BTC', '15m', Date.now() - 15 * 60e3 * 130), 900) }; } catch { btcCache = { at: Date.now() - 100e3, f: null }; } } return btcCache.f; }
const aggStats = (runs, part = 0) => { const cl = runs.flatMap((r) => r.closed.filter((t) => !part || (part === 1 ? t.exitT < r.tMid : t.exitT >= r.tMid))), w = cl.filter((t) => t.pnl > 0), gw = w.reduce((t, x) => t + x.pnl, 0), gl = -cl.filter((t) => t.pnl <= 0).reduce((t, x) => t + x.pnl, 0); return { n: cl.length, winRate: cl.length ? (w.length / cl.length) * 100 : null, avgR: cl.length ? cl.reduce((t, x) => t + (x.r || 0), 0) / cl.length : null, pnl: cl.reduce((t, x) => t + x.pnl, 0), pf: gl > 0 ? gw / gl : null, dd: Math.max(0, ...runs.map((r) => r.maxDdPct || 0)) }; };
// Liste de référence FIXE (et non le top volume du moment, qui change d'un jour à l'autre et rend les backtests non comparables)
const BT_REF = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'AVAX', 'LINK', 'SUI', 'ADA', 'LTC', 'HYPE'];
async function runBacktest() {
  if (A.btBusy) return; A.btBusy = true; renderBottom(); say('je rejoue les stratégies sur le passé…', 9000);
  try {
    const ids = BT_IDS.filter((id) => { const s = STRATS_BT.find((x) => x.id === id); return s?.tf && !s.legacy; }), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), d4 = {}, d1 = {};
    for (const c of BT_REF) {
      try { d4[c] = await HL.candles(c, '4h', Date.now() - 4 * 3600e3 * 5000); } catch (e) { aLog(`backtest 4 h ${c} : ${e.message || e}`, 'warn'); }
      await sleep(250);
      try { d1[c] = await HL.candles(c, '1d', Date.now() - 86400e3 * 1500); } catch (e) { aLog(`backtest 1 j ${c} : ${e.message || e}`, 'warn'); }
      await sleep(250);
    }
    const have4 = Object.keys(d4).filter((c) => d4[c].length >= 300), have1 = Object.keys(d1).filter((c) => d1[c].length >= 100); if (!have4.length && !have1.length) throw new Error('aucune donnée historique');
    const rows = [];
    for (const id of ids) { const tfk = STRATS_BT.find((x) => x.id === id).tf, src = tfk === '1d' ? d1 : d4, hv = tfk === '1d' ? have1 : have4; if (!hv.length) continue; const runs = hv.map((c) => backtest(src[c], id)); rows.push({ id, base: aggStats(runs), h1: aggStats(runs, 1), h2: aggStats(runs, 2), src: `${tfk === '1d' ? '1 j' : '4 h'} · ${hv.length} cryptos · ${Math.round(src[hv[0]].length * (tfk === '1d' ? 1 : 4 / 24))} j` }); await sleep(0); }
    A.bt = { at: Date.now(), coins: [...new Set([...have4, ...have1])], bars: have4.reduce((t, c) => t + d4[c].length, 0) + have1.reduce((t, c) => t + d1[c].length, 0), rows, fixed: true }; store.set('axon.bt', A.bt);
    aLog(`BACKTEST terminé sur la liste fixe (${A.bt.coins.join(', ')}) — voir le tableau dans l'onglet AGENTS`); say('backtest terminé !', 6000);
  } catch (e) { aLog(`backtest impossible : ${e.message || e}`, 'warn'); } finally { A.btBusy = false; renderBottom(); }
}
const spark = (curve, w = 90, h = 22) => { const v = (curve || []).map((x) => x.eq); if (v.length < 2) return '<span class="mut">—</span>'; const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1, pts = v.slice(-60).map((e, i, a) => `${((i / (a.length - 1)) * w).toFixed(1)},${(h - 2 - ((e - lo) / r) * (h - 4)).toFixed(1)}`).join(' '); return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="${v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)'}" stroke-width="1.3"/></svg>`; };
/** Détours d'exploration : Clawd marche jusqu'à un autre graphique / panneau et en rapporte une donnée réelle (source citée). Rotation fixe, rien d'inventé. */
async function scout(k, coin) {
  const mine = A.follow && Date.now() - lastTouch > 45000, rep = (m) => { aLog(`EXPLORATION ${m}`, 'info'); say(m.length > 90 ? m.slice(0, 88) + '…' : m, 6500); };
  const goTab = async (r) => { if (mine && S.rtab !== r) { S.rtab = r; renderRight(); } await spiderTo($('#rbody')); };
  try {
    if (k === 0) { const ref = coin === 'BTC' ? 'ETH' : 'BTC'; await spiderTo($('#chart')); const cs = await HL.candles(ref, '1h', Date.now() - 3600e3 * 30), n = cs.length; if (n < 25) return rep(`${ref} 1 h : pas assez de bougies`); const ch = (cs[n - 1].close / cs[n - 25].close - 1) * 100; rep(`graphique ${ref} 1 h (Hyperliquid) : ${fmtPct(ch)} sur 24 h — référence de marché pour juger ${coin}`); }
    else if (k === 1) { await goTab('flow'); const w = FLOW.hl.windows([300])[0]; rep(w.n ? `flux ${FLOW.coin} (Hyperliquid, depuis l'ouverture de la page) : acheteurs ${w.buyPct == null ? 'n/a' : w.buyPct.toFixed(0) + ' %'} sur 5 min, ${w.n} trades${w.complete ? '' : ' *(fenêtre incomplète)'}` : `flux ${FLOW.coin} : aucun trade reçu pour l'instant`); }
    else if (k === 2) { await goTab('liq'); const t = ['BTC', 'ETH', 'SOL'].map((c) => ({ c, w: LIQ.window(3600e3, { coin: c }) })); rep(`liquidations OKX 1 h : ${t.map((x) => `${x.c} ${usdK(x.w.total)}${x.w.complete ? '' : '*'}`).join(' · ')} (une seule plateforme ; * = historique partiel)`); }
    else if (k === 3) { await goTab('chain'); const C = S.chain; rep(`on-chain : stablecoins ${C.stables?.chg1d != null ? fmtPct(C.stables.chg1d) + ' / 24 h' : 'n/a'} (DefiLlama) · frais BTC rapides ${C.btc?.fees?.fast ?? 'n/a'} sat/vB (mempool.space)`); }
    else if (k === 5) { await spiderTo($('#chart')); const out = []; for (const [tf, ms] of [['1h', 3600e3 * 80], ['4h', 4 * 3600e3 * 80]]) { const cs = await HL.candles(coin, tf, Date.now() - ms), cl = cs.slice(0, -1).map((x) => x.close); if (cl.length < 55) { out.push(`${tf} : historique insuffisant`); continue; } const e20 = EMAj(cl, 20), e50 = EMAj(cl, 50); out.push(`${tf} ${e20 > e50 ? 'haussier' : 'baissier'} (EMA20 ${e20 > e50 ? '>' : '<'} EMA50)`); } rep(`${coin} sur d'autres unités de temps : ${out.join(' · ')} — contexte, pas un signal`); }
    else if (k === 6) { await spiderTo($('#rbody')); const key = { BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana' }[coin], hit = (S.news || []).find((n) => key && (n.title || '').toLowerCase().includes(key)) || (S.news || [])[0]; rep(hit ? `actualité la plus récente${key && (hit.title || '').toLowerCase().includes(key) ? ' sur ' + coin : ' (marché crypto)'} : « ${String(hit.title).slice(0, 110)} » — ${hit.publisher || 'Yahoo Finance'}${hit.time ? ', il y a ' + ago(Date.now() - (hit.time < 1e12 ? hit.time * 1000 : hit.time)) : ''} (contexte seulement, non utilisé pour trader)` : 'aucune actualité chargée'); }
    else { if (mine && S.view !== 'heat') setView('heat'); await spiderTo($('#heat')); const f = [...S.ctxs].filter((c) => c.volUsd >= ACFG.minVolUsd && c.fundingAnnPct != null).sort((a, b) => b.fundingAnnPct - a.fundingAnnPct), h = f[0], l = f[f.length - 1]; rep(h ? `carte du marché : financement le plus élevé ${h.coin} ${fmtPct(h.fundingAnnPct)}/an, le plus bas ${l.coin} ${fmtPct(l.fundingAnnPct)}/an (Hyperliquid)` : 'carte du marché : données indisponibles'); if (mine && S.view === 'heat') setView('chart'); }
  } catch (e) { aLog(`exploration impossible : ${e.message || e}`, 'warn'); }
}
async function spiderStep() {
  if (!A.on || A.busy) return; A.busy = true;
  try {
    const list = patrolList(); if (!list.length) return; A.idx = (A.idx + 1) % list.length; const coin = list[A.idx]; A.cur = coin; A.visited[coin] = Date.now();
    renderWatch(); const row = $(`.wl-row[data-sym="${CSS.escape(coin)}"]`); row?.scrollIntoView({ block: 'nearest' }); await spiderTo(row);
    if (A.follow && Date.now() - lastTouch > 45000 && coin !== S.sym) setSym(coin);
    await spiderTo($('#chart'));
    const now = Date.now(), marks = marksObj();
    const c = S.map.get(coin), px = markOf(coin); if (!c || !(px > 0)) { aLog(`${coin} : prix indisponible`, 'warn', coin); return; }
    const c4 = await HL.candles(coin, '4h', now - 4 * 3600e3 * 300).catch(() => null), c1 = await HL.candles(coin, '1d', now - 86400e3 * 200).catch(() => null), byTf = { '4h': c4, '1d': c1 };
    for (const { id, name, book } of bookList()) for (const p of [...book.s.pos]) { const tfc = byTf[STRATS.find((x) => x.id === id)?.tf]; if (p.coin !== coin || !tfc) continue; const why = exitCheck(id, tfc, p.side); if (why) { const rec = book.close(p, px, `signal : ${why}`, now, marks); aLog(`SORTIE [${name}] ${coin} ${p.side} @ ${fmtPx(rec.exit)} — ${rec.reason} · P&L ${sgnUsd(rec.pnl)} (${rec.r == null ? '—' : rec.r.toFixed(2)}R)`, rec.pnl >= 0 ? 'info' : 'warn', coin); mood(rec.pnl >= 0 ? 'happy' : 'sad'); say(`${coin} : ${rec.reason}`, 7000); notify(`Clawd — signal de sortie ${coin}`, `${name} · ${sgnUsd(rec.pnl)}`); aSave(); } }
    const res = evaluateLive({ price: px, fundingAnnPct: c.fundingAnnPct, liq5m: LIQ.window(300e3, { coin }), byTf }), notes = []; let opened = 0;
    if (A.btcGate && coin !== 'BTC') { const g = await btcGate(); if (g) for (const r of res) { const why = r.side && g(now / 1000, r.side); if (why) { delete r.side; r.none = why; } } }
    for (const r of res) {
      const book = A.books[r.id], chk = book.canOpen(coin, now, marks);
      if (!chk.ok) { notes.push(`${r.name} ✗ ${chk.why}`); continue; }
      if (r.none) { notes.push(`${r.name} ✗ ${r.none}`); continue; }
      const p = book.open({ coin, side: r.side, entry: r.entry, stop: r.stop, target: r.target, why: r.why, strat: r.id, now, trail: r.trail, maxHoldSec: r.maxHoldSec }, marks); if (!p) { notes.push(`${r.name} ✗ taille nulle`); continue; }
      opened++; if (opened === 1) await spiderTo($('#bbody'));
      aLog(`ENTRÉE [${r.name}] ${coin} ${p.side.toUpperCase()} @ ${fmtPx(p.entry)} · stop ${fmtPx(p.stop)} · ${p.target == null ? 'pas d\'objectif (stop suiveur)' : 'objectif ' + fmtPx(p.target)} · risque ${sgnUsd(-p.riskUsd)} · ${r.why.join(' ; ')}`, 'info', coin); toast(`Clawd [${r.name}] : ${p.side} ${coin} @ ${fmtPx(p.entry)}`); say(`${r.name} : j'entre ${p.side} sur ${coin}`, 6000); notify(`Clawd — entrée ${coin}`, `${r.name} · ${p.side} @ ${fmtPx(p.entry)}`);
    }
    A.n = (A.n || 0) + 1; await scout((A.n - 1) % 7, coin);
    if (opened) aSave(); aLog(`${coin} : ${opened}/${res.length} stratégie(s) en position${notes.length ? ' — ' + notes.join(' · ') : ''}`, 'info', coin);
  } catch (e) { aLog(`erreur de patrouille : ${e.message || e}`, 'warn'); } finally { A.busy = false; if (S.btab === 'agents') renderBottom(); }
}
function agentCtl(act) {
  const now = Date.now();
  if (act === 'toggle') { for (const { book } of bookList()) if (book.s.halted === 'kill') book.s.halted = null; A.on = !A.on; aSave(); spiderWake(A.on); aLog(A.on ? `Clawd démarré : ${STRATS.length} stratégies en parallèle (PAPIER, ${usdK(ACFG.equity0)} fictifs chacune, un compte séparé par stratégie, il se promène lentement et va chercher ses données sur les autres graphiques et panneaux)` : 'Clawd arrêté (les positions ouvertes restent gérées : stop/objectif)'); if (A.on) spiderStep(); }
  else if (act === 'follow') { A.follow = !A.follow; aSave(); }
  else if (act === 'bt') { runBacktest(); return; }
  else if (act === 'pushon' || act === 'pushoff' || act === 'pushtest') { pushCtl(act.slice(4)); return; }
  else if (act === 'btc') { A.btcGate = !A.btcGate; aLog(A.btcGate ? 'Filtre BTC ACTIVÉ : pas de long si BTC ≤ −3 % sur 24 h, pas de short si BTC ≥ +3 %' : 'Filtre BTC désactivé'); aSave(); }
  else if (act === 'sound') { A.sound = !A.sound; if (A.sound) { beep(true); try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignoré */ } } aSave(); }
  else if (act === 'csvt') { const rows = [['stratégie', 'crypto', 'sens', 'entrée', 'sortie', 'stop', 'objectif', 'quantité', 'P&L net $', 'R', 'raison de sortie', 'ouvert (UTC)', 'fermé (UTC)']]; for (const { name, book } of bookList()) for (const t of book.s.closed) rows.push([name, t.coin, t.side, t.entry, t.exit, t.stop, t.target, t.qty, t.pnl.toFixed(2), t.r == null ? '' : t.r.toFixed(3), t.reason, new Date(t.t).toISOString(), new Date(t.exitT).toISOString()]); csv('clawd-trades.csv', rows); return; }
  else if (act === 'csvj') { csv('clawd-journal.csv', [['heure (UTC)', 'niveau', 'crypto', 'message'], ...A.log.map((l) => [new Date(l.t).toISOString(), l.lvl, l.coin || '', l.m])]); return; }
  else if (act === 'kill') { A.on = false; spiderWake(false); let n = 0; for (const { book } of bookList()) { book.kill(); n += book.flatten(marksObj(), now).length; } aLog(`COUPE-CIRCUIT : tout est arrêté, ${n} position(s) fermée(s) au prix de marque`, 'warn'); aSave(); }
  else if (act === 'reset') { if (!confirm('Remettre toutes les stratégies à zéro (capital fictif, historique, journal) ?')) return; A.on = false; spiderWake(false); for (const st of STRATS) A.books[st.id] = new PaperBook(ACFG); A.log = []; A.visited = {}; aSave(); }
  renderBottom();
}
const SRV_URL = 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1/axon-agent';
async function loadSrv() { try { const r = await fetch(SRV_URL, { cache: 'no-store' }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const d = await r.json(); if (d.error) throw new Error(d.error); S.srv = d; S.srvErr = null; S.srvAt = Date.now(); updateMarkers(); } catch (e) { S.srvErr = String(e.message || e); } if (S.btab === 'agents') renderBottom(); }
// Santé du serveur, dérive, proximité des signaux, notifications push
const srvDt = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
function srvExtra(d) {
  const h = d.health || {}, al = Object.values(d.alerts || {}), age = h.lastOk ? Date.now() - h.lastOk : null, ok = age != null && age < 20 * 60e3, errs = (h.errors || []).slice(0, 3);
  const w = (l, tf) => l?.length ? `<div class="ag-l"><span class="mut">${tf}</span><span>${l.map((x) => `<b>${esc(x.coin)}</b> <span class="mut">${esc(x.strat)} : ${esc(x.note)}</span>`).join(' · ')}</span></div>` : '';
  const push = S.pushState === 'on' ? `<button type="button" data-ag="pushoff">🔔 Notifications serveur : ACTIVES (désactiver)</button><button type="button" data-ag="pushtest">TEST</button>` : `<button type="button" data-ag="pushon">🔔 Activer les notifications du serveur</button>`;
  return `${al.length ? `<div class="note"><b class="down">ALERTE DE DÉRIVE</b> — ${al.map((a) => `${esc(a.msg)} (depuis ${srvDt(a.t)})`).join(' · ')}. Le serveur continue en papier : à vous de juger s'il faut s'en méfier.</div>` : ''}
<div class="note"><b>SANTÉ DU SERVEUR</b> : ${ok ? '<b class="up">OK</b>' : '<b class="down">à vérifier</b>'} · dernier passage réussi ${age == null ? 'jamais' : 'il y a ' + ago(age)} · dernière évaluation 4 h ${h.last4hEval ? srvDt(h.last4hEval) : '—'} · 1 j ${h.last1dEval ? srvDt(h.last1dEval) : '—'} UTC · ${h.coinsLastEval ?? '—'} cryptos vérifiées${errs.length ? ` · <span class="down">erreurs récentes : ${errs.map((e) => esc(e.m)).join(' ; ')}</span>` : ' · aucune erreur de données'}</div>
${d.watch4h?.length || d.watch1d?.length ? `<div class="ag-log"><div class="ag-l"><span class="mut">PRÈS DU SIGNAL</span><span class="mut">ce qui manque encore pour qu'une stratégie entre (aucune garantie qu'elle entre)</span></div>${w(d.watch4h, '4 h')}${w(d.watch1d, '1 j')}</div>` : ''}
<div class="ag-top">${push}<span class="mut">${esc(S.pushMsg || 'Prévient à chaque entrée, sortie ou alerte de dérive du serveur, page fermée (sur iPhone : installer le site sur l\'écran d\'accueil).')}</span></div>`;
}
const b64u = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
async function pushReg() { if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error("non pris en charge par ce navigateur (sur iPhone, installez d'abord le site sur l'écran d'accueil)"); const reg = await navigator.serviceWorker.register('/axon/push-sw.js', { scope: '/axon/' }); await navigator.serviceWorker.ready; return reg; }
async function pushPost(body) { const r = await fetch(SRV_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || 'HTTP ' + r.status); return j; }
async function pushCtl(act) {
  try {
    const reg = await pushReg(); let sub = await reg.pushManager.getSubscription();
    if (act === 'on') {
      if (!S.srv?.vapidPublic) throw new Error('clé du serveur indisponible, réessayez dans un instant');
      if (await Notification.requestPermission() !== 'granted') throw new Error('permission refusée : autorisez les notifications dans les réglages du navigateur');
      sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(S.srv.vapidPublic) });
      await pushPost({ action: 'subscribe', sub: sub.toJSON() }); S.pushState = 'on'; S.pushMsg = 'Notifications activées sur cet appareil. Bouton TEST pour vérifier.';
    } else if (act === 'off') { if (sub) { await pushPost({ action: 'unsubscribe', sub: sub.toJSON() }).catch(() => {}); await sub.unsubscribe(); } S.pushState = 'off'; S.pushMsg = 'Notifications désactivées.'; }
    else if (act === 'test') { const j = await pushPost({ action: 'test' }); S.pushMsg = j.sent ? `Test envoyé (${j.sent} appareil(s)).` : 'Aucun appareil abonné trouvé.'; }
  } catch (e) { S.pushMsg = 'Notifications : ' + String(e.message || e); }
  if (S.btab === 'agents') renderBottom();
}
async function pushInit() { try { if (!('serviceWorker' in navigator) || !('PushManager' in window)) return; const reg = await navigator.serviceWorker.getRegistration('/axon/'); const sub = await reg?.pushManager.getSubscription(); S.pushState = sub && Notification.permission === 'granted' ? 'on' : 'off'; } catch { /* rien */ } }
function srvHtml() {
  const d = S.srv; if (!d) return `<div class="note">Serveur 24 h/24 : ${S.srvErr ? `<b class="down">indisponible (${esc(S.srvErr)})</b>` : 'chargement…'}</div>`;
  const marks = marksObj(), ids = Object.keys(d.names || {}).filter((k) => d.books?.[k]);
  const rows = ids.map((id) => { const b = new PaperBook(ACFG, d.books[id]), st = b.stats(), eq = b.equity({ ...marks }); return `<tr><td><b>${esc(d.names[id])}</b></td><td class="r mono">${usdK(eq)}</td><td class="r mono ${cls(eq - ACFG.equity0)}">${sgnUsd(eq - ACFG.equity0)}</td><td class="r mono">${st.n}</td><td class="r mono">${st.winRate == null ? '—' : st.winRate.toFixed(0) + '%'}</td><td class="r mono">${st.pf == null ? '—' : st.pf.toFixed(2)}</td><td class="r mono">${b.s.pos.length}</td><td>${spark(b.s.curve)}</td><td>${b.s.pos.map((p) => `<span class="${p.side === 'long' ? 'up' : 'down'}">${esc(p.coin)} ${p.side}</span>`).join(' ') || '<span class="mut">—</span>'}</td></tr>`; }).join('');
  const lg = (d.log || []).slice(0, 8).map((l) => `<div class="ag-l"><span class="mono mut">${new Date(l.t).toISOString().slice(5, 16).replace('T', ' ')}</span><span>${esc(l.m)}</span></div>`).join('');
  const age = d.lastRun ? Date.now() - d.lastRun : null;
  return `<table class="board"><tr><th>SERVEUR 24 h/24 (PAPIER) — ${ids.length} stratégies de tendance, ${usdK(ACFG.equity0)} fictifs chacune</th><th class="r">ÉQUITÉ</th><th class="r">P&amp;L</th><th class="r">TRADES</th><th class="r">GAGNANTS</th><th class="r">PF</th><th class="r">OUVERTES</th><th>COURBE</th><th>POSITIONS</th></tr>${rows}</table>${srvExtra(d)}<div class="ag-log">${lg}</div><div class="note"><b>Tourne sans la page</b> (fonction serveur, vérification toutes les 5 min ; décisions aux clôtures des bougies 4 h et 1 j). Dernier passage : ${age == null ? 'jamais' : age > 20 * 60e3 ? `<b class="down">il y a ${ago(age)} (anormal)</b>` : 'il y a ' + ago(age)}. Argent fictif uniquement, aucune clé d'échange, aucun ordre réel. Démarré le ${new Date(d.startedAt).toISOString().slice(0, 10)} : peu de trades pour l'instant (ces stratégies tradent rarement) ; ne conclure qu'après des dizaines de trades. Équité = prix de marque en direct.</div>`;
}
function btHtml() {
  const b = A.bt; if (!b) return '<div class="note">Backtest : pas encore lancé. « BACKTEST » rejoue les 5 stratégies sur l\'historique réel d\'Hyperliquid (bougies 4 h ≈ 2,3 ans, 1 j ≈ 4 ans) sur une liste FIXE de 12 cryptos (BTC, ETH, SOL, XRP, DOGE, BNB, AVAX, LINK, SUI, ADA, LTC, HYPE), pour que les résultats restent comparables d\'un jour à l\'autre.</div>';
  const nm = Object.fromEntries(STRATS_BT.map((s) => [s.id, s.name + (STRATS_BT.find((x) => x.id === s.id)?.legacy ? ' — RETIRÉE (référence)' : '')])), row = (s, l) => s ? `<td class="r mono">${s.n}</td><td class="r mono">${s.winRate == null ? '—' : s.winRate.toFixed(0) + '%'}</td><td class="r mono">${s.avgR == null ? '—' : s.avgR.toFixed(2)}</td><td class="r mono ${cls(s.pnl)}">${sgnUsd(s.pnl)}</td><td class="r mono">${s.pf == null ? '—' : s.pf.toFixed(2)}</td><td class="r mono">${s.dd.toFixed(1)} %</td>` : '<td colspan="6" class="mut">n/a</td>';
  const rows = b.rows.map((r) => `<tr><td><b>${esc(nm[r.id])}</b> <span class="mut">${esc(r.src || '')}</span></td><td>${r.h1 ? 'tout' : 'sans filtre'}</td>${row(r.base)}</tr>${r.withF ? `<tr class="sub"><td></td><td>avec filtre BTC</td>${row(r.withF)}</tr>` : ''}${r.h1 ? `<tr class="sub"><td></td><td>1ʳᵉ moitié</td>${row(r.h1)}</tr><tr class="sub"><td></td><td>2ᵉ moitié</td>${row(r.h2)}</tr>` : ''}`).join('');
  return `<table class="bt"><tr><th>BACKTEST — ${esc(b.coins.join(', '))} (${ago(Date.now() - b.at)})</th><th></th><th class="r">TRADES</th><th class="r">GAGNANTS</th><th class="r">R MOY.</th><th class="r">P&amp;L (somme des comptes)</th><th class="r">PF</th><th class="r">DD MAX</th></tr>${rows}</table><div class="note">Les stratégies 4 h / 1 j (momentum 30 j, EMA 50/200, Donchian 40 j, Supertrend, EMA 20/50) ont été retenues parce qu'elles sont rentables dans <i>les deux moitiés</i> de 2,3 ans d'historique ; leur avantage reste faible (environ +0,1 R par trade, profit factor ≈ 1,3) et peut disparaître. Même règles que le mode direct, frais ${ACFG.feeRate * 100} % + glissement ${ACFG.slipBps} bp supposés ; signal sur bougies fermées, entrée à l'ouverture suivante, stop évalué avant l'objectif dans une même bougie (pessimiste). <b>Aucun paramètre n'a été ajusté sur ces données</b>, mais 30 jours = un seul régime de marché : un bon score n'est pas une preuve, et le passé ne garantit rien. ${b.rows.find((r) => r.id === 'consensus')?.base.n === 0 ? 'Le consensus n\'a déclenché aucun trade : les stratégies (repli, cassure, excès) se contredisent par construction et ne s\'accordent presque jamais. ' : ''}Le filtre BTC n'est à activer que s'il améliore clairement <i>plusieurs</i> stratégies, pas une seule.</div>`;
}
function renderAgents() {
  const marks = marksObj(), list = patrolList(), sel = A.sel, bl = bookList(), halted = bl.filter((b) => b.book.s.halted);
  const web = list.map((c) => { const age = A.visited[c] ? Date.now() - A.visited[c] : null; return `<span class="node ${c === A.cur && A.on ? 'cur' : age != null && age < 120e3 ? 'vis' : ''}" data-sym="${esc(c)}" title="${age == null ? 'pas encore visité' : 'visité il y a ' + ago(age)}">${esc(c)}</span>`; }).join('<i class="thread"></i>');
  const board = bl.map(({ id, name, book }) => { const st = book.stats(), eq = book.equity(marks), conf = st.n >= 30 ? '' : ` <span class="mut" title="Moins de 30 trades : aucune conclusion possible">(${st.n}/30)</span>`; return `<tr class="${sel === id ? 'sel' : ''}" data-strat="${id}"><td><b>${esc(name)}</b>${book.s.halted ? ` <span class="down">${book.s.halted === 'daily' ? 'pause' : 'stop'}</span>` : ''}</td><td class="r mono">${usdK(eq)}</td><td class="r mono ${cls(eq - ACFG.equity0)}">${sgnUsd(eq - ACFG.equity0)}</td><td class="r mono">${st.n}${conf}</td><td class="r mono">${st.winRate == null ? '—' : st.winRate.toFixed(0) + '%'}</td><td class="r mono">${st.avgR == null ? '—' : st.avgR.toFixed(2)}</td><td class="r mono">${book.s.pos.length}</td><td class="r mono">${st.pf == null ? '—' : st.pf.toFixed(2)}</td><td class="r mono">${st.n ? st.maxDdPct.toFixed(2) + ' %' : '—'}</td><td>${spark(book.s.curve)}</td></tr>`; }).join('');
  const tot = bl.reduce((t, b) => t + b.book.equity(marks) - ACFG.equity0, 0);
  const pos = bl.filter((b) => sel === 'all' || b.id === sel).flatMap((b) => b.book.s.pos.map((p) => ({ ...p, sname: b.name }))).map((p) => { const m = marks[p.coin], pnl = m > 0 ? (p.side === 'long' ? 1 : -1) * (m - p.entry) * p.qty : null; return `<tr><td>${esc(p.sname)}</td><td><b>${esc(p.coin)}</b></td><td class="${p.side === 'long' ? 'up' : 'down'}">${p.side}</td><td class="r mono">${fmtPx(p.entry)}</td><td class="r mono">${fmtPx(m)}</td><td class="r mono">${fmtPx(p.stop)}</td><td class="r mono">${p.target == null ? 'suiveur' : fmtPx(p.target)}</td><td class="r mono ${cls(pnl)}">${pnl == null ? '—' : sgnUsd(pnl)}</td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Aucune position ouverte.</td></tr>';
  const nm = Object.fromEntries(STRATS.map((s) => [s.id, s.name]));
  const hist = bl.filter((b) => sel === 'all' || b.id === sel).flatMap((b) => b.book.s.closed).sort((a, b) => b.exitT - a.exitT).slice(0, 10).map((r) => `<tr><td class="mono mut">${new Date(r.exitT).toISOString().slice(5, 16).replace('T', ' ')}</td><td>${esc(nm[r.strat] || '—')}</td><td><b>${esc(r.coin)}</b></td><td class="${r.side === 'long' ? 'up' : 'down'}">${r.side}</td><td class="r mono ${cls(r.pnl)}">${sgnUsd(r.pnl)}</td><td class="r mono">${r.r == null ? '—' : r.r.toFixed(2) + 'R'}</td><td>${esc(r.reason)}</td></tr>`).join('');
  const logh = A.log.slice(0, 40).map((l) => `<div class="ag-l ${l.lvl}"><span class="mono mut">${new Date(l.t).toISOString().slice(11, 19)}</span><span>${esc(l.m)}</span></div>`).join('') || '<div class="empty">Journal vide. Appuyez sur START : chaque visite, refus et décision apparaît ici avec sa raison.</div>';
  return `<div class="ag-top"><b class="amb">CLAWD</b><span class="badge on">PAPER</span><span class="badge">LIVE OFF</span><button type="button" data-ag="toggle" class="${A.on ? 'on' : ''}">${A.on ? '■ STOP' : '▶ START'}</button><button type="button" data-ag="follow" class="${A.follow ? 'on' : ''}" title="Le graphique suit la crypto visitée (en pause 45 s après votre dernière action)">FOLLOW</button><button type="button" data-ag="kill" class="warnb">KILL &amp; FLATTEN</button><button type="button" data-ag="reset">RESET</button><button type="button" data-ag="bt" ${A.btBusy ? 'disabled' : ''} title="Rejoue les stratégies sur 30 jours de bougies 15 min réelles">${A.btBusy ? 'BACKTEST…' : 'BACKTEST'}</button><button type="button" data-ag="btc" class="${A.btcGate ? 'on' : ''}" title="Pas de long si BTC ≤ −3 % sur 24 h, pas de short si ≥ +3 % (hors BTC). Désactivé par défaut : à n'activer que si le backtest l'améliore">FILTRE BTC</button><button type="button" data-ag="sound" class="${A.sound ? 'on' : ''}" title="Bip (et notification si l'onglet est en arrière-plan) à chaque entrée/sortie">SON</button><button type="button" data-ag="csvt">CSV TRADES</button><button type="button" data-ag="csvj">CSV JOURNAL</button><span class="mut">${halted.length === STRATS.length ? '<b class="down">TOUT EST EN PAUSE / ARRÊTÉ</b>' : A.on ? '<b class="up">en patrouille</b>' : 'arrêté'}</span></div>
<div class="web">${web}</div>
<table class="board"><tr><th>STRATÉGIE (compte papier séparé, ${usdK(ACFG.equity0)} chacun)</th><th class="r">ÉQUITÉ</th><th class="r">P&amp;L</th><th class="r">TRADES</th><th class="r">GAGNANTS</th><th class="r">R MOY.</th><th class="r">OUVERTES</th><th class="r" title="Profit factor : gains bruts / pertes brutes">PF</th><th class="r" title="Plus grand repli de l'équité réalisée">DD MAX</th><th>COURBE</th></tr>${board}<tr class="tot" data-strat="all"><td><b>TOTAL (comparaison, pas un compte)</b></td><td></td><td class="r mono ${cls(tot)}">${sgnUsd(tot)}</td><td colspan="7" class="mut">cliquer une ligne filtre les tableaux ci-dessous</td></tr></table>
<table><tr><th>STRATÉGIE</th><th>MKT</th><th>SIDE</th><th class="r">ENTRY</th><th class="r">MARK</th><th class="r">STOP</th><th class="r">TARGET</th><th class="r">P&amp;L</th></tr>${pos}</table>
${hist ? `<table><tr><th>CLOSED</th><th>STRATÉGIE</th><th>MKT</th><th>SIDE</th><th class="r">P&amp;L</th><th class="r">R</th><th>REASON</th></tr>${hist}</table>` : ''}
${srvHtml()}
${btHtml()}
<div class="ag-log">${logh}</div>
<div class="note"><b>PAPIER UNIQUEMENT — argent fictif.</b> ${STRATS.length} stratégies de suivi de tendance à règles fixes (aucune IA, aucun hasard), chacune avec son propre compte : momentum 30 j, EMA 50/200 et Donchian 40 j sur bougies 4 h, Supertrend et EMA 20/50 sur bougies journalières. Elles ont été retenues par test sur ~2,3 ans, 12 cryptos, deux moitiés d'historique (avantage faible, ≈ +0,1 à +0,8 R par trade) ; les stratégies 15 min d'origine (repli, cassure, retour à la moyenne, financement, cascade, consensus) sont <b>retirées</b> : aucun avantage au backtest. Risque ${ACFG.riskPct * 100} % par trade, ${ACFG.maxOpen} positions max par stratégie, levier ≤ ${ACFG.maxLev}×, pause du compte si perte du jour ≥ ${ACFG.dailyLossPct * 100} %. Positions tenues des jours à des semaines, stop suiveur ou fixe, sortie sur signal contraire. Prix = marque Hyperliquid ; frais ${ACFG.feeRate * 100} % + glissement ${ACFG.slipBps} bp supposés. <b>Moins de 30 trades par stratégie = aucune conclusion possible</b> ; un résultat papier ne prouve pas la rentabilité. Le même agent tourne aussi sur le serveur 24 h/24 (panneau ci-dessous). Exécution réelle : désactivée.</div>`;
}

// ====================================================== panneau de droite
const EVF = [['all', 'ALL'], ['scan', 'SCAN'], ['liq', 'LIQ'], ['chain', 'CHAIN'], ['news', 'NEWS'], ['alert', 'ALERT'], ['bot', 'BOT']];
const RT = [['stream', 'STREAM'], ['flow', 'FLOW'], ['liq', 'LIQ'], ['chain', 'CHAIN'], ['book', 'BOOK'], ['xven', 'XVEN']];
const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);
function streamEvents() {
  const ev = [];
  for (const s of S.scan) ev.push({ t: s.since, tag: 'scan', text: s.text, src: `${s.source} · observed`, sym: s.coin, sev: s.severity });
  for (const c of LIQ.cascades(300e3, 2e6)) { const w = LIQ.window(300e3, { coin: c.coin }); ev.push({ t: w.biggest?.t || Date.now(), tag: 'liq', text: `Cascade ${c.coin} : ${usdK(c.usd)} de ${c.side === 'long' ? 'longs' : 'shorts'} liquidés en 5 min`, src: 'OKX liquidation-orders · observé', sym: c.coin }); }
  for (const l of LIQ.recent(200).filter((x) => x.usd >= 250e3).slice(0, 12)) ev.push({ t: l.t, tag: 'liq', text: `${l.coin} ${l.side === 'long' ? 'long' : 'short'} liquidé ${usdK(l.usd)} @ ${fmtPx(l.px)}`, src: 'OKX liquidation-orders · observé', sym: l.coin });
  for (const g of CHAIN.chainSignals(S.chain)) ev.push({ t: S.chain.at.stables || g.t, tag: 'chain', text: g.text, src: g.src });
  for (const n of S.news) if (n.time) ev.push({ t: n.time, tag: 'news', text: n.title, src: n.publisher || 'Yahoo Finance', link: n.link });
  for (const a of S.fired) ev.push({ t: a.firedAt, tag: 'alert', text: `${a.sym} ${a.dir === 'above' ? '≥' : '≤'} ${fmtPx(a.price)} touched (mark ${fmtPx(a.firedPx)})`, src: 'AXON alert', sym: a.sym });
  for (const p of (S.bot?.accounts?.find((a) => a.id === 'llm')?.closed || []).slice(-8)) if (p.exitT) ev.push({ t: p.exitT * 1000, tag: 'bot', text: `LLM paper ${String(p.market).toUpperCase()} ${p.side} closed ${p.pnl >= 0 ? '+' : ''}${Math.round(p.pnl)} USD (${p.reason})`, src: 'Marches bot · paper', sym: String(p.market).toUpperCase() });
  return ev.sort((a, b) => b.t - a.t);
}
function renderRight() {
  $('#rtabs').innerHTML = RT.map(([k, n]) => `<button type="button" role="tab" data-r="${k}" aria-selected="${S.rtab === k}">${n}</button>`).join(''); const b = $('#rbody');
  if (S.rtab === 'stream') {
    let ev = streamEvents(); if (S.filter !== 'all') ev = ev.filter((e) => e.tag === S.filter);
    b.innerHTML = `<div class="chips">${EVF.map(([k, n]) => `<button type="button" class="chip ${S.filter === k ? 'on' : ''}" data-f="${k}">${n}</button>`).join('')}</div>${S.newsErr && (S.filter === 'all' || S.filter === 'news') ? `<div class="note">News: ${esc(S.newsErr)}</div>` : ''}` + (ev.map((e) => `<div class="ev-row ${e.sym ? 'click' : ''}" ${e.sym ? `data-sym="${esc(e.sym)}"` : ''}><span class="mono mut">${hhmm(e.t)}</span><span class="tg ${e.tag}">${e.tag.toUpperCase()}</span><span>${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">${esc(e.text)}</a>` : esc(e.text)}<div class="src">${esc(e.src)}</div></span></div>`).join('') || '<div class="empty">Aucun événement observé pour ce filtre.</div>') + '<div class="note">Le scanner est déterministe : chaque ligne = une valeur mesurée sur Hyperliquid, avec son seuil. Aucune prédiction, aucun événement simulé.</div>';
  } else if (S.rtab === 'chain') { b.innerHTML = renderChain();
  } else if (S.rtab === 'flow') { b.innerHTML = renderFlow();
  } else if (S.rtab === 'liq') { b.innerHTML = renderLiq();
  } else if (S.rtab === 'book') {
    const bk = S.book; if (!bk) { b.innerHTML = '<div class="empty">Carnet en attente (WebSocket l2Book)…</div>'; return; }
    const N = 14, asks = bk.asks.slice(0, N), bids = bk.bids.slice(0, N), mx = Math.max(...asks.map((l) => l.sz), ...bids.map((l) => l.sz)); const mid = (asks[0].px + bids[0].px) / 2;
    const row = (l, k) => `<div class="lrow ${k}"><i class="bar" style="width:${(l.sz / mx * 100).toFixed(0)}%"></i><span class="${k === 'ask' ? 'down' : 'up'}">${fmtPx(l.px)}</span><span class="r">${l.sz.toFixed(l.sz < 10 ? 3 : 1)}</span><span class="r mut">${usdK(l.sz * l.px)}</span></div>`;
    b.innerHTML = `<div class="ladder"><div class="lrow mut"><span>${esc(S.sym)} price</span><span class="r">size</span><span class="r">notional</span></div>${asks.slice().reverse().map((l) => row(l, 'ask')).join('')}<div class="mid"><span>spread ${((asks[0].px - bids[0].px) / mid * 1e4).toFixed(2)} bps</span><span>${fmtPx(mid)}</span></div>${bids.map((l) => row(l, 'bid')).join('')}</div>${bk.crossed ? '<div class="note down">Carnet croisé : donnée suspecte, ignorez-la.</div>' : ''}<div class="note">Hyperliquid l2Book · ${ago(Date.now() - bk.at)} · 20 niveaux agrégés par la bourse.</div>`;
  } else {
    const r = ['BTC', 'ETH', 'SOL', ...(['BTC', 'ETH', 'SOL'].includes(S.sym) ? [] : [S.sym])].map((c) => { const hl = markOf(c), cb = S.xv[c]?.px; const diff = hl && cb ? (hl / cb - 1) * 1e4 : null; return `<tr><td><b>${c}</b></td><td class="r mono">${fmtPx(hl)}</td><td class="r mono">${cb ? fmtPx(cb) : 'n/a'}</td><td class="r mono ${cls(diff)}">${diff == null ? '—' : diff.toFixed(1) + ' bps'}</td></tr>`; }).join('');
    b.innerHTML = `<table><tr><th>COIN</th><th class="r">HL PERP</th><th class="r">COINBASE SPOT</th><th class="r">DIFF</th></tr>${r}</table><div class="note">Écart perp − spot : base + décalage d'horodatage entre deux API REST. Ce n'est pas une opportunité d'arbitrage (frais, financement et latence non inclus). Binance indisponible depuis ce navigateur.</div>`;
  }
}

// ====================================================== panneau du bas
const BT = [['positions', 'POSITIONS'], ['fills', 'FILLS'], ['alerts', 'ALERTS'], ['agents', 'AGENTS'], ['risk', 'RISK'], ['modules', 'MODULES'], ['log', 'LOG']];
const MODULES = [['Chart engine', 'live', 'Lightweight Charts + indicateurs maison validés, 14 outils de dessin, 1 s–1 sem'], ['Market data', 'live', 'Hyperliquid REST + WS, reconnexion, statut stale'], ['Scanner', 'live', 'déterministe sur contextes Hyperliquid (4 règles)'], ['Positions / PnL', 'part', 'lecture seule du compte LLM paper du bot ; pas de positions AXON'], ['Risk', 'part', 'lecture + politique documentée ; aucun moteur de blocage (rien à exécuter)'], ['News', 'part', 'titres Yahoo seulement, pas de classement ni de résumé'], ['Order book', 'live', 'Hyperliquid l2Book (profondeur + échelle)'], ['Heatmap / normalisation', 'live', 'volume × variation 24 h ; multi-actifs normalisés'],  ['Liquidations', 'part', 'OKX uniquement (une bourse) : flux WS + rattrapage REST, repères sur le graphique ; pas de total marché'], ['Order flow / CVD', 'part', 'delta des échanges réels : Hyperliquid en direct depuis l\'ouverture, OKX avec rattrapage de 500 échanges'], ['On-chain (offre stablecoins, BTC, ETH)', 'part', 'DefiLlama + mempool.space + RPC Ethereum publics ; ni baleines ni adresses étiquetées (aucune source gratuite fiable)'], ['Options / vol implicite', 'todo', 'non implémenté'], ['Footprint / flux historique', 'block', 'Hyperliquid ne fournit que ~10 échanges récents en REST : pas de footprint ni de CVD historique'], ['Prévisions', 'todo', 'non implémenté — aucune prévision affichée'], ['Agent Clawd (papier, 5 stratégies)', 'part', 'règles déterministes, un compte fictif par stratégie, classement comparatif ; aucune rentabilité démontrée ; exécution réelle absente par politique'], ['Exécution réelle', 'block', 'désactivée par politique (paper uniquement)']];
function renderBottom() {
  $('#btabs').innerHTML = BT.map(([k, n]) => `<button type="button" role="tab" data-b="${k}" aria-selected="${S.btab === k}">${n}</button>`).join(''); const b = $('#bbody'), acc = S.bot?.accounts?.find((a) => a.id === 'llm');
  const noBot = `<div class="empty">Données du bot indisponibles${S.botErr ? ` (${esc(S.botErr)})` : ''}.</div>`;
  if (S.btab === 'positions') {
    if (!acc) { b.innerHTML = noBot; return; } const o = acc.open || [];
    b.innerHTML = `<table><tr><th>MKT</th><th>SIDE</th><th class="r">ENTRY</th><th class="r">MARK (HL)</th><th class="r">STOP</th><th class="r">TARGET</th><th class="r">NOTIONAL</th><th class="r">P&amp;L (mark)</th><th class="r">P&amp;L (bot)</th><th>STRATEGY</th></tr>${o.map((p) => { const m = markOf(String(p.market).toUpperCase()), pnl = m && p.entry ? (p.side === 'long' ? 1 : -1) * (m / p.entry - 1) * p.notional : null; return `<tr><td><b>${esc(String(p.market).toUpperCase())}</b></td><td class="${p.side === 'long' ? 'up' : 'down'}">${esc(p.side)}</td><td class="r mono">${fmtPx(p.entry)}</td><td class="r mono">${fmtPx(m)}</td><td class="r mono">${p.sl ? fmtPx(p.sl) : '—'}</td><td class="r mono">${p.tp ? fmtPx(p.tp) : '—'}</td><td class="r mono">${usdK(p.notional)}</td><td class="r mono ${cls(pnl)}">${pnl == null ? '—' : sgnUsd(pnl)}</td><td class="r mono ${cls(p.pnl)}">${sgnUsd(p.pnl)}</td><td>${esc(p.name || p.sid)}</td></tr>`; }).join('') || '<tr><td colspan="10" class="empty">Aucune position ouverte.</td></tr>'}</table><div class="note">Compte papier « ${esc(acc.label)} » (argent fictif, ${usdK(acc.capital)}) · équité ${usdK(acc.equity)} · réalisé ${sgnUsd(acc.realized)} · non réalisé ${sgnUsd(acc.unrealized)} · snapshot ${ago(Date.now() - S.botAt)}. Aucune position AXON : l'exécution réelle est désactivée.</div>`;
  } else if (S.btab === 'fills') {
    if (!acc) { b.innerHTML = noBot; return; }
    b.innerHTML = `<table><tr><th>CLOSED</th><th>MKT</th><th>SIDE</th><th class="r">ENTRY</th><th class="r">EXIT</th><th class="r">P&amp;L</th><th>REASON</th></tr>${[...(acc.closed || [])].reverse().slice(0, 60).map((p) => `<tr><td class="mono mut">${p.exitT ? new Date(p.exitT * 1000).toISOString().slice(5, 16).replace('T', ' ') : '—'}</td><td><b>${esc(String(p.market).toUpperCase())}</b></td><td class="${p.side === 'long' ? 'up' : 'down'}">${esc(p.side)}</td><td class="r mono">${fmtPx(p.entry)}</td><td class="r mono">${fmtPx(p.exit)}</td><td class="r mono ${cls(p.pnl)}">${sgnUsd(p.pnl)}</td><td>${esc(p.reason || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Aucune clôture.</td></tr>'}</table>`;
  } else if (S.btab === 'alerts') {
    b.innerHTML = `<table><tr><th>SYMBOL</th><th>CONDITION</th><th>STATE</th><th></th></tr>${S.alerts.map((a) => `<tr><td><b>${esc(a.sym)}</b></td><td class="mono">${a.dir === 'above' ? '≥' : '≤'} ${fmtPx(a.price)}</td><td class="${a.done ? 'mut' : 'amb'}">${a.done ? `triggered ${hhmm(a.firedAt)}Z` : 'armed'}</td><td><button type="button" data-del-alert="${a.id}">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Aucune alerte. Outil 🔔 sur le graphique ou ALERT &lt;prix&gt; dans la palette.</td></tr>'}</table><div class="note">Alertes évaluées dans ce navigateur sur le flux allMids Hyperliquid : elles ne se déclenchent que page ouverte. Aucune notification externe.</div>`;
  } else if (S.btab === 'agents') {
    b.innerHTML = renderAgents();
  } else if (S.btab === 'risk') {
    const o = acc?.open || [], gross = o.reduce((s, p) => s + (p.notional || 0), 0), eq = acc?.equity || 0;
    b.innerHTML = `<div class="empty" style="color:var(--txt)"><b class="amb">RISK POLICY (paper)</b><br>• Exécution réelle : <b class="down">DISABLED</b> — AXON ne peut envoyer aucun ordre.<br>• Mode : <b class="up">PAPER</b> par défaut, aucune clé de bourse n'est demandée ni stockée.<br>• Aucune donnée manquante n'est remplacée par une valeur par défaut : elle est affichée « n/a ».<br>${acc ? `• Compte LLM paper : exposition brute <b class="mono">${usdK(gross)}</b>${eq ? ` (${(gross / eq).toFixed(2)}× l'équité)` : ''} · perte max utilisée ${(acc.maxUsed * 100).toFixed(1)} % · ${o.length} position(s), chacune avec stop : ${o.every((p) => p.sl) ? 'oui' : '<b class="down">non</b>'}.` : '• Compte LLM paper : indisponible.'}<br><span class="mut">Document : docs/AXON_RISK_POLICY.md</span></div>`;
  } else if (S.btab === 'modules') {
    const lab = { live: 'LIVE', part: 'PARTIAL', block: 'BLOCKED', todo: 'NOT STARTED' };
    b.innerHTML = MODULES.map(([n, s, d]) => `<div class="mod"><b>${esc(n)}</b><span class="st-${s}">${lab[s]}</span><span></span><span class="mut">${esc(d)}</span></div>`).join('');
  } else b.innerHTML = `<table>${S.log_.map((l) => `<tr><td class="mono mut">${new Date(l.t).toISOString().slice(11, 19)}</td><td class="${l.lvl === 'warn' ? 'amb' : 'mut'}">${l.lvl}</td><td>${esc(l.m)}</td></tr>`).join('')}</table>`;
}

// ====================================================== palette de commandes
const CMDS = [['THEME <dark|light>', 'thème sombre ou clair'], ['FONT <0|1|2>', 'taille du texte : normal, grand, très grand'], ['CHART <sym>', 'ouvrir un symbole (ou tapez le symbole)'], ['TF <1s…1w>', 'unité de temps'], ['TYPE <candles|ohlc|line|area|ha>', 'type de graphique'], ['IND <sma|ema|bb|vwap|rsi|macd|stoch|obv|atr>', 'basculer un indicateur'], ['CMP <sym|off>', 'comparer avec un autre symbole'], ['LOG', 'échelle logarithmique'], ['FIT', 'recadrer'], ['FS', 'plein écran'], ['VIEW <chart|norm|heat|depth>', 'changer de vue'], ['ALERT <prix>', 'alerte de prix sur le symbole courant'], ['CLEAR', 'effacer les dessins du symbole'], ['SAVE <nom>', 'enregistrer l\'espace de travail'], ['LOAD <nom>', 'charger un espace de travail'], ['HELP', 'aide et raccourcis']];
// Thème et taille du texte
function setTheme(v) { document.documentElement.dataset.theme = v; store.set('axon.theme', v); try { chart?.setTheme(v === 'light'); } catch { /* rien */ } toast(v === 'light' ? 'Thème clair' : 'Thème sombre'); }
function setFont(n) { n = [0, 1, 2].includes(n) ? n : 0; document.documentElement.dataset.fs = String(n); store.set('axon.fs', n); toast(['Texte normal', 'Texte grand', 'Texte très grand'][n]); }
let palSel = 0;
function palItems(q) {
  const u = q.trim().toUpperCase(); if (!u) return CMDS.map(([c, d]) => ({ label: c, desc: d, run: () => { $('#pal-in').value = c.split(' ')[0] + ' '; palRender(); return true; } }));
  const out = [], [cmd, ...args] = u.split(/\s+/), arg = args.join(' ');
  const exec = { THEME: () => setTheme(/^L/.test(args[0] || '') ? 'light' : /^D/.test(args[0] || '') ? 'dark' : (document.documentElement.dataset.theme === 'light' ? 'dark' : 'light')), FONT: () => setFont(args[0] == null ? ((+(document.documentElement.dataset.fs || 0) + 1) % 3) : +args[0]), TF: () => setTf(args[0]?.toLowerCase()), TYPE: () => setType(args[0]?.toLowerCase()), IND: () => { const k = args[0]?.toLowerCase(); if (INDICATORS[k]) toggleInd(k); else toast(`Indicateur inconnu : ${args[0]}`); }, CMP: () => { if (!args[0] || args[0] === 'OFF') S.cmp = null; else if (canon(args[0])) S.cmp = canon(args[0]); else { toast(`Symbole inconnu : ${args[0]}`); return; } renderBar(); loadCompare(); }, LOG: setLog, FIT: () => chart.chart.timeScale().fitContent(), FS: () => chart.fullscreen(), VIEW: () => (VIEWS.some((v) => v[0] === args[0]?.toLowerCase()) ? setView(args[0].toLowerCase()) : toast('Vue inconnue')), ALERT: () => { const p = parseFloat(args[0]); if (p > 0) addAlert(S.sym, p); else toast('ALERT <prix>'); }, CLEAR: () => chart.clear(), HELP: showHelp, CHART: () => setSym(args[0] || ''), SAVE: () => saveWs(arg), LOAD: () => loadWs(arg) };
  if (exec[cmd]) out.push({ label: u, desc: 'exécuter', run: () => { exec[cmd](); return true; } });
  for (const c of S.ctxs.filter((c) => c.coin.toUpperCase().startsWith(cmd === 'CHART' ? (args[0] || '') : u)).sort((a, b) => b.volUsd - a.volUsd).slice(0, 8)) out.push({ label: `CHART ${c.coin}`, desc: `${fmtPx(markOf(c.coin))} ${fmtPct(c.change24hPct, 1)}`, run: () => setSym(c.coin) });
  for (const [c, d] of CMDS) if (c.startsWith(cmd) && cmd !== c.split(' ')[0]) out.push({ label: c, desc: d, run: () => { $('#pal-in').value = c.split(' ')[0] + ' '; palRender(); return true; } });
  return out;
}
function palRender() { const items = palItems($('#pal-in').value); palSel = Math.min(palSel, Math.max(0, items.length - 1)); $('#pal-list').innerHTML = items.map((it, i) => `<div class="pal-i ${i === palSel ? 'on' : ''}" data-i="${i}"><span>${esc(it.label)}</span><span>${esc(it.desc)}</span></div>`).join(''); palRender.items = items; }
function palOpen() { $('#palette').hidden = false; $('#pal-in').value = ''; palSel = 0; palRender(); $('#pal-in').focus(); }
function palClose() { $('#palette').hidden = true; }
function palRun(i) { const it = palRender.items?.[i]; if (!it) return; if (it.run() !== true) return; if (!($('#pal-in').value.endsWith(' '))) palClose(); }
function showHelp() { $('#help').hidden = false; $('#help').innerHTML = `<div class="hb"><h3>AXON — COMMANDES &amp; RACCOURCIS</h3><p><kbd>Ctrl</kbd>+<kbd>K</kbd> ou <kbd>/</kbd> palette · <kbd>?</kbd> aide · <kbd>Esc</kbd> fermer / annuler l'outil</p><p><kbd>Alt</kbd>+<kbd>W</kbd> liste · <kbd>Alt</kbd>+<kbd>I</kbd> flux · <kbd>Alt</kbd>+<kbd>E</kbd> bas · <kbd>Alt</kbd>+<kbd>1…4</kbd> vues · <kbd>Ctrl</kbd>+<kbd>Z</kbd>/<kbd>Y</kbd> dessins · <kbd>Suppr</kbd> effacer le dessin choisi</p><table>${CMDS.map(([c, d]) => `<tr><td class="mono amb">${esc(c)}</td><td>${esc(d)}</td></tr>`).join('')}</table><p class="mut">Sources : Hyperliquid (cours, carnet, contextes), CoinGecko (capitalisation), alternative.me (Fear &amp; Greed), Yahoo Finance (titres), Coinbase (spot). Mode PAPER : aucun ordre réel.</p><p><button type="button" id="help-x">Fermer</button></p></div>`; $('#help-x').onclick = () => { $('#help').hidden = true; }; }

// ====================================================== espaces de travail & disposition
function wsState() { return { sym: S.sym, tf: S.tf, type: S.type, ind: S.ind, log: S.log, view: S.view, rtab: S.rtab, btab: S.btab, lw: S.lw, rw: S.rw, bh: S.bh, hide: S.hide }; }
function saveWs(name) { name = (name || '').trim().toLowerCase().slice(0, 24); if (!name) { toast('SAVE <nom>'); return; } const all = store.get('axon.ws', {}); all[name] = wsState(); store.set('axon.ws', all); toast(`Espace « ${name} » enregistré`); }
function loadWs(name) { name = (name || '').trim().toLowerCase(); const all = store.get('axon.ws', {}), w = all[name]; if (!w) { toast(`Aucun espace « ${name} » (${Object.keys(all).join(', ') || 'aucun'})`); return; } Object.assign(S, { type: w.type, ind: w.ind, log: w.log, rtab: w.rtab, btab: w.btab, lw: w.lw, rw: w.rw, bh: w.bh, hide: w.hide || {} }); chart.setIndicators(S.ind); chart.setType(S.type); chart.setLog(S.log); applyLayout(); renderRight(); renderBottom(); setView(w.view || 'chart'); S.tf = w.tf; setSym(w.sym); savePrefs(); toast(`Espace « ${name} » chargé`); }
const MN = [['chart', 'CHART'], ['watch', 'WATCH'], ['feed', 'FEED'], ['ops', 'OPS']];
function setMobile(k) { $('#app').dataset.m = k; $('#mnav').innerHTML = MN.map(([v, n]) => `<button type="button" data-m="${v}" aria-selected="${v === k}">${n}</button>`).join(''); setTimeout(() => { window.dispatchEvent(new Event('resize')); if (S.view === 'heat') renderHeat(); }, 30); }
function applyLayout() { const a = $('#app'); a.style.setProperty('--lw', `${S.lw}px`); a.style.setProperty('--rw', `${S.rw}px`); a.style.setProperty('--bh', `${S.bh}px`); a.classList.toggle('no-left', !!S.hide.left); a.classList.toggle('no-right', !!S.hide.right); a.classList.toggle('no-bottom', !!S.hide.bottom); }
function toggleHide(k) { S.hide[k] = !S.hide[k]; applyLayout(); savePrefs(); chart?.chart.timeScale().fitContent?.(); window.dispatchEvent(new Event('resize')); }
function splitter(id, axis, key, min, max, invert) {
  const el = $(id); el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag'); const start = axis === 'x' ? e.clientX : e.clientY, v0 = S[key];
    const mv = (ev) => { const d = (axis === 'x' ? ev.clientX : ev.clientY) - start; S[key] = Math.max(min, Math.min(max, v0 + (invert ? -d : d))); applyLayout(); }; const up = () => { el.classList.remove('drag'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); savePrefs(); if (S.view === 'heat') renderHeat(); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); });
}

// ====================================================== assemblage
function renderAll() { renderTop(); renderStatus(); renderWatch(); renderBar(); if (S.view === 'heat') renderHeat(); renderBottom(); if (S.rtab !== 'book') renderRight(); }
let started = false;
async function startApp() {
  if (started) return; started = true; applyLayout(); renderClocks(); renderTools(); renderViews(); initChart(); renderTop(); renderStatus(); renderWatch(); renderBar(); renderRight(); renderBottom();
  if (!S.map.has(S.sym)) S.sym = S.map.has('BTC') ? 'BTC' : S.ctxs[0]?.coin || 'BTC';
  setMobile('chart'); setView('chart'); await loadChart(); subscribeBook(); rebindFlow(); loadRv().then(renderTop); loadXv();
  setInterval(() => { if (liqDirty || S.rtab === 'flow') { if (S.rtab === 'flow' || S.rtab === 'liq') renderRight(); renderTop(); } if (liqDirty) { liqDirty = false; updateMarkers(); } }, 2000);
  $('#wl-body').setAttribute('role', 'listbox'); $('#wl-body').addEventListener('keydown', (e) => { const rows = [...$('#wl-body').querySelectorAll('.wl-row')], cur = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = rows[Math.max(0, Math.min(rows.length - 1, (cur < 0 ? (e.key === 'ArrowDown' ? -1 : rows.length) : cur) + (e.key === 'ArrowDown' ? 1 : -1)))]; n?.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); rows[e.key === 'Home' ? 0 : rows.length - 1]?.focus(); }
    else if ((e.key === 'Enter' || e.key === ' ') && cur >= 0) { e.preventDefault(); setSym(rows[cur].dataset.sym); }
  }); $('#wl-body').addEventListener('focus', (e) => { if (e.target === $('#wl-body')) ($('#wl-body').querySelector('.wl-row.sel') || $('#wl-body .wl-row'))?.focus(); });
  setInterval(spiderStep, 5000); if (A.on) { spiderWake(true); aLog('Clawd actif dès l\'ouverture (papier). STOP dans l\'onglet AGENTS pour le mettre en pause.'); } loadSrv(); pushInit(); setInterval(loadSrv, 60000); spiderRest(); $('#spider').addEventListener('click', () => { S.btab = 'agents'; savePrefs(); if (S.hide.bottom) toggleHide('bottom'); renderBottom(); }); setInterval(() => loadChain().then(() => { if (S.rtab === 'chain') renderRight(); renderTop(); }), 60000);
  setInterval(renderClocks, 1000); setInterval(tickUtc, 1000); setInterval(renderStatus, 2000);
  setInterval(loadCtx, 12000); setInterval(() => { loadBot().then(() => { renderBottom(); renderWatch(); }).catch(() => renderStatus()); }, 60000); setInterval(() => loadNews().then(() => { if (S.rtab === 'stream') renderRight(); }), 600000); setInterval(loadRv, 600000); setInterval(() => { if (S.rtab === 'xven') loadXv(); }, 6000);
  setInterval(() => { renderTop(); renderWatch(); if (S.btab === 'positions' || S.btab === 'agents') renderBottom(); const c = S.map.get(S.sym); if (c) renderBar(); }, 3000);
  window.addEventListener('resize', () => { if (S.view === 'heat') renderHeat(); if (S.view === 'depth') drawDepth(); });
  if (new URLSearchParams(location.search).has('debug')) window.__axon = { S, chart, sock };
}

document.addEventListener('click', (e) => {
  const t = e.target; let el;
  if ((el = t.closest('#mnav [data-m]'))) { setMobile(el.dataset.m); return; }
  if ((el = t.closest('[data-pin]'))) { const c = el.dataset.pin; S.pins = S.pins.includes(c) ? S.pins.filter((x) => x !== c) : [...S.pins, c]; savePrefs(); renderWatch(); e.stopPropagation(); return; }
  if ((el = t.closest('#wl-head [data-k]')) && el.dataset.k) { const k = el.dataset.k; S.sort = { k, d: S.sort.k === k ? -S.sort.d : k === 'coin' ? 1 : -1 }; renderWatch(); return; }
  if ((el = t.closest('[data-ag]'))) { agentCtl(el.dataset.ag); return; }
  if ((el = t.closest('[data-strat]'))) { A.sel = el.dataset.strat === A.sel ? 'all' : el.dataset.strat; renderBottom(); return; }
  if ((el = t.closest('[data-sym]'))) { setSym(el.dataset.sym); return; }
  if ((el = t.closest('[data-tf]'))) { setTf(el.dataset.tf); return; }
  if ((el = t.closest('[data-v]'))) { setView(el.dataset.v); return; }
  if ((el = t.closest('[data-r]'))) { S.rtab = el.dataset.r; savePrefs(); renderRight(); if (S.rtab === 'xven') loadXv(); return; }
  if ((el = t.closest('[data-b]'))) { S.btab = el.dataset.b; savePrefs(); renderBottom(); return; }
  if ((el = t.closest('[data-f]'))) { S.filter = el.dataset.f; renderRight(); return; }
  if ((el = t.closest('[data-t]'))) { chart.setTool(el.dataset.t); return; }
  if ((el = t.closest('[data-a]'))) { ({ undo: () => chart.doUndo(), redo: () => chart.doRedo(), clear: () => chart.clear() })[el.dataset.a]?.(); return; }
  if ((el = t.closest('[data-collapse]'))) { toggleHide(el.dataset.collapse); return; }
  if ((el = t.closest('[data-del-alert]'))) { S.alerts = S.alerts.filter((a) => a.id !== +el.dataset.delAlert); store.set('axon.alerts', S.alerts); chart.setAlerts(S.alerts.filter((a) => a.sym === S.sym)); renderBottom(); return; }
  if (t.closest('#ind-btn')) { indMenu(t.closest('#ind-btn')); return; }
  if (t.closest('#log-btn')) { setLog(); return; }
  if (t.closest('#liq-btn')) { S.liqMark = !S.liqMark; savePrefs(); updateMarkers(); renderBar(); return; }
  if ((el = t.closest('[data-rtab]'))) { S.rtab = el.dataset.rtab; savePrefs(); renderRight(); return; }
  if (t.closest('#fit-btn')) { chart.chart.timeScale().fitContent(); return; }
  if (t.closest('#fs-btn')) { chart.fullscreen(); return; }
  if (t.closest('#cmp-btn')) { if (S.cmp) { S.cmp = null; loadCompare(); renderBar(); } else palOpen(), ($('#pal-in').value = 'CMP '), palRender(); return; }
  if ((el = t.closest('.pal-i'))) { palRun(+el.dataset.i); return; }
  if (t.id === 'palette') palClose();
});
document.addEventListener('change', (e) => { if (e.target.id === 'type-sel') setType(e.target.value); });
document.addEventListener('input', (e) => { if (e.target.id === 'wl-search') { S.q = e.target.value; renderWatch(); } if (e.target.id === 'pal-in') { palSel = 0; palRender(); } });
document.addEventListener('keydown', (e) => {
  const inField = e.target.closest?.('input,textarea,select');
  if (e.target.id === 'pal-in') { if (e.key === 'Escape') palClose(); else if (e.key === 'ArrowDown') { palSel = Math.min(palSel + 1, (palRender.items?.length || 1) - 1); palRender(); e.preventDefault(); } else if (e.key === 'ArrowUp') { palSel = Math.max(0, palSel - 1); palRender(); e.preventDefault(); } else if (e.key === 'Enter') palRun(palSel); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palOpen(); return; }
  if (e.key === 'Escape') { $('#help').hidden = true; return; }
  if (inField) return;
  if (e.key === '/') { e.preventDefault(); palOpen(); return; } if (e.key === '?') { showHelp(); return; }
  if (e.altKey) { const k = e.key.toLowerCase(); if (k === 'w') toggleHide('left'); else if (k === 'i') toggleHide('right'); else if (k === 'e') toggleHide('bottom'); else if ('1234'.includes(k) && k) setView(VIEWS[+k - 1][0]); else return; e.preventDefault(); }
});

splitter('#split-left', 'x', 'lw', 200, 560, false); splitter('#split-right', 'x', 'rw', 240, 620, true); splitter('#split-bottom', 'y', 'bh', 90, 520, true);
boot();
