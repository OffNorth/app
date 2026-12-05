// AXON — agent « araignée » (PAPIER UNIQUEMENT) : règles déterministes, argent fictif, aucune exécution réelle.
// Chaque décision (entrée, refus, sortie) porte sa raison ; rien n'est caché ni simulé. Ce n'est pas une promesse de rentabilité.
import { ema, rsi, atr } from './indicators.js';

export const CFG = { equity0: 100000, riskPct: 0.005, maxOpen: 3, maxLev: 3, feeRate: 0.00045, slipBps: 1, stopAtr: 1.5, rr: 2, dailyLossPct: 0.02, cooldownSec: 3600, minVolUsd: 50e6, fundingBlockAnn: 80, cascadeUsd: 2e6, maxHoldSec: 86400, minStopPct: 0.002, maxStopPct: 0.06 };
const last = (a) => a[a.length - 1];

/** Évalue une crypto sur bougies 15 min (la dernière, en formation, est écartée). ctx = { price, fundingAnnPct, liq5m: { longUsd, shortUsd } }.
 *  Retourne { side, entry, stop, target, why[] } ou { none: raison }. */
export function signal(candles, ctx, cfg = CFG) {
  const c = (candles || []).slice(0, -1); if (c.length < 60) return { none: `historique insuffisant (${c.length} bougies)` };
  const closes = c.map((x) => x.close), e20 = last(ema(closes, 20)), e50 = last(ema(closes, 50)), r = last(rsi(closes, 14)), a = last(atr(c, 14)), px = ctx.price, cl = last(closes);
  if ([e20, e50, r, a].some((v) => v == null || !Number.isFinite(v))) return { none: 'indicateurs indisponibles' };
  let side = null, why = [];
  if (e20 > e50 && cl > e50 && r < 45) { side = 'long'; why = [`tendance haussière (EMA20 ${e20.toFixed(4)} > EMA50 ${e50.toFixed(4)})`, `repli : RSI14 ${r.toFixed(1)} < 45`]; }
  else if (e20 < e50 && cl < e50 && r > 55) { side = 'short'; why = [`tendance baissière (EMA20 ${e20.toFixed(4)} < EMA50 ${e50.toFixed(4)})`, `rebond : RSI14 ${r.toFixed(1)} > 55`]; }
  else return { none: `pas de configuration (EMA20 ${e20 > e50 ? '>' : '<'} EMA50, RSI ${r.toFixed(0)})` };
  const f = ctx.fundingAnnPct;
  if (side === 'long' && f > cfg.fundingBlockAnn) return { none: `long bloqué : financement ${f.toFixed(0)} %/an (longs surpeuplés)` };
  if (side === 'short' && f < -cfg.fundingBlockAnn) return { none: `short bloqué : financement ${f.toFixed(0)} %/an (shorts surpeuplés)` };
  if (side === 'long' && ctx.liq5m?.longUsd >= cfg.cascadeUsd) return { none: `long bloqué : cascade de longs liquidés (${Math.round(ctx.liq5m.longUsd / 1e6 * 10) / 10} M$ en 5 min)` };
  if (side === 'short' && ctx.liq5m?.shortUsd >= cfg.cascadeUsd) return { none: `short bloqué : cascade de shorts liquidés (${Math.round(ctx.liq5m.shortUsd / 1e6 * 10) / 10} M$ en 5 min)` };
  const dist = cfg.stopAtr * a, sp = dist / px; if (!(sp >= cfg.minStopPct && sp <= cfg.maxStopPct)) return { none: `stop hors bornes (${(sp * 100).toFixed(2)} % du prix)` };
  const dir = side === 'long' ? 1 : -1; return { side, entry: px, stop: px - dir * dist, target: px + dir * cfg.rr * dist, atr: a, why: [...why, `stop ${cfg.stopAtr}×ATR, objectif ${cfg.rr}R`] };
}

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
  /** Ouvre une position : taille = risque (equity × riskPct) / distance au stop, plafonnée par l'effet de levier. Entrée dégradée du glissement supposé. */
  open({ coin, side, entry, stop, target, now, why = [] }, marks = {}) {
    const dir = side === 'long' ? 1 : -1, fill = entry * (1 + dir * this.cfg.slipBps / 1e4), eq = this.equity(marks), dist = Math.abs(fill - stop); if (!(dist > 0)) return null;
    let qty = (eq * this.cfg.riskPct) / dist; qty = Math.min(qty, (eq * this.cfg.maxLev) / fill); if (!(qty > 0)) return null;
    const fee = fill * qty * this.cfg.feeRate; this.s.realized -= fee;
    const p = { id: ++this.s.seq, coin, side, entry: fill, stop, target, qty, notional: fill * qty, riskUsd: dist * qty, feeIn: fee, t: now, why };
    this.s.pos.push(p); return p;
  }
  close(p, px, reason, now, marks = {}) {
    const dir = p.side === 'long' ? 1 : -1, fill = px * (1 - dir * this.cfg.slipBps / 1e4), gross = dir * (fill - p.entry) * p.qty, feeOut = fill * p.qty * this.cfg.feeRate, net = gross - feeOut - p.feeIn;
    this.s.realized += gross - feeOut; this.s.pos = this.s.pos.filter((x) => x.id !== p.id); this.s.cool[p.coin] = now + this.cfg.cooldownSec * 1000;
    const rec = { ...p, exit: fill, exitT: now, reason, pnl: net, r: p.riskUsd > 0 ? net / p.riskUsd : null }; this.s.closed.push(rec); if (this.s.closed.length > 300) this.s.closed.shift();
    this.rollDay(now, marks); this.s.dayPnl += net; if (this.s.dayPnl <= -this.cfg.dailyLossPct * this.s.dayStart && !this.s.halted) this.s.halted = 'daily';
    return rec;
  }
  /** À chaque tick de prix : stop, objectif, durée maximale. Retourne les positions fermées. */
  onTick(marks, now) {
    const out = [];
    for (const p of [...this.s.pos]) {
      const m = marks[p.coin]; if (!(m > 0)) continue; const long = p.side === 'long';
      if (long ? m <= p.stop : m >= p.stop) out.push(this.close(p, m, 'stop', now, marks));
      else if (long ? m >= p.target : m <= p.target) out.push(this.close(p, p.target, 'objectif', now, marks));
      else if (now - p.t >= this.cfg.maxHoldSec * 1000) out.push(this.close(p, m, 'durée maximale', now, marks));
    }
    return out;
  }
  flatten(marks, now, reason = 'coupe-circuit') { return [...this.s.pos].filter((p) => marks[p.coin] > 0).map((p) => this.close(p, marks[p.coin], reason, now, marks)); }
  kill() { this.s.halted = 'kill'; }
  stats() { const c = this.s.closed, w = c.filter((x) => x.pnl > 0); return { n: c.length, wins: w.length, winRate: c.length ? (w.length / c.length) * 100 : null, pnl: c.reduce((t, x) => t + x.pnl, 0), avgR: c.length ? c.reduce((t, x) => t + (x.r || 0), 0) / c.length : null }; }
}
