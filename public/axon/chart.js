// AXON — moteur de graphique : Lightweight Charts (Apache-2.0) + indicateurs calculés par lib/indicators.js + outils de dessin sur canevas.
// Les mises à jour en direct passent par series.update() : le zoom, la position et les dessins ne sont jamais réinitialisés.
import * as I from './lib/indicators.js';
import { px as fmtPx } from './lib/fmt.js';

const LWC = () => window.LightweightCharts;
const COL = { up: '#2ebd85', down: '#f6465d', grid: '#12171e', text: '#8b95a3', cross: '#4a5563', bg: '#07090c' };
export const INDICATORS = {
  sma: { label: 'SMA', params: { n: 20 }, color: '#e0b04c', pane: 0 }, ema: { label: 'EMA', params: { n: 50 }, color: '#4aa3df', pane: 0 },
  bb: { label: 'Bollinger', params: { n: 20, k: 2 }, color: '#8c7ae6', pane: 0 }, vwap: { label: 'VWAP (UTC day)', params: {}, color: '#e08a4c', pane: 0 },
  rsi: { label: 'RSI', params: { n: 14 }, color: '#c9a0ff', pane: 1 }, macd: { label: 'MACD', params: { fast: 12, slow: 26, sig: 9 }, color: '#4aa3df', pane: 1 },
  stoch: { label: 'Stoch RSI', params: { n: 14 }, color: '#e0b04c', pane: 1 }, obv: { label: 'OBV', params: {}, color: '#5ec8c8', pane: 1 }, atr: { label: 'ATR', params: { n: 14 }, color: '#e08a4c', pane: 1 },
};
export const TOOLS = { cursor: 'Pan', select: 'Edit', hline: 'H-line', vline: 'V-line', trend: 'Trend', channel: 'Channel', arrow: 'Arrow', rect: 'Zone', fib: 'Fib', fan: 'Fan', measure: 'Measure', position: 'Long/Short', text: 'Text', free: 'Pen', alert: 'Alert' };
const NEED = { hline: 1, vline: 1, text: 1, alert: 1, trend: 2, arrow: 2, rect: 2, fib: 2, fan: 2, measure: 2, position: 2, channel: 3, free: 0 };
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
const FAN = [1 / 8, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 8]; const FANL = ['1/8', '1/4', '1/3', '1/2', '1/1', '2/1', '3/1', '4/1', '8/1'];

export class AxonChart {
  setTheme(light) { const g = light ? '#e3e8ee' : COL.grid, t = light ? '#4a5563' : COL.text, bd = light ? '#c9d1db' : '#161b22', lb = light ? '#dfe5ec' : '#1b222b'; this.chart.applyOptions({ layout: { background: { color: light ? '#ffffff' : COL.bg }, textColor: t, panes: { separatorColor: bd } }, grid: { vertLines: { color: g }, horzLines: { color: g } }, crosshair: { vertLine: { labelBackgroundColor: lb }, horzLine: { labelBackgroundColor: lb } }, rightPriceScale: { borderColor: bd }, timeScale: { borderColor: bd } }); }
  constructor(el, { onLegend = () => {}, onNeedMore = () => {}, onDrawings = () => {}, onAlert = () => {} } = {}) {
    this.el = el; this.cb = { onLegend, onNeedMore, onDrawings, onAlert };
    this.candles = []; this.type = 'candles'; this.barSec = 60; this.ind = {}; this.indSeries = []; this.log = false; this.auto = true;
    this.drawings = []; this.undo = []; this.redo = []; this.tool = 'cursor'; this.pending = []; this.sel = null; this.alerts = []; this.alertLines = []; this.cmp = null;
    this.dirty = true; this.key = '';
    const L = LWC();
    this.chart = L.createChart(el, {
      autoSize: true, layout: { background: { color: COL.bg }, textColor: COL.text, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 11, panes: { separatorColor: '#161b22' } },
      grid: { vertLines: { color: COL.grid }, horzLines: { color: COL.grid } }, crosshair: { mode: 0, vertLine: { color: COL.cross, labelBackgroundColor: '#1b222b' }, horzLine: { color: COL.cross, labelBackgroundColor: '#1b222b' } },
      rightPriceScale: { borderColor: '#161b22', scaleMargins: { top: 0.06, bottom: 0.2 } }, timeScale: { borderColor: '#161b22', timeVisible: true, secondsVisible: true, rightOffset: 6 },
      localization: { priceFormatter: fmtPx },
    });
    this.makeMain();
    this.chart.subscribeCrosshairMove((p) => this.onCross(p));
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { this.dirty = true; if (r && r.from < 12 && this.candles.length) this.cb.onNeedMore(); });
    this.canvas = document.createElement('canvas'); this.canvas.className = 'ax-draw'; el.appendChild(this.canvas);
    this.ctx2 = this.canvas.getContext('2d');
    this.canvas.addEventListener('pointerdown', (e) => this.down(e)); this.canvas.addEventListener('pointermove', (e) => this.move(e)); window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('keydown', (e) => { if (e.target.closest?.('input,textarea,select')) return; if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel != null) { this.remove(this.sel); e.preventDefault(); } if (e.key === 'Escape') { this.pending = []; this.setTool('cursor'); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.shiftKey ? this.doRedo() : this.doUndo(); e.preventDefault(); } });
    const loop = () => { this.frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    new ResizeObserver(() => { this.dirty = true; }).observe(el);
  }

  // ---------- séries
  makeMain() {
    const L = LWC(); if (this.main) { this.chart.removeSeries(this.main); this.main = null; }
    const t = this.type, base = { priceLineVisible: true, lastValueVisible: true };
    if (t === 'line') this.main = this.chart.addSeries(L.LineSeries, { ...base, color: '#4aa3df', lineWidth: 2 });
    else if (t === 'area') this.main = this.chart.addSeries(L.AreaSeries, { ...base, lineColor: '#4aa3df', topColor: 'rgba(74,163,223,.25)', bottomColor: 'rgba(74,163,223,0)', lineWidth: 2 });
    else if (t === 'ohlc') this.main = this.chart.addSeries(L.BarSeries, { ...base, upColor: COL.up, downColor: COL.down });
    else this.main = this.chart.addSeries(L.CandlestickSeries, { ...base, upColor: COL.up, downColor: COL.down, borderUpColor: COL.up, borderDownColor: COL.down, wickUpColor: COL.up, wickDownColor: COL.down });
    if (!this.vol) { this.vol = this.chart.addSeries(L.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false }); this.chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } }); }
    this.markerApi = null; this.paintMain(); this.applyMarkers();
  }
  /** Repères sur les bougies (liquidations) : [{ time, position, color, shape, text }]. */
  setMarkers(list) { this.markers = (list || []).slice().sort((x, y) => x.time - y.time); this.applyMarkers(); }
  applyMarkers() { const L = LWC(); if (!L.createSeriesMarkers) return; try { if (!this.markerApi) this.markerApi = L.createSeriesMarkers(this.main, this.markers || []); else this.markerApi.setMarkers(this.markers || []); } catch { /* repères indisponibles : le graphique reste correct */ } }
  shaped() { return this.type === 'ha' ? I.heikinAshi(this.candles) : this.candles; }
  barPoint(c) { return (this.type === 'line' || this.type === 'area') ? { time: c.time, value: c.close } : { time: c.time, open: c.open, high: c.high, low: c.low, close: c.close }; }
  paintMain() { this.main.setData(this.shaped().map((c) => this.barPoint(c))); this.vol.setData(this.candles.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? 'rgba(46,189,133,.35)' : 'rgba(246,70,93,.35)' }))); }
  setType(t) { this.type = t; this.makeMain(); this.renderInd(); this.dirty = true; }

  /** Remplace toutes les données (changement de crypto ou d'unité) : la vue est recadrée. */
  setData(candles, { barSec, key }) {
    this.candles = candles.slice(); this.barSec = barSec; this.key = key; this.paintMain(); this.renderInd();
    this.chart.timeScale().fitContent(); this.chart.timeScale().scrollToPosition(6, false); this.dirty = true;
  }
  /** Ajoute des bougies plus anciennes sans déplacer ce que l'utilisateur regarde. */
  prepend(older) {
    if (!older.length) return 0; const r = this.chart.timeScale().getVisibleLogicalRange(), first = this.candles[0]?.time ?? Infinity;
    const add = older.filter((c) => c.time < first); if (!add.length) return 0;
    this.candles = [...add, ...this.candles]; this.paintMain(); this.renderInd();
    if (r) this.chart.timeScale().setVisibleLogicalRange({ from: r.from + add.length, to: r.to + add.length }); this.dirty = true; return add.length;
  }
  /** Mise à jour incrémentale : la bougie en cours ou une nouvelle. */
  update(c) {
    const last = this.candles[this.candles.length - 1];
    if (last && c.time < last.time) return; // on ne remonte jamais le temps dans le graphique
    if (last && c.time === last.time) this.candles[this.candles.length - 1] = c; else this.candles.push(c);
    const sh = this.type === 'ha' ? I.heikinAshi(this.candles.slice(-3)).at(-1) : c;
    this.main.update(this.barPoint(this.type === 'ha' ? { ...sh, time: c.time } : c)); this.vol.update({ time: c.time, value: c.volume, color: c.close >= c.open ? 'rgba(46,189,133,.35)' : 'rgba(246,70,93,.35)' });
    if (!this.indTimer) this.indTimer = setTimeout(() => { this.indTimer = null; this.renderInd(true); }, 400);
    this.dirty = true;
  }
  // ---------- indicateurs
  setIndicators(cfg) { this.ind = cfg; this.renderInd(); }
  renderInd() {
    const L = LWC(); for (const s of this.indSeries) { try { this.chart.removeSeries(s); } catch { /* déjà retirée */ } } this.indSeries = []; this.legendDefs = [];
    try { while (this.chart.panes().length > 1) this.chart.removePane(this.chart.panes().length - 1); } catch { /* version sans removePane */ }
    const c = this.candles, closes = c.map((x) => x.close), T = c.map((x) => x.time); if (c.length < 2) return;
    const line = (vals, color, pane = 0, extra = {}, label = null) => { if (label) { const m = new Map(); vals.forEach((v, i) => { if (v != null) m.set(T[i], v); }); this.legendDefs.push({ label, color, m }); } const s = this.chart.addSeries(L.LineSeries, { color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra }, pane); s.setData(vals.map((v, i) => (v == null ? null : { time: T[i], value: v })).filter(Boolean)); this.indSeries.push(s); return s; };
    const p = (k) => ({ ...INDICATORS[k].params, ...(this.ind[k]?.params || {}) }), on = (k) => !!this.ind[k]?.on, col = (k) => this.ind[k]?.color || INDICATORS[k].color;
    let pane = 0;
    if (on('sma')) line(I.sma(closes, p('sma').n), col('sma'), 0, {}, `SMA${p('sma').n}`); if (on('ema')) line(I.ema(closes, p('ema').n), col('ema'), 0, {}, `EMA${p('ema').n}`);
    if (on('bb')) { const b = I.bollinger(closes, p('bb').n, p('bb').k); line(b.upper, col('bb'), 0, {}, 'BB↑'); line(b.mid, col('bb'), 0, { lineStyle: 2 }); line(b.lower, col('bb'), 0, {}, 'BB↓'); }
    if (on('vwap')) line(I.vwap(c), col('vwap'), 0, { lineStyle: 1 }, 'VWAP');
    const add = (fn) => { pane++; fn(pane); };
    if (on('rsi')) add((k) => { const s = line(I.rsi(closes, p('rsi').n), col('rsi'), k, { lastValueVisible: true }, `RSI${p('rsi').n}`); s.createPriceLine({ price: 70, color: '#3a4350', lineWidth: 1, lineStyle: 2 }); s.createPriceLine({ price: 30, color: '#3a4350', lineWidth: 1, lineStyle: 2 }); });
    if (on('macd')) add((k) => { const m = I.macd(closes, p('macd').fast, p('macd').slow, p('macd').sig); const h = this.chart.addSeries(L.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, k); h.setData(m.hist.map((v, i) => (v == null ? null : { time: T[i], value: v, color: v >= 0 ? 'rgba(46,189,133,.5)' : 'rgba(246,70,93,.5)' })).filter(Boolean)); this.indSeries.push(h); line(m.line, '#4aa3df', k, {}, 'DIF'); line(m.signal, '#e0b04c', k, {}, 'DEA'); this.legendDefs.push({ label: 'MACD', color: '#8b95a3', m: new Map(m.hist.map((v, i) => [T[i], v]).filter((x) => x[1] != null)) }); });
    if (on('stoch')) add((k) => { const s = I.stochRsi(closes, p('stoch').n); line(s.k, '#4aa3df', k, {}, 'StK'); line(s.d, '#e0b04c', k, {}, 'StD'); });
    if (on('obv')) add((k) => line(I.obv(c), col('obv'), k, {}, 'OBV')); if (on('atr')) add((k) => line(I.atr(c, p('atr').n), col('atr'), k, { lastValueVisible: true }, `ATR${p('atr').n}`));
    try { const ps = this.chart.panes(); for (let i = 1; i < ps.length; i++) ps[i].setHeight(90); } catch { /* facultatif */ }
    this.paintCompare(); this.dirty = true;
  }
  /** Valeurs des indicateurs à l'instant t (ou la dernière bougie) pour la légende. */
  indLegend(t) { const tt = t ?? this.candles[this.candles.length - 1]?.time; return (this.legendDefs || []).map((d) => ({ label: d.label, color: d.color, v: d.m.get(tt) })).filter((x) => x.v != null); }
  setCompare(candles, label) {
    if (this.cmp) { try { this.chart.removeSeries(this.cmp.series); } catch { /* retirée */ } this.cmp = null; }
    if (!candles) { this.chart.priceScale('right').applyOptions({ mode: this.log ? 1 : 0 }); return; }
    this.cmp = { candles, label, series: this.chart.addSeries(LWC().LineSeries, { color: '#e0b04c', lineWidth: 1.5, priceLineVisible: false, title: label }) }; this.paintCompare();
    this.chart.priceScale('right').applyOptions({ mode: 2 }); // pourcentage : les deux courbes sont comparées au même point de départ
  }
  paintCompare() { if (this.cmp) this.cmp.series.setData(this.cmp.candles.map((c) => ({ time: c.time, value: c.close }))); }
  setLog(b) { this.log = b; if (!this.cmp) this.chart.priceScale('right').applyOptions({ mode: b ? 1 : 0 }); this.dirty = true; }
  setAuto(b) { this.auto = b; this.chart.priceScale('right').applyOptions({ autoScale: b }); }

  onCross(p) {
    const c = p?.time != null ? this.candles.find((x) => x.time === p.time) : this.candles[this.candles.length - 1];
    const prev = c ? this.candles[this.candles.indexOf(c) - 1] : null; this.cb.onLegend(c ? { ...c, chg: prev ? (c.close / prev.close - 1) * 100 : null, live: p?.time == null } : null); this.crossPoint = p?.point || null;
  }

  // ---------- conversions temps/prix <-> pixels (extrapolées au-delà des données, sans inventer de bougies)
  idxOf(t) { const c = this.candles; if (!c.length) return null; if (t <= c[0].time) return (t - c[0].time) / this.barSec; if (t >= c[c.length - 1].time) return c.length - 1 + (t - c[c.length - 1].time) / this.barSec; let lo = 0, hi = c.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; c[m].time <= t ? (lo = m) : (hi = m); } return lo + (t - c[lo].time) / (c[hi].time - c[lo].time); }
  timeOf(i) { const c = this.candles; if (!c.length) return null; if (i <= 0) return c[0].time + i * this.barSec; if (i >= c.length - 1) return c[c.length - 1].time + (i - (c.length - 1)) * this.barSec; const lo = Math.floor(i); return c[lo].time + (i - lo) * (c[lo + 1].time - c[lo].time); }
  X(t) { const i = this.idxOf(t); return i == null ? null : this.chart.timeScale().logicalToCoordinate(i); }
  Y(price) { return this.main.priceToCoordinate(price); }
  tAt(x) { const i = this.chart.timeScale().coordinateToLogical(x); return i == null ? null : Math.round(this.timeOf(i)); }
  pAt(y) { return this.main.coordinateToPrice(y); }

  // ---------- outils de dessin
  setTool(t) { this.tool = t; this.pending = []; this.free = null; this.canvas.style.pointerEvents = t === 'cursor' ? 'none' : 'auto'; this.canvas.style.cursor = t === 'select' ? 'default' : 'crosshair'; this.dirty = true; this.cb.onDrawings(this.drawings, this.tool); }
  setDrawings(list) { this.drawings = list || []; this.sel = null; this.undo = []; this.redo = []; this.dirty = true; this.cb.onDrawings(this.drawings, this.tool); }
  commit() { this.cb.onDrawings(this.drawings, this.tool); this.dirty = true; }
  push(d) { this.undo.push(JSON.stringify(this.drawings)); this.redo = []; this.drawings = [...this.drawings, { ...d, id: Date.now() + Math.random() }]; this.sel = this.drawings.at(-1).id; this.commit(); }
  remove(id) { this.undo.push(JSON.stringify(this.drawings)); this.drawings = this.drawings.filter((d) => d.id !== id); this.sel = null; this.commit(); }
  clear() { if (!this.drawings.length) return; this.undo.push(JSON.stringify(this.drawings)); this.drawings = []; this.sel = null; this.commit(); }
  doUndo() { if (!this.undo.length) return; this.redo.push(JSON.stringify(this.drawings)); this.drawings = JSON.parse(this.undo.pop()); this.sel = null; this.commit(); }
  doRedo() { if (!this.redo.length) return; this.undo.push(JSON.stringify(this.drawings)); this.drawings = JSON.parse(this.redo.pop()); this.sel = null; this.commit(); }
  pt(e) { const r = this.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let price = this.pAt(y); const t = this.tAt(x);
    if (e.shiftKey === false && price != null && t != null) { const c = this.candles.find((k) => k.time >= t); if (c && Math.abs(this.Y(c.high) - y) < 8) price = c.high; else if (c && Math.abs(this.Y(c.low) - y) < 8) price = c.low; } // aimant sur les extrêmes de la bougie
    return { t, p: price, x, y }; }
  down(e) {
    const q = this.pt(e); if (q.t == null || q.p == null) return;
    if (this.tool === 'select') { const hit = this.hit(q.x, q.y); this.sel = hit?.id ?? null; this.moving = hit ? { id: hit.id, t: q.t, p: q.p, snap: JSON.stringify(this.drawings) } : null; this.dirty = true; return; }
    if (this.tool === 'alert') { this.cb.onAlert(q.p); this.setTool('cursor'); return; }
    if (this.tool === 'free') { this.free = { type: 'free', pts: [{ t: q.t, p: q.p }] }; return; }
    this.pending.push({ t: q.t, p: q.p });
    if (this.pending.length >= NEED[this.tool]) {
      const d = { type: this.tool, pts: this.pending.slice() }; if (this.tool === 'text') d.text = (prompt('Text') || '').slice(0, 80); if (this.tool !== 'text' || d.text) this.push(d); this.pending = []; this.setTool('cursor');
    }
    this.dirty = true;
  }
  move(e) {
    const q = this.pt(e); this.cursorPt = q;
    if (this.free) { this.free.pts.push({ t: q.t, p: q.p }); this.dirty = true; return; }
    if (this.moving && q.t != null) { const m = this.moving, d = this.drawings.find((x) => x.id === m.id); if (d) { const dt = q.t - m.t, dp = q.p - m.p; const base = JSON.parse(m.snap).find((x) => x.id === m.id); d.pts = base.pts.map((p) => ({ t: p.t + dt, p: p.p + dp })); this.dirty = true; } return; }
    if (this.pending.length) this.dirty = true;
  }
  up() { if (this.free) { if (this.free.pts.length > 2) this.push({ type: 'free', pts: this.free.pts.filter((_, i) => i % 2 === 0) }); this.free = null; this.setTool('cursor'); } if (this.moving) { this.undo.push(this.moving.snap); this.redo = []; this.moving = null; this.commit(); } }
  hit(x, y) {
    const dist = (d) => {
      const P = d.pts.map((p) => ({ x: this.X(p.t), y: this.Y(p.p) })); if (P.some((p) => p.x == null || p.y == null)) return 1e9;
      const seg = (a, b) => { const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy || 1; let t = ((x - a.x) * vx + (y - a.y) * vy) / l; t = Math.max(0, Math.min(1, t)); return Math.hypot(a.x + t * vx - x, a.y + t * vy - y); };
      if (d.type === 'hline') return Math.abs(P[0].y - y); if (d.type === 'vline') return Math.abs(P[0].x - x); if (d.type === 'text') return Math.hypot(P[0].x - x, P[0].y - y);
      if (d.type === 'rect' || d.type === 'position') { const l = Math.min(P[0].x, P[1].x), r = Math.max(P[0].x, P[1].x), t = Math.min(P[0].y, P[1].y), b = Math.max(P[0].y, P[1].y); return x >= l && x <= r && y >= t - 40 && y <= b + 40 ? 0 : 1e9; }
      if (d.type === 'fan') { const dx = P[1].x - P[0].x; if (!dx) return 1e9; let m = 1e9; for (const f of FAN) { const sl = ((P[1].y - P[0].y) / dx) * f; m = Math.min(m, Math.abs(P[0].y + sl * (x - P[0].x) - y)); } return (dx > 0 ? x >= P[0].x : x <= P[0].x) ? m : 1e9; }
      if (d.type === 'fib') { const l = Math.min(P[0].x, P[1].x), r = Math.max(P[0].x, P[1].x); if (x < l - 4 || x > r + 4) return 1e9; return Math.min(...FIB.map((f) => Math.abs(this.Y(d.pts[1].p + (d.pts[0].p - d.pts[1].p) * f) - y))); }
      let m = 1e9; for (let i = 0; i < P.length - 1; i++) m = Math.min(m, seg(P[i], P[i + 1])); if (d.type === 'channel' && P[2]) { const off = P[2].y - (P[0].y + (P[1].y - P[0].y) * ((P[2].x - P[0].x) / (P[1].x - P[0].x || 1))); m = Math.min(m, seg({ x: P[0].x, y: P[0].y + off }, { x: P[1].x, y: P[1].y + off })); } return m;
    };
    let best = null, bd = 9; for (const d of [...this.drawings].reverse()) { const v = dist(d); if (v < bd) { bd = v; best = d; } } return best;
  }
  frame() {
    const el = this.el, w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
    const lr = this.chart.timeScale().getVisibleLogicalRange(), sig = `${w}x${h}|${lr?.from?.toFixed(2)}|${lr?.to?.toFixed(2)}|${this.Y(this.candles.at(-1)?.close ?? 0)?.toFixed?.(1)}|${this.Y((this.candles.at(-1)?.close ?? 1) * 1.01)?.toFixed?.(1)}`;
    if (!this.dirty && sig === this.lastSig) return; this.lastSig = sig; this.dirty = false;
    const dpr = window.devicePixelRatio || 1; if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) { this.canvas.width = w * dpr; this.canvas.height = h * dpr; this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`; }
    const g = this.ctx2; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.font = '11px ui-monospace, Menlo, monospace';
    const plotW = w - 56, plotH = this.chart.panes?.()[0]?.getHeight?.() ?? h - 24; g.save(); g.beginPath(); g.rect(0, 0, plotW, plotH); g.clip();
    for (const d of this.drawings) this.paint(g, d, d.id === this.sel, plotW);
    if (this.free) this.paint(g, this.free, true, plotW);
    if (this.pending.length && this.cursorPt && this.cursorPt.p != null) this.paint(g, { type: this.tool, pts: [...this.pending, { t: this.cursorPt.t, p: this.cursorPt.p }].slice(0, NEED[this.tool] || 2).concat(this.pending.length === 1 && NEED[this.tool] === 3 ? [{ t: this.cursorPt.t, p: this.cursorPt.p }] : []) }, true, plotW, true);
    g.restore();
  }
  paint(g, d, selected, W, ghost = false) {
    const P = d.pts.map((p) => ({ x: this.X(p.t), y: this.Y(p.p), p: p.p, t: p.t })); if (P.some((p) => p.x == null || p.y == null)) return;
    const col = selected ? '#ffffff' : d.type === 'position' ? '#ffffff' : '#e0b04c'; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = selected ? 2 : 1.2; g.globalAlpha = ghost ? 0.6 : 1; g.setLineDash([]);
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    const label = (txt, x, y, c = col) => { g.fillStyle = 'rgba(7,9,12,.8)'; const wd = g.measureText(txt).width + 6; g.fillRect(x, y - 11, wd, 14); g.fillStyle = c; g.fillText(txt, x + 3, y); };
    if (d.type === 'hline') { line(0, P[0].y, W, P[0].y); label(fmtPx(P[0].p), W - 64, P[0].y - 2); }
    else if (d.type === 'vline') line(P[0].x, 0, P[0].x, 4000);
    else if (d.type === 'text') { g.font = '12px sans-serif'; label(d.text || '', P[0].x, P[0].y); g.font = '11px ui-monospace, Menlo, monospace'; }
    else if (d.type === 'free') { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); }
    else if (d.type === 'trend' || d.type === 'arrow') { line(P[0].x, P[0].y, P[1].x, P[1].y); if (d.type === 'arrow') { const a = Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x); g.beginPath(); g.moveTo(P[1].x, P[1].y); g.lineTo(P[1].x - 10 * Math.cos(a - 0.4), P[1].y - 10 * Math.sin(a - 0.4)); g.lineTo(P[1].x - 10 * Math.cos(a + 0.4), P[1].y - 10 * Math.sin(a + 0.4)); g.closePath(); g.fill(); } }
    else if (d.type === 'channel') { line(P[0].x, P[0].y, P[1].x, P[1].y); if (P[2]) { const off = P[2].y - (P[0].y + (P[1].y - P[0].y) * ((P[2].x - P[0].x) / (P[1].x - P[0].x || 1))); line(P[0].x, P[0].y + off, P[1].x, P[1].y + off); g.globalAlpha *= 0.12; g.beginPath(); g.moveTo(P[0].x, P[0].y); g.lineTo(P[1].x, P[1].y); g.lineTo(P[1].x, P[1].y + off); g.lineTo(P[0].x, P[0].y + off); g.fill(); } }
    else if (d.type === 'rect') { g.globalAlpha *= 0.18; g.fillRect(P[0].x, P[0].y, P[1].x - P[0].x, P[1].y - P[0].y); g.globalAlpha = ghost ? 0.6 : 1; g.strokeRect(P[0].x, P[0].y, P[1].x - P[0].x, P[1].y - P[0].y); }
    else if (d.type === 'fib') { const hi = d.pts[0].p, lo = d.pts[1].p; for (const f of FIB) { const pr = lo + (hi - lo) * f, y = this.Y(pr); if (y == null) continue; g.setLineDash(f > 1 ? [4, 4] : []); line(Math.min(P[0].x, P[1].x), y, Math.max(P[0].x, P[1].x), y); label(`${(f * 100).toFixed(1)}% · ${fmtPx(pr)}`, Math.max(P[0].x, P[1].x) + 4, y + 4); } }
    else if (d.type === 'fan') { const dx = P[1].x - P[0].x, dy = P[1].y - P[0].y; if (!dx) return; for (let i = 0; i < FAN.length; i++) { const slope = (dy / dx) * FAN[i], x2 = dx > 0 ? W : 0, y2 = P[0].y + slope * (x2 - P[0].x); g.globalAlpha = FAN[i] === 1 ? 1 : 0.75; line(P[0].x, P[0].y, x2, y2); const lx = dx > 0 ? Math.min(W - 40, P[0].x + (W - P[0].x) * 0.55) : Math.max(4, P[0].x * 0.45); label(FANL[i], lx, P[0].y + slope * (lx - P[0].x)); } g.globalAlpha = 1; }
    else if (d.type === 'measure') { line(P[0].x, P[0].y, P[1].x, P[1].y); const dp = d.pts[1].p - d.pts[0].p, bars = Math.round(((d.pts[1].t - d.pts[0].t) / this.barSec)); label(`${dp >= 0 ? '+' : ''}${fmtPx(dp)} (${((dp / d.pts[0].p) * 100).toFixed(2)}%) · ${bars} bars`, (P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2); }
    else if (d.type === 'position') {
      const entry = d.pts[0].p, stop = d.pts[1].p, risk = Math.abs(entry - stop), long = stop < entry, tp = long ? entry + 2 * risk : entry - 2 * risk, x1 = Math.min(P[0].x, P[1].x), x2 = x1 + Math.max(120, Math.abs(P[1].x - P[0].x));
      const yS = this.Y(stop), yT = this.Y(tp), yE = P[0].y; g.globalAlpha = 0.18; g.fillStyle = COL.down; g.fillRect(x1, Math.min(yE, yS), x2 - x1, Math.abs(yS - yE)); g.fillStyle = COL.up; g.fillRect(x1, Math.min(yE, yT), x2 - x1, Math.abs(yT - yE)); g.globalAlpha = 1;
      g.strokeStyle = '#8b95a3'; line(x1, yE, x2, yE); label(`${long ? 'LONG' : 'SHORT'} ${fmtPx(entry)} · stop ${fmtPx(stop)} (${((risk / entry) * 100).toFixed(2)}%) · target 2R ${fmtPx(tp)}`, x1 + 4, yE - 4, '#fff');
    }
    if (selected && !ghost) { g.fillStyle = '#fff'; for (const p of P) g.fillRect(p.x - 3, p.y - 3, 6, 6); }
    g.globalAlpha = 1;
  }

  // ---------- alertes de prix (lignes sur le graphique)
  setAlerts(list) { for (const l of this.alertLines) { try { this.main.removePriceLine(l); } catch { /* retirée */ } } this.alertLines = (list || []).filter((a) => !a.done).map((a) => this.main.createPriceLine({ price: a.price, color: '#e0b04c', lineWidth: 1, lineStyle: 3, axisLabelVisible: true, title: `ALERT ${a.dir === 'above' ? '▲' : '▼'}` })); }
  fullscreen() { const t = this.el.closest('.ax-center'); if (document.fullscreenElement) document.exitFullscreen(); else t?.requestFullscreen?.(); }
}
