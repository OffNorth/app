// AXON — indicateurs techniques (fonctions pures, testées contre des valeurs de référence calculées à part).
// Convention : tableaux de même longueur que l'entrée ; null tant que la période n'est pas remplie. Aucune donnée n'est inventée ni complétée.

export const sma = (v, n) => v.map((_, i) => {
  if (i < n - 1 || v.slice(i - n + 1, i + 1).some((x) => x == null)) return null;
  let s = 0; for (let k = i - n + 1; k <= i; k++) s += v[k]; return s / n;
});

/** EMA : première valeur = moyenne simple des n premières (convention TradingView / TA-Lib), puis lissage 2/(n+1). */
export const ema = (v, n) => {
  const out = new Array(v.length).fill(null), k = 2 / (n + 1);
  let start = v.findIndex((x) => x != null); if (start < 0) return out;
  if (v.length - start < n) return out;
  let e = 0; for (let i = start; i < start + n; i++) e += v[i]; e /= n; out[start + n - 1] = e;
  for (let i = start + n; i < v.length; i++) { e = v[i] * k + e * (1 - k); out[i] = e; }
  return out;
};

/** Moyenne mobile de Wilder (RMA), utilisée par RSI et ATR. */
const rma = (v, n) => {
  const out = new Array(v.length).fill(null); let start = v.findIndex((x) => x != null);
  if (start < 0 || v.length - start < n) return out;
  let r = 0; for (let i = start; i < start + n; i++) r += v[i]; r /= n; out[start + n - 1] = r;
  for (let i = start + n; i < v.length; i++) { r = (r * (n - 1) + v[i]) / n; out[i] = r; }
  return out;
};

export function rsi(closes, n = 14) {
  const gain = [null], loss = [null];
  for (let i = 1; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; gain.push(Math.max(d, 0)); loss.push(Math.max(-d, 0)); }
  const ag = rma(gain, n), al = rma(loss, n);
  return closes.map((_, i) => (ag[i] == null ? null : al[i] === 0 ? (ag[i] === 0 ? 50 : 100) : 100 - 100 / (1 + ag[i] / al[i])));
}

export function macd(closes, fast = 12, slow = 26, sig = 9) {
  const f = ema(closes, fast), s = ema(closes, slow);
  const line = closes.map((_, i) => (f[i] == null || s[i] == null ? null : f[i] - s[i]));
  const signal = ema(line, sig);
  return { line, signal, hist: line.map((x, i) => (x == null || signal[i] == null ? null : x - signal[i])) };
}

/** Bollinger : écart-type de la population (comme TradingView). */
export function bollinger(closes, n = 20, k = 2) {
  const mid = sma(closes, n);
  return closes.reduce((o, _, i) => {
    if (mid[i] == null) { o.mid.push(null); o.upper.push(null); o.lower.push(null); return o; }
    let s = 0; for (let j = i - n + 1; j <= i; j++) s += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / n); o.mid.push(mid[i]); o.upper.push(mid[i] + k * sd); o.lower.push(mid[i] - k * sd); return o;
  }, { mid: [], upper: [], lower: [] });
}

export function atr(c, n = 14) {
  const tr = c.map((x, i) => (i === 0 ? x.high - x.low : Math.max(x.high - x.low, Math.abs(x.high - c[i - 1].close), Math.abs(x.low - c[i - 1].close))));
  return rma(tr, n);
}

/** VWAP de séance : remise à zéro à 00:00 UTC (convention explicite), prix typique (H+L+C)/3 pondéré par le volume. */
export function vwap(c, resetSec = 86400) {
  let day = null, pv = 0, vv = 0;
  return c.map((x) => {
    const d = Math.floor(x.time / resetSec); if (d !== day) { day = d; pv = 0; vv = 0; }
    pv += ((x.high + x.low + x.close) / 3) * x.volume; vv += x.volume; return vv > 0 ? pv / vv : null;
  });
}

export function obv(c) { let o = 0; return c.map((x, i) => { if (i > 0) o += x.close > c[i - 1].close ? x.volume : x.close < c[i - 1].close ? -x.volume : 0; return o; }); }

export function stochRsi(closes, rsiN = 14, stochN = 14, kN = 3, dN = 3) {
  const r = rsi(closes, rsiN);
  const raw = r.map((x, i) => {
    if (x == null || i < stochN - 1) return null; const w = r.slice(i - stochN + 1, i + 1); if (w.some((y) => y == null)) return null;
    const lo = Math.min(...w), hi = Math.max(...w); return hi === lo ? 0 : ((x - lo) / (hi - lo)) * 100;
  });
  const k = sma(raw, kN); return { k, d: sma(k, dN) };
}

export function heikinAshi(c) {
  const out = []; let po = null, pc = null;
  for (const x of c) {
    const close = (x.open + x.high + x.low + x.close) / 4, open = po == null ? (x.open + x.close) / 2 : (po + pc) / 2;
    out.push({ ...x, open, close, high: Math.max(x.high, open, close), low: Math.min(x.low, open, close) }); po = open; pc = close;
  }
  return out;
}

/** Volatilité réalisée annualisée (%) à partir des clôtures : écart-type des rendements logarithmiques × racine du nombre de périodes par an. */
export function realizedVol(closes, periodsPerYear) {
  const r = []; for (let i = 1; i < closes.length; i++) if (closes[i] > 0 && closes[i - 1] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  if (r.length < 3) return null; const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * Math.sqrt(periodsPerYear) * 100;
}
