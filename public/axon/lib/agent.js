// AXON — agent « araignée » (PAPIER UNIQUEMENT) : règles déterministes, argent fictif, aucune exécution réelle.
// Chaque décision (entrée, refus, sortie) porte sa raison ; rien n'est caché ni simulé. Ce n'est pas une promesse de rentabilité.
import { ema, rsi, atr, bollinger } from './indicators.js';

export const CFG = { equity0: 100000, riskPct: 0.005, maxOpen: 3, maxLev: 3, feeRate: 0.00045, slipBps: 1, stopAtr: 1.5, rr: 2, dailyLossPct: 0.02, cooldownSec: 3600, minVolUsd: 50e6, fundingBlockAnn: 80, cascadeUsd: 2e6, maxHoldSec: 86400, minStopPct: 0.002, maxStopPct: 0.06 };
const last = (a) => a[a.length - 1];

/** Évalue une crypto sur bougies 15 min (la dernière, en formation, est écartée). ctx = { price, fundingAnnPct, liq5m: { longUsd, shortUsd } }.
 *  Retourne { side, entry, stop, target, why[] } ou { none: raison }. */
export function signal(candles, ctx, cfg = CFG) { return sigTrend(candles, ctx, cfg); }
export function sigTrend(candles, ctx, cfg = CFG) {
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


// ---------- plusieurs stratégies indépendantes (chacune a son propre compte papier : on compare, on ne mélange pas)
const closedOf = (candles) => (candles || []).slice(0, -1);
function mk(side, px, a, rr, why, cfg, target = null) {
  const dist = cfg.stopAtr * a, sp = dist / px; if (!(sp >= cfg.minStopPct && sp <= cfg.maxStopPct)) return { none: `stop hors bornes (${(sp * 100).toFixed(2)} % du prix)` };
  const dir = side === 'long' ? 1 : -1, tgt = target ?? px + dir * rr * dist; if ((tgt - px) * dir < dist * 0.8) return { none: 'objectif trop proche du stop (rendement/risque < 0,8)' };
  return { side, entry: px, stop: px - dir * dist, target: tgt, atr: a, why: [...why, `stop ${cfg.stopAtr}×ATR, objectif ${(((tgt - px) * dir) / dist).toFixed(1)}R`] };
}
const fundingBlocks = (side, f, cfg) => (side === 'long' && f > cfg.fundingBlockAnn ? `financement ${f.toFixed(0)} %/an (longs surpeuplés)` : side === 'short' && f < -cfg.fundingBlockAnn ? `financement ${f.toFixed(0)} %/an (shorts surpeuplés)` : null);

/** Cassure : clôture au-dessus du plus haut des 20 bougies précédentes (ou sous le plus bas), volume ≥ 1,5× la moyenne, dans le sens de l'EMA50. */
export function sigBreakout(candles, ctx, cfg = CFG) {
  const c = closedOf(candles); if (c.length < 60) return { none: `historique insuffisant (${c.length} bougies)` };
  const L = last(c), prev = c.slice(-21, -1), hi = Math.max(...prev.map((x) => x.high)), lo = Math.min(...prev.map((x) => x.low)), vAvg = prev.reduce((t, x) => t + x.volume, 0) / prev.length;
  const closes = c.map((x) => x.close), e50 = last(ema(closes, 50)), a = last(atr(c, 14)); if (e50 == null || a == null) return { none: 'indicateurs indisponibles' };
  const side = L.close > hi && L.close > e50 ? 'long' : L.close < lo && L.close < e50 ? 'short' : null; if (!side) return { none: 'pas de cassure des 20 dernières bougies' };
  if (!(L.volume >= 1.5 * vAvg)) return { none: `cassure sans volume (${(L.volume / vAvg).toFixed(1)}× la moyenne, 1,5× requis)` };
  const fb = fundingBlocks(side, ctx.fundingAnnPct, cfg); if (fb) return { none: `${side} bloqué : ${fb}` };
  if (Math.abs(ctx.price - L.close) > 0.5 * a) return { none: 'cassure déjà trop avancée (prix à plus de 0,5 ATR de la clôture)' };
  return mk(side, ctx.price, a, cfg.rr, [`cassure ${side === 'long' ? 'haussière' : 'baissière'} des 20 bougies`, `volume ${(L.volume / vAvg).toFixed(1)}× la moyenne`], cfg);
}
/** Retour à la moyenne : clôture hors de la bande de Bollinger(20, 2) avec RSI extrême ; objectif = bande médiane ; évitée contre une tendance forte. */
export function sigMeanRev(candles, ctx, cfg = CFG) {
  const c = closedOf(candles); if (c.length < 60) return { none: `historique insuffisant (${c.length} bougies)` };
  const closes = c.map((x) => x.close), bb = bollinger(closes, 20, 2), r = last(rsi(closes, 14)), a = last(atr(c, 14)), e20 = last(ema(closes, 20)), e50 = last(ema(closes, 50)), cl = last(closes), up = last(bb.upper), lo = last(bb.lower), mid = last(bb.mid);
  if ([r, a, e20, e50, up, lo, mid].some((v) => v == null)) return { none: 'indicateurs indisponibles' };
  const side = cl < lo && r < 30 ? 'long' : cl > up && r > 70 ? 'short' : null; if (!side) return { none: `pas d'excès (RSI ${r.toFixed(0)}, dans les bandes)` };
  if (Math.abs(e20 - e50) / ctx.price > 0.015) return { none: 'tendance trop forte pour une stratégie contre-tendance' };
  const fb = fundingBlocks(side, ctx.fundingAnnPct, cfg); if (fb) return { none: `${side} bloqué : ${fb}` };
  const dir = side === 'long' ? 1 : -1; if ((mid - ctx.price) * dir <= 0) return { none: 'prix déjà revenu à la moyenne' };
  return mk(side, ctx.price, a, cfg.rr, [`clôture hors bande de Bollinger, RSI ${r.toFixed(0)}`, 'objectif : bande médiane'], cfg, mid);
}
/** Contrarien au financement : financement très élevé + prix sous l'EMA20 → short ; très négatif + prix au-dessus → long. */
export function sigFunding(candles, ctx, cfg = CFG) {
  const c = closedOf(candles); if (c.length < 60) return { none: `historique insuffisant (${c.length} bougies)` };
  const closes = c.map((x) => x.close), e20 = last(ema(closes, 20)), a = last(atr(c, 14)), f = ctx.fundingAnnPct; if (e20 == null || a == null) return { none: 'indicateurs indisponibles' };
  const side = f >= 100 && ctx.price < e20 ? 'short' : f <= -50 && ctx.price > e20 ? 'long' : null;
  if (!side) return { none: `financement ${f.toFixed(0)} %/an : pas d'extrême exploitable (≥ 100 ou ≤ −50, prix du bon côté de l'EMA20)` };
  return mk(side, ctx.price, a, cfg.rr, [`financement ${f.toFixed(0)} %/an (foule ${side === 'short' ? 'acheteuse' : 'vendeuse'})`, `prix ${side === 'short' ? 'sous' : 'au-dessus de'} l'EMA20`], cfg);
}
/** Rebond après cascade : ≥ 2 M$ de liquidations d'un côté en 5 min (OKX) + RSI extrême → pari sur le rebond, objectif court (1,5R). */
export function sigLiqRev(candles, ctx, cfg = CFG) {
  const c = closedOf(candles); if (c.length < 60) return { none: `historique insuffisant (${c.length} bougies)` };
  const closes = c.map((x) => x.close), r = last(rsi(closes, 14)), a = last(atr(c, 14)); if (r == null || a == null) return { none: 'indicateurs indisponibles' };
  const l = ctx.liq5m || {}; const side = l.longUsd >= cfg.cascadeUsd && r < 35 ? 'long' : l.shortUsd >= cfg.cascadeUsd && r > 65 ? 'short' : null;
  if (!side) return { none: 'aucune cascade de liquidations avec RSI extrême' };
  return mk(side, ctx.price, a, 1.5, [`cascade ${side === 'long' ? 'de longs' : 'de shorts'} liquidés ≥ ${cfg.cascadeUsd / 1e6} M$ en 5 min`, `RSI ${r.toFixed(0)}`], cfg);
}
// ---------- stratégies de suivi de tendance sur bougies 4 h (retenues après test sur 2,3 ans, 12 cryptos, deux moitiés d'historique) : stop suiveur 4×ATR, sortie sur signal contraire, pas d'objectif
export const CFG_TREND = { maxHoldSec: 60 * 86400, cooldownSec: 4 * 3600, minStopPct: 0.005, maxStopPct: 0.2 };
const MOM_N = 180, MOM_THR = 0.1; // 30 jours de bougies 4 h, seuil 10 %
const mkTrend = (side, px, a, why, k = 4, trailOn = true) => { const dist = k * a, sp = dist / px; if (!(sp >= CFG_TREND.minStopPct && sp <= CFG_TREND.maxStopPct)) return { none: `stop hors bornes (${(sp * 100).toFixed(2)} % du prix)` }; const dir = side === 'long' ? 1 : -1; return { side, entry: px, stop: px - dir * dist, target: null, trail: trailOn ? dist : null, maxHoldSec: CFG_TREND.maxHoldSec, atr: a, why: [...why, `${trailOn ? 'stop suiveur' : 'stop fixe'} ${k}×ATR, sortie sur signal contraire`] }; };
/** Momentum 30 j : le rendement sur 30 j franchit +10 % (long) ou −10 % (short) à la dernière bougie fermée. Sortie : le rendement 30 j change de signe. */
export function sigMomentum(candles, ctx) {
  const c = closedOf(candles); if (c.length < MOM_N + 20) return { none: `historique insuffisant (${c.length} bougies 4 h, ${MOM_N + 20} requises)` };
  const n = c.length - 1, r = c[n].close / c[n - MOM_N].close - 1, r0 = c[n - 1].close / c[n - 1 - MOM_N].close - 1, a = last(atr(c, 14)); if (a == null) return { none: 'indicateurs indisponibles' };
  const side = r > MOM_THR && r0 <= MOM_THR ? 'long' : r < -MOM_THR && r0 >= -MOM_THR ? 'short' : null;
  if (!side) return { none: `pas de franchissement du seuil ±10 % (rendement 30 j ${(r * 100).toFixed(1)} %)` };
  return mkTrend(side, ctx.price, a, [`rendement 30 j ${(r * 100).toFixed(1)} % (seuil ±10 %)`]);
}
export const exitMomentum = (candles, side) => { const c = closedOf(candles); if (c.length < MOM_N + 2) return null; const r = c[c.length - 1].close / c[c.length - 1 - MOM_N].close - 1; return side === 'long' ? r < 0 && `rendement 30 j repassé négatif (${(r * 100).toFixed(1)} %)` : r > 0 && `rendement 30 j repassé positif (+${(r * 100).toFixed(1)} %)`; };
/** Tendance EMA 50/200 : EMA50 > EMA200 et la clôture repasse au-dessus de l'EMA50 (short : miroir). Sortie : clôture de l'autre côté de l'EMA200. */
export function sigEma200(candles, ctx) {
  const c = closedOf(candles); if (c.length < 260) return { none: `historique insuffisant (${c.length} bougies 4 h, 260 requises)` };
  const cl = c.map((x) => x.close), e50 = ema(cl, 50), e200 = ema(cl, 200), n = cl.length - 1, a = last(atr(c, 14)); if ([e50[n], e200[n], e50[n - 1], a].some((v) => v == null)) return { none: 'indicateurs indisponibles' };
  const side = e50[n] > e200[n] && cl[n] > e50[n] && cl[n - 1] <= e50[n - 1] ? 'long' : e50[n] < e200[n] && cl[n] < e50[n] && cl[n - 1] >= e50[n - 1] ? 'short' : null;
  if (!side) return { none: `pas de reprise de l'EMA50 dans le sens de la tendance (EMA50 ${e50[n] > e200[n] ? '>' : '<'} EMA200)` };
  return mkTrend(side, ctx.price, a, [`EMA50 ${side === 'long' ? '>' : '<'} EMA200, clôture repassée ${side === 'long' ? 'au-dessus' : 'sous'} l'EMA50`]);
}
export const exitEma200 = (candles, side) => { const c = closedOf(candles); if (c.length < 210) return null; const cl = c.map((x) => x.close), e200 = last(ema(cl, 200)), k = last(cl); return side === 'long' ? k < e200 && 'clôture sous l\'EMA200' : k > e200 && 'clôture au-dessus de l\'EMA200'; };
// ---------- recherche « dans tous les sens » (12 cryptos, ~833 jours, 141 combinaisons testées, 3 tiers chronologiques tous > 1,1 et borne basse de l'IC95 de l'R moyen > 0)
/** Donchian 40 j / 20 j sur bougies 4 h : clôture au-dessus du plus haut des 240 bougies précédentes (short : sous le plus bas). Sortie : clôture sous le plus bas des 120 dernières (short : miroir). Stop suiveur 3×ATR. */
export function sigDonchian(candles, ctx) {
  const c = closedOf(candles); if (c.length < 260) return { none: `historique insuffisant (${c.length} bougies 4 h, 260 requises)` };
  const n = c.length - 1, prev = c.slice(n - 240, n), hi = Math.max(...prev.map((x) => x.high)), lo = Math.min(...prev.map((x) => x.low)), a = last(atr(c, 14)); if (a == null) return { none: 'indicateurs indisponibles' };
  const side = c[n].close > hi ? 'long' : c[n].close < lo ? 'short' : null; if (!side) return { none: `dans le canal 40 j (${lo.toFixed(4)} – ${hi.toFixed(4)})` };
  return mkTrend(side, ctx.price, a, [`clôture ${side === 'long' ? 'au-dessus du plus haut' : 'sous le plus bas'} des 40 derniers jours`], 3, true);
}
export const exitDonchian = (candles, side) => { const c = closedOf(candles); if (c.length < 130) return null; const n = c.length - 1, w = c.slice(n - 120, n), k = c[n].close; return side === 'long' ? k < Math.min(...w.map((x) => x.low)) && 'clôture sous le plus bas des 20 derniers jours' : k > Math.max(...w.map((x) => x.high)) && 'clôture au-dessus du plus haut des 20 derniers jours'; };
/** Supertrend (ATR 10, multiplicateur 3), direction par bougie. */
export function supertrendDir(c, n = 10, mult = 3) {
  const a = atr(c, n), dir = new Array(c.length).fill(0); let fu = 0, fl = 0, d = 1;
  for (let i = n; i < c.length; i++) { const hl2 = (c[i].high + c[i].low) / 2, bu = hl2 + mult * a[i], bl = hl2 - mult * a[i]; if (i === n) { fu = bu; fl = bl; } else { fu = bu < fu || c[i - 1].close > fu ? bu : fu; fl = bl > fl || c[i - 1].close < fl ? bl : fl; } if (d === 1 && c[i].close < fl) d = -1; else if (d === -1 && c[i].close > fu) d = 1; dir[i] = d; }
  return dir;
}
/** Supertrend(10,3) sur bougies journalières : entrée au retournement, sortie au retournement inverse, stop fixe 3×ATR. */
export function sigSupertrend(candles, ctx) {
  const c = closedOf(candles); if (c.length < 70) return { none: `historique insuffisant (${c.length} bougies 1 j, 70 requises)` };
  const d = supertrendDir(c), n = c.length - 1, a = last(atr(c, 14)); if (a == null) return { none: 'indicateurs indisponibles' };
  const side = d[n] === 1 && d[n - 1] === -1 ? 'long' : d[n] === -1 && d[n - 1] === 1 ? 'short' : null; if (!side) return { none: `pas de retournement du Supertrend (actuellement ${d[n] === 1 ? 'haussier' : 'baissier'})` };
  return mkTrend(side, ctx.price, a, [`Supertrend 1 j retourné à la ${side === 'long' ? 'hausse' : 'baisse'}`], 3, false);
}
export const exitSupertrend = (candles, side) => { const c = closedOf(candles); if (c.length < 70) return null; const d = supertrendDir(c)[c.length - 1]; return side === 'long' ? d === -1 && 'Supertrend retourné à la baisse' : d === 1 && 'Supertrend retourné à la hausse'; };
/** Croisement EMA 20 / EMA 50 sur bougies journalières ; sortie au croisement inverse ; stop suiveur 3×ATR. */
export function sigEma2050(candles, ctx) {
  const c = closedOf(candles); if (c.length < 70) return { none: `historique insuffisant (${c.length} bougies 1 j, 70 requises)` };
  const cl = c.map((x) => x.close), e20 = ema(cl, 20), e50 = ema(cl, 50), n = cl.length - 1, a = last(atr(c, 14)); if ([e20[n], e50[n], e20[n - 1], e50[n - 1], a].some((v) => v == null)) return { none: 'indicateurs indisponibles' };
  const side = e20[n] > e50[n] && e20[n - 1] <= e50[n - 1] ? 'long' : e20[n] < e50[n] && e20[n - 1] >= e50[n - 1] ? 'short' : null; if (!side) return { none: `pas de croisement EMA20/EMA50 (EMA20 ${e20[n] > e50[n] ? '>' : '<'} EMA50)` };
  return mkTrend(side, ctx.price, a, [`EMA20 croise ${side === 'long' ? 'au-dessus' : 'sous'} l'EMA50 (1 j)`], 3, true);
}
export const exitEma2050 = (candles, side) => { const c = closedOf(candles); if (c.length < 70) return null; const cl = c.map((x) => x.close), e20 = last(ema(cl, 20)), e50 = last(ema(cl, 50)); return side === 'long' ? e20 < e50 && 'EMA20 repassée sous l\'EMA50' : e20 > e50 && 'EMA20 repassée au-dessus de l\'EMA50'; };
export const STRATS = [
  { legacy: true, id: 'trend', name: 'Tendance + repli', fn: sigTrend }, { legacy: true, id: 'breakout', name: 'Cassure + volume', fn: sigBreakout },
  { legacy: true, id: 'meanrev', name: 'Retour à la moyenne', fn: sigMeanRev }, { legacy: true, id: 'funding', name: 'Contrarien financement', fn: sigFunding }, { legacy: true, id: 'liqrev', name: 'Rebond après cascade', fn: sigLiqRev },
  { id: 'mom30', name: 'Momentum 30 j (4 h)', fn: sigMomentum, tf: '4h', exit: exitMomentum, cfg: CFG_TREND }, { id: 'ema200', name: 'Tendance EMA 50/200 (4 h)', fn: sigEma200, tf: '4h', exit: exitEma200, cfg: CFG_TREND },
  { id: 'donchian', name: 'Donchian 40 j (4 h)', fn: sigDonchian, tf: '4h', exit: exitDonchian, cfg: CFG_TREND }, { id: 'supertrend', name: 'Supertrend (1 j)', fn: sigSupertrend, tf: '1d', exit: exitSupertrend, cfg: CFG_TREND, win: 150 }, { id: 'ema2050d', name: 'EMA 20/50 (1 j)', fn: sigEma2050, tf: '1d', exit: exitEma2050, cfg: CFG_TREND, win: 150 },
];
/** Évalue toutes les stratégies sur les mêmes données : [{ id, name, ...signal | none }]. Une exception dans l'une n'empêche pas les autres. */
export function evaluateAll(candles, ctx, cfg = CFG) { return STRATS.map((s) => { try { return { id: s.id, name: s.name, ...s.fn(s.tf ? ctx.byTf?.[s.tf] : candles, ctx, cfg) }; } catch (e) { return { id: s.id, name: s.name, none: `erreur : ${e.message}` }; } }); }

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
  /** À chaque tick de prix : stop, objectif, durée maximale. Retourne les positions fermées. */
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

/** Plus grand repli (en % du plus haut) d'une série d'équité, départ inclus. */
export function maxDrawdownPct(eqs, eq0) { let peak = eq0, dd = 0; for (const e of eqs) { if (e > peak) peak = e; dd = Math.max(dd, (peak - e) / peak); } return dd * 100; }

// ---------- stratégie « consensus » : n'entre que si au moins 2 stratégies indépendantes vont dans le même sens et aucune ne va à l'opposé
export const STRATS_ALL = [...STRATS, { id: 'consensus', name: 'Consensus (≥ 2 d\'accord)' }];
/** Stratégies actives en direct : les 5 familles 15 min d'origine sont retirées (aucun avantage au backtest), conservées seulement comme référence de backtest. */
export const STRATS_LIVE = STRATS.filter((s) => !s.legacy);
export function evaluateLive(ctx, cfg = CFG) { return STRATS_LIVE.map((s) => { try { return { id: s.id, name: s.name, ...s.fn(ctx.byTf?.[s.tf], ctx, cfg) }; } catch (e) { return { id: s.id, name: s.name, none: `erreur : ${e.message}` }; } }); }
export const exitCheck = (id, candles, side) => STRATS.find((s) => s.id === id)?.exit?.(candles, side) || null;
export function consensus(results, min = 2) {
  const sig = results.filter((r) => r.side && ['trend', 'breakout', 'meanrev', 'funding', 'liqrev'].includes(r.id)), L = sig.filter((r) => r.side === 'long'), S = sig.filter((r) => r.side === 'short');
  if (L.length && S.length) return { none: `avis opposés (${L.map((r) => r.name).join(', ')} vs ${S.map((r) => r.name).join(', ')})` };
  const g = L.length ? L : S; if (g.length < min) return { none: `${g.length} stratégie(s) en signal sur ${min} requises` };
  const ref = g.reduce((m, r) => (Math.abs(r.entry - r.stop) > Math.abs(m.entry - m.stop) ? r : m)); // stop le plus large = le plus prudent
  return { side: ref.side, entry: ref.entry, stop: ref.stop, target: ref.target, atr: ref.atr, why: [`consensus ${g.length} stratégies : ${g.map((r) => r.name).join(' + ')}`, ...ref.why] };
}
/** evaluateAll + consensus. */
export function evaluateWithConsensus(candles, ctx, cfg = CFG) { const r = evaluateAll(candles, ctx, cfg); return [...r, { id: 'consensus', name: STRATS_ALL[STRATS_ALL.length - 1].name, ...consensus(r) }]; }

// ---------- filtre de contexte BTC (désactivé par défaut ; n'est utile que si le backtest le confirme)
/** btc : bougies BTC triées ; renvoie (tSec, side) → raison du blocage ou null. Utilise uniquement les bougies strictement antérieures à t. */
export function makeBtcFilter(btc, tfSec = 900, thrPct = 3) {
  const back = Math.round(86400 / tfSec);
  return (tSec, side) => { let lo = 0, hi = btc.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (btc[m].time + tfSec <= tSec) { k = m; lo = m + 1; } else hi = m - 1; } if (k < back) return null;
    const ch = (btc[k].close / btc[k - back].close - 1) * 100; if (side === 'long' && ch <= -thrPct) return `BTC ${ch.toFixed(1)} % sur 24 h : pas de long`; if (side === 'short' && ch >= thrPct) return `BTC +${ch.toFixed(1)} % sur 24 h : pas de short`; return null; };
}

// ---------- backtest : rejoue une stratégie sur des bougies passées, sans regarder l'avenir
export const BT_IDS = ['trend', 'breakout', 'meanrev', 'consensus', 'mom30', 'ema200', 'donchian', 'supertrend', 'ema2050d']; // financement et liquidations n'ont pas d'historique ici → non testables honnêtement
/** Signal à la barre j : bougies fermées avant j + une bougie « en formation » réduite à son ouverture (rien du futur). Entrée à l'ouverture de j ; sortie sur signal = à l'ouverture suivant la clôture qui l'a produit. Chemin intra-barre pessimiste : le côté défavorable d'abord. */
export function backtest(candles, id, { cfg = null, filter = null, win = null } = {}) {
  const def = STRATS.find((s) => s.id === id), c0 = cfg || def?.cfg && { ...CFG, ...def.cfg } || CFG, book = new PaperBook(c0), n = candles.length, W = win || def?.win || (def?.tf ? 320 : 130);
  if (n < (def?.tf === '1d' ? 90 : def?.tf ? 280 : 80)) return { id, n: 0, closed: [], curve: [], maxDdPct: 0, note: 'historique insuffisant' };
  const tf = (candles[1].time - candles[0].time) * 1000, base = STRATS.filter((s) => ['trend', 'breakout', 'meanrev'].includes(s.id)), COIN = 'BT', marks = {}, start = def?.tf === '1d' ? 72 : def?.tf ? 260 : 60, tMid = candles[Math.floor(n / 2)].time * 1000;
  const sigOf = (cs, ctx) => { if (id === 'consensus') return consensus(base.map((s) => ({ id: s.id, name: s.name, ...s.fn(cs, ctx, c0) }))); return def.fn(cs, ctx, c0); };
  for (let j = start; j < n; j++) {
    const cj = candles[j], now = cj.time * 1000, closedWin = candles.slice(Math.max(0, j - W), j);
    marks[COIN] = cj.open;
    if (def?.exit) for (const p of [...book.s.pos]) { const why = def.exit([...closedWin, cj], p.side); if (why) book.close(p, cj.open, why, now, marks); }
    if (book.canOpen(COIN, now, marks).ok) {
      const forming = { time: cj.time, open: cj.open, high: cj.open, low: cj.open, close: cj.open, volume: 0 };
      const r = sigOf([...closedWin, forming], { price: cj.open });
      if (r.side && !(filter && filter(cj.time, r.side))) book.open({ coin: COIN, side: r.side, entry: r.entry, stop: r.stop, target: r.target, now, why: r.why, strat: id, trail: r.trail, maxHoldSec: r.maxHoldSec }, marks);
    }
    const long = book.s.pos[0]?.side === 'long', path = long ? [cj.open, cj.low, cj.high, cj.close] : [cj.open, cj.high, cj.low, cj.close];
    path.forEach((m, k) => { const q = book.s.pos[0]; if (q && k === 1) m = long ? Math.max(m, Math.min(q.stop, cj.open)) : Math.min(m, Math.max(q.stop, cj.open)); marks[COIN] = m; book.onTick(marks, now + (k * tf) / 3); }); // le stop se remplit à son prix (ou à l'ouverture si gap), pas au plus bas de la bougie
  }
  marks[COIN] = candles[n - 1].close; book.flatten(marks, candles[n - 1].time * 1000 + tf, 'fin des données');
  const st = book.stats(); return { id, ...st, closed: book.s.closed, curve: book.s.curve || [], tMid };
}
