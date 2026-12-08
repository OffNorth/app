import { ema, atr } from './indicators.js';
export const CFG = { equity0: 100000, riskPct: 0.005, maxOpen: 3, maxLev: 3, feeRate: 0.00045, slipBps: 1, stopAtr: 1.5, rr: 2, dailyLossPct: 0.02, cooldownSec: 3600, minVolUsd: 50e6, fundingBlockAnn: 80, cascadeUsd: 2e6, maxHoldSec: 86400, minStopPct: 0.002, maxStopPct: 0.06 };
const last = (a) => a[a.length - 1];
const closedOf = (candles) => (candles || []).slice(0, -1);
export const CFG_TREND = { maxHoldSec: 60 * 86400, cooldownSec: 4 * 3600, minStopPct: 0.005, maxStopPct: 0.2 };
const MOM_N = 180, MOM_THR = 0.1;
const mkTrend = (side, px, a, why, k = 4, trailOn = true) => { const dist = k * a, sp = dist / px; if (!(sp >= CFG_TREND.minStopPct && sp <= CFG_TREND.maxStopPct)) return { none: `stop hors bornes (${(sp * 100).toFixed(2)} % du prix)` }; const dir = side === 'long' ? 1 : -1; return { side, entry: px, stop: px - dir * dist, target: null, trail: trailOn ? dist : null, maxHoldSec: CFG_TREND.maxHoldSec, atr: a, why: [...why, `${trailOn ? 'stop suiveur' : 'stop fixe'} ${k}×ATR, sortie sur signal contraire`] }; };
export function sigMomentum(candles, ctx) {
  const c = closedOf(candles); if (c.length < MOM_N + 20) return { none: `historique insuffisant (${c.length} bougies 4 h, ${MOM_N + 20} requises)` };
  const n = c.length - 1, r = c[n].close / c[n - MOM_N].close - 1, r0 = c[n - 1].close / c[n - 1 - MOM_N].close - 1, a = last(atr(c, 14)); if (a == null) return { none: 'indicateurs indisponibles' };
  const side = r > MOM_THR && r0 <= MOM_THR ? 'long' : r < -MOM_THR && r0 >= -MOM_THR ? 'short' : null;
  if (!side) return { none: `pas de franchissement du seuil ±10 % (rendement 30 j ${(r * 100).toFixed(1)} %)` };
  return mkTrend(side, ctx.price, a, [`rendement 30 j ${(r * 100).toFixed(1)} % (seuil ±10 %)`]);
}
export const exitMomentum = (candles, side) => { const c = closedOf(candles); if (c.length < MOM_N + 2) return null; const r = c[c.length - 1].close / c[c.length - 1 - MOM_N].close - 1; return side === 'long' ? r < 0 && `rendement 30 j repassé négatif (${(r * 100).toFixed(1)} %)` : r > 0 && `rendement 30 j repassé positif (+${(r * 100).toFixed(1)} %)`; };
export function sigEma200(candles, ctx) {
  const c = closedOf(candles); if (c.length < 260) return { none: `historique insuffisant (${c.length} bougies 4 h, 260 requises)` };
  const cl = c.map((x) => x.close), e50 = ema(cl, 50), e200 = ema(cl, 200), n = cl.length - 1, a = last(atr(c, 14)); if ([e50[n], e200[n], e50[n - 1], a].some((v) => v == null)) return { none: 'indicateurs indisponibles' };
  const side = e50[n] > e200[n] && cl[n] > e50[n] && cl[n - 1] <= e50[n - 1] ? 'long' : e50[n] < e200[n] && cl[n] < e50[n] && cl[n - 1] >= e50[n - 1] ? 'short' : null;
  if (!side) return { none: `pas de reprise de l'EMA50 dans le sens de la tendance (EMA50 ${e50[n] > e200[n] ? '>' : '<'} EMA200)` };
  return mkTrend(side, ctx.price, a, [`EMA50 ${side === 'long' ? '>' : '<'} EMA200, clôture repassée ${side === 'long' ? 'au-dessus' : 'sous'} l'EMA50`]);
}
export const exitEma200 = (candles, side) => { const c = closedOf(candles); if (c.length < 210) return null; const cl = c.map((x) => x.close), e200 = last(ema(cl, 200)), k = last(cl); return side === 'long' ? k < e200 && 'clôture sous l\'EMA200' : k > e200 && 'clôture au-dessus de l\'EMA200'; };
export function sigDonchian(candles, ctx) {
  const c = closedOf(candles); if (c.length < 260) return { none: `historique insuffisant (${c.length} bougies 4 h, 260 requises)` };
  const n = c.length - 1, prev = c.slice(n - 240, n), hi = Math.max(...prev.map((x) => x.high)), lo = Math.min(...prev.map((x) => x.low)), a = last(atr(c, 14)); if (a == null) return { none: 'indicateurs indisponibles' };
  const side = c[n].close > hi ? 'long' : c[n].close < lo ? 'short' : null; if (!side) return { none: `dans le canal 40 j (${lo.toFixed(4)} – ${hi.toFixed(4)})` };
  return mkTrend(side, ctx.price, a, [`clôture ${side === 'long' ? 'au-dessus du plus haut' : 'sous le plus bas'} des 40 derniers jours`], 3, true);
}
export const exitDonchian = (candles, side) => { const c = closedOf(candles); if (c.length < 130) return null; const n = c.length - 1, w = c.slice(n - 120, n), k = c[n].close; return side === 'long' ? k < Math.min(...w.map((x) => x.low)) && 'clôture sous le plus bas des 20 derniers jours' : k > Math.max(...w.map((x) => x.high)) && 'clôture au-dessus du plus haut des 20 derniers jours'; };
export function supertrendDir(c, n = 10, mult = 3) {
  const a = atr(c, n), dir = new Array(c.length).fill(0); let fu = 0, fl = 0, d = 1;
  for (let i = n; i < c.length; i++) { const hl2 = (c[i].high + c[i].low) / 2, bu = hl2 + mult * a[i], bl = hl2 - mult * a[i]; if (i === n) { fu = bu; fl = bl; } else { fu = bu < fu || c[i - 1].close > fu ? bu : fu; fl = bl > fl || c[i - 1].close < fl ? bl : fl; } if (d === 1 && c[i].close < fl) d = -1; else if (d === -1 && c[i].close > fu) d = 1; dir[i] = d; }
  return dir;
}
export function sigSupertrend(candles, ctx) {
  const c = closedOf(candles); if (c.length < 70) return { none: `historique insuffisant (${c.length} bougies 1 j, 70 requises)` };
  const d = supertrendDir(c), n = c.length - 1, a = last(atr(c, 14)); if (a == null) return { none: 'indicateurs indisponibles' };
  const side = d[n] === 1 && d[n - 1] === -1 ? 'long' : d[n] === -1 && d[n - 1] === 1 ? 'short' : null; if (!side) return { none: `pas de retournement du Supertrend (actuellement ${d[n] === 1 ? 'haussier' : 'baissier'})` };
  return mkTrend(side, ctx.price, a, [`Supertrend 1 j retourné à la ${side === 'long' ? 'hausse' : 'baisse'}`], 3, false);
}
export const exitSupertrend = (candles, side) => { const c = closedOf(candles); if (c.length < 70) return null; const d = supertrendDir(c)[c.length - 1]; return side === 'long' ? d === -1 && 'Supertrend retourné à la baisse' : d === 1 && 'Supertrend retourné à la hausse'; };
export function sigEma2050(candles, ctx) {
  const c = closedOf(candles); if (c.length < 70) return { none: `historique insuffisant (${c.length} bougies 1 j, 70 requises)` };
  const cl = c.map((x) => x.close), e20 = ema(cl, 20), e50 = ema(cl, 50), n = cl.length - 1, a = last(atr(c, 14)); if ([e20[n], e50[n], e20[n - 1], e50[n - 1], a].some((v) => v == null)) return { none: 'indicateurs indisponibles' };
  const side = e20[n] > e50[n] && e20[n - 1] <= e50[n - 1] ? 'long' : e20[n] < e50[n] && e20[n - 1] >= e50[n - 1] ? 'short' : null; if (!side) return { none: `pas de croisement EMA20/EMA50 (EMA20 ${e20[n] > e50[n] ? '>' : '<'} EMA50)` };
  return mkTrend(side, ctx.price, a, [`EMA20 croise ${side === 'long' ? 'au-dessus' : 'sous'} l'EMA50 (1 j)`], 3, true);
}
export const exitEma2050 = (candles, side) => { const c = closedOf(candles); if (c.length < 70) return null; const cl = c.map((x) => x.close), e20 = last(ema(cl, 20)), e50 = last(ema(cl, 50)); return side === 'long' ? e20 < e50 && 'EMA20 repassée sous l\'EMA50' : e20 > e50 && 'EMA20 repassée au-dessus de l\'EMA50'; };
export const STRATS = [
  { id: 'mom30', name: 'Momentum 30 j (4 h)', fn: sigMomentum, tf: '4h', exit: exitMomentum },
  { id: 'ema200', name: 'Tendance EMA 50/200 (4 h)', fn: sigEma200, tf: '4h', exit: exitEma200 },
  { id: 'donchian', name: 'Donchian 40 j (4 h)', fn: sigDonchian, tf: '4h', exit: exitDonchian },
  { id: 'supertrend', name: 'Supertrend (1 j)', fn: sigSupertrend, tf: '1d', exit: exitSupertrend },
  { id: 'ema2050d', name: 'EMA 20/50 (1 j)', fn: sigEma2050, tf: '1d', exit: exitEma2050 },
];
const dayKey = (now) => new Date(now).toISOString().slice(0, 10);
export class PaperBook {
  constructor(cfg = CFG, state = null) { this.cfg = cfg; this.s = state || { realized: 0, pos: [], closed: [], cool: {}, halted: null, day: null, dayStart: cfg.equity0, dayPnl: 0, seq: 0 }; }
  unrealized(marks) { return this.s.pos.reduce((t, p) => { const m = marks[p.coin]; return m > 0 ? t + (p.side === 'long' ? 1 : -1) * (m - p.entry) * p.qty : t; }, 0); }
  equity(marks = {}) { return this.cfg.equity0 + this.s.realized + this.unrealized(marks); }
  rollDay(now, marks) { const d = dayKey(now); if (this.s.day !== d) { this.s.day = d; this.s.dayStart = this.equity(marks); this.s.dayPnl = 0; if (this.s.halted === 'daily') this.s.halted = null; } }
  canOpen(coin, now, marks) {
    this.rollDay(now, marks);
    if (this.s.halted) return { ok: false, why: this.s.halted === 'daily' ? 'perte journalière maximale atteinte : agent en pause jusqu\'à demain (UTC)' : 'agent arrêté (coupe-circuit)' };
    if (this.s.pos.length >= this.cfg.maxOpen) return { ok: false, why: `${this.cfg.maxOpen} positions déjà ouvertes` };
    if (this.s.pos.some((p) => p.coin === coin)) return { ok: false, why: 'position déjà ouverte sur cette crypto' };
    const cd = this.s.cool[coin]; if (cd && now < cd) return { ok: false, why: `délai de ${Math.round(this.cfg.cooldownSec / 60)} min après la dernière sortie` };
    return { ok: true };
  }
    open({ coin, side, entry, stop, target, now, why = [], strat = null, trail = null, maxHoldSec = null }, marks = {}) {
    const dir = side === 'long' ? 1 : -1, fill = entry * (1 + dir * this.cfg.slipBps / 1e4), eq = this.equity(marks), dist = Math.abs(fill - stop); if (!(dist > 0)) return null;
    let qty = (eq * this.cfg.riskPct) / dist; qty = Math.min(qty, (eq * this.cfg.maxLev) / fill); if (!(qty > 0)) return null;
    const fee = fill * qty * this.cfg.feeRate; this.s.realized -= fee;
    const p = { id: ++this.s.seq, coin, side, entry: fill, stop, target, qty, notional: fill * qty, riskUsd: dist * qty, feeIn: fee, t: now, why, strat, trail, maxHoldSec, ext: fill };
    this.s.pos.push(p); return p;
  }
  close(p, px, reason, now, marks = {}) {
    const dir = p.side === 'long' ? 1 : -1, fill = px * (1 - dir * this.cfg.slipBps / 1e4), gross = dir * (fill - p.entry) * p.qty, feeOut = fill * p.qty * this.cfg.feeRate, net = gross - feeOut - p.feeIn;
    this.s.realized += gross - feeOut; this.s.pos = this.s.pos.filter((x) => x.id !== p.id); this.s.cool[p.coin] = now + this.cfg.cooldownSec * 1000;
    const rec = { ...p, exit: fill, exitT: now, reason, pnl: net, r: p.riskUsd > 0 ? net / p.riskUsd : null }; this.s.closed.push(rec); if (this.s.closed.length > 300) this.s.closed.shift(); (this.s.curve ||= []).push({ t: now, eq: this.cfg.equity0 + this.s.realized }); if (this.s.curve.length > 500) this.s.curve.shift();
    this.rollDay(now, marks); this.s.dayPnl += net; if (this.s.dayPnl <= -this.cfg.dailyLossPct * this.s.dayStart && !this.s.halted) this.s.halted = 'daily';
    return rec;
  }
    onTick(marks, now) {
    const out = [];
    for (const p of [...this.s.pos]) {
      const m = marks[p.coin]; if (!(m > 0)) continue; const long = p.side === 'long';
      if (p.trail) { if (long) { p.ext = Math.max(p.ext ?? p.entry, m); p.stop = Math.max(p.stop, p.ext - p.trail); } else { p.ext = Math.min(p.ext ?? p.entry, m); p.stop = Math.min(p.stop, p.ext + p.trail); } }
      if (long ? m <= p.stop : m >= p.stop) out.push(this.close(p, m, 'stop', now, marks));
      else if (p.target != null && (long ? m >= p.target : m <= p.target)) out.push(this.close(p, p.target, 'objectif', now, marks));
      else if (now - p.t >= (p.maxHoldSec ?? this.cfg.maxHoldSec) * 1000) out.push(this.close(p, m, 'durée maximale', now, marks));
    }
    return out;
  }
  flatten(marks, now, reason = 'coupe-circuit') { return [...this.s.pos].filter((p) => marks[p.coin] > 0).map((p) => this.close(p, marks[p.coin], reason, now, marks)); }
  kill() { this.s.halted = 'kill'; }
  stats() { const c = this.s.closed, w = c.filter((x) => x.pnl > 0), gw = w.reduce((t, x) => t + x.pnl, 0), gl = -c.filter((x) => x.pnl <= 0).reduce((t, x) => t + x.pnl, 0); return { n: c.length, wins: w.length, winRate: c.length ? (w.length / c.length) * 100 : null, pnl: c.reduce((t, x) => t + x.pnl, 0), avgR: c.length ? c.reduce((t, x) => t + (x.r || 0), 0) / c.length : null, pf: gl > 0 ? gw / gl : null, maxDdPct: maxDrawdownPct((this.s.curve || []).map((x) => x.eq), this.cfg.equity0) }; }
}
export const exitCheck = (id, candles, side) => STRATS.find((s) => s.id === id)?.exit?.(candles, side) || null;
export function maxDrawdownPct(eqs, eq0) { let peak = eq0, dd = 0; for (const e of eqs) { if (e > peak) peak = e; dd = Math.max(dd, (peak - e) / peak); } return dd * 100; }
