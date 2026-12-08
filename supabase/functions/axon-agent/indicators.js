export const sma = (v, n) => v.map((_, i) => {
  if (i < n - 1 || v.slice(i - n + 1, i + 1).some((x) => x == null)) return null;
  let s = 0; for (let k = i - n + 1; k <= i; k++) s += v[k]; return s / n;
});
export const ema = (v, n) => {
  const out = new Array(v.length).fill(null), k = 2 / (n + 1);
  let start = v.findIndex((x) => x != null); if (start < 0) return out;
  if (v.length - start < n) return out;
  let e = 0; for (let i = start; i < start + n; i++) e += v[i]; e /= n; out[start + n - 1] = e;
  for (let i = start + n; i < v.length; i++) { e = v[i] * k + e * (1 - k); out[i] = e; }
  return out;
};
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
