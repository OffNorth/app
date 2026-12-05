// AXON — tests des fonctions pures (indicateurs contre des références calculées à part en Python, bougies, client WebSocket, scanner).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as I from '../public/axon/lib/indicators.js';
import { aggregateTrades, LiveAggregator, applyCandle, bucketStart } from '../public/axon/lib/candles.js';
import { HLSocket, normCandle, parseBook, candles as hlCandles, tradesFromWs } from '../public/axon/lib/hl.js';
import { scan, aggregateFunding } from '../public/axon/lib/scan.js';

const R = JSON.parse(readFileSync(new URL('./axon-ref.json', import.meta.url)));
const C = R.closes.map((close, i) => ({ time: R.times[i], open: R.opens[i], high: R.highs[i], low: R.lows[i], close, volume: R.vols[i] }));
const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('indicateurs : SMA, EMA, RSI (Wilder), MACD, Bollinger, ATR, VWAP, OBV, StochRSI, Heikin-Ashi, volatilité = valeurs de référence indépendantes', () => {
  near(I.sma(R.closes, 5).at(-1), R.sma5_last); near(I.ema(R.closes, 10).at(-1), R.ema10_last);
  const r = I.rsi(R.closes, 14); near(r.at(-1), R.rsi14_last); near(r[30], R.rsi14_at30); assert.equal(r[13], null); assert.ok(r[14] != null);
  const m = I.macd(R.closes); near(m.line.at(-1), R.macd_last); near(m.signal.at(-1), R.macd_signal_last); near(m.hist.at(-1), R.macd_hist_last);
  const b = I.bollinger(R.closes, 20, 2); near(b.mid.at(-1), R.bb_mid); near(b.upper.at(-1), R.bb_up); near(b.lower.at(-1), R.bb_lo);
  near(I.atr(C, 14).at(-1), R.atr14_last); near(I.obv(C).at(-1), R.obv_last);
  const v = I.vwap(C); near(v.at(-1), R.vwap_last); near(v[30], R.vwap_at30);
  const ha = I.heikinAshi(C); const l = ha.at(-1); near(l.open, R.ha_last[0]); near(l.high, R.ha_last[1]); near(l.low, R.ha_last[2]); near(l.close, R.ha_last[3]); near(ha[0].close, R.ha_first[3]);
  const sr = I.stochRsi(R.closes); near(sr.k.at(-1), R.stoch_k); near(sr.d.at(-1), R.stoch_d);
  near(I.realizedVol(R.closes, 365 * 24), R.rv, 1e-3);
});
test('indicateurs : pas assez de données → null, jamais une valeur inventée', () => {
  assert.deepEqual(I.sma([1, 2], 5), [null, null]); assert.deepEqual(I.ema([1, 2, 3], 5), [null, null, null]); assert.equal(I.rsi([1, 2, 3], 14).every((x) => x == null), true);
  assert.equal(I.realizedVol([1, 2], 10), null); assert.equal(I.rsi(Array(30).fill(5), 14).at(-1), 50);
});

test('bougies sous-minute : seaux UTC, ouverture/clôture par ordre, doublons et événements mal formés écartés, aucun seau inventé', () => {
  const T = 1_700_000_000, trades = [
    { time: T + 0.2, px: 100, sz: 1, tid: 1 }, { time: T + 0.9, px: 103, sz: 2, tid: 3 }, { time: T + 0.5, px: 98, sz: 1, tid: 2 }, // arrivé dans le désordre
    { time: T + 0.5, px: 98, sz: 1, tid: 2 }, // doublon
    { time: T + 1.2, px: 0, sz: 1, tid: 4 }, { time: T + 1.3, px: 101, sz: -1, tid: 5 }, { time: NaN, px: 1, sz: 1, tid: 6 }, // invalides
    { time: T + 12, px: 110, sz: 4, tid: 7 },
  ];
  const c = aggregateTrades(trades, 5), k = bucketStart(T, 5);
  assert.equal(c.length, 2); assert.deepEqual(c[0], { time: k, open: 100, high: 103, low: 98, close: 103, volume: 4, trades: 3, notional: 100 + 98 + 206 });
  assert.equal(c[1].time, bucketStart(T + 12, 5)); assert.ok(c[1].time - c[0].time > 5, 'le seau vide entre les deux n\'est pas inventé');
});
test('agrégateur en direct : un échange en retard donne le même résultat que l\'ordre correct ; fenêtre bornée', () => {
  const T = 1_700_000_000, tr = [{ time: T + 1, px: 10, sz: 1, tid: 'a' }, { time: T + 2, px: 12, sz: 1, tid: 'b' }, { time: T + 3, px: 9, sz: 2, tid: 'c' }];
  const live = new LiveAggregator(10); for (const t of [tr[0], tr[2], tr[1], tr[1]]) live.push(t);
  assert.deepEqual(live.list(), aggregateTrades(tr, 10));
  const small = new LiveAggregator(1, 3); for (let i = 0; i < 10; i++) small.push({ time: T + i, px: 1 + i, sz: 1, tid: `t${i}` });
  assert.equal(small.list().length, 3); assert.equal(small.list().at(-1).close, 10);
});
test('mise à jour de bougies : remplace le même instant, ajoute à la fin, ne mélange pas une bougie plus ancienne', () => {
  const l = [{ time: 10, close: 1 }, { time: 20, close: 2 }];
  assert.ok(applyCandle(l, { time: 20, close: 3 })); assert.equal(l.at(-1).close, 3);
  assert.ok(applyCandle(l, { time: 30, close: 4 })); assert.equal(l.length, 3);
  assert.ok(applyCandle(l, { time: 10, close: 9 })); assert.equal(l[0].close, 9);
  assert.equal(applyCandle(l, { time: 15, close: 5 }), false, 'plus ancienne et absente : non insérée en silence'); assert.equal(applyCandle(l, { time: 40, close: 0 }), false);
});

test('Hyperliquid : normalisation des bougies et du carnet, pagination sans doublon, rejet des données invalides', async () => {
  assert.deepEqual(normCandle({ t: 1_700_000_000_000, o: '1', h: '2', l: '0.5', c: '1.5', v: '10', n: 4 }), { time: 1_700_000_000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10, trades: 4 });
  assert.equal(normCandle({ t: 1, o: '0', h: '2', l: '1', c: '1', v: '1' }), null); assert.equal(normCandle({ t: 1, o: '1', h: '1', l: '2', c: '1', v: '1' }), null);
  const bk = parseBook({ coin: 'BTC', time: 1, levels: [[{ px: '99', sz: '2', n: 1 }], [{ px: '100', sz: '1', n: 1 }]] }); assert.equal(bk.crossed, false); assert.equal(parseBook({ levels: [[], []] }), null);
  assert.equal(parseBook({ levels: [[{ px: '101', sz: '1', n: 1 }], [{ px: '100', sz: '1', n: 1 }]] }).crossed, true, 'carnet croisé signalé');
  let calls = 0; const rows = (a, b) => Array.from({ length: b - a }, (_, i) => ({ t: (a + i + 1) * 60000, T: (a + i + 2) * 60000 - 1, o: '1', h: '2', l: '1', c: '1', v: '1', n: 1 }));
  const fetcher = async (u, o) => { calls++; const p = JSON.parse(o.body).req; return { ok: true, json: async () => (p.startTime === 0 ? rows(0, 5000) : rows(4999, 5100)) }; };
  const out = await hlCandles('BTC', '1m', 0, 1e12, { fetcher }); assert.equal(calls, 2); assert.equal(out.length, 5100); assert.ok(out.every((c, i) => i === 0 || c.time > out[i - 1].time));
  assert.deepEqual(tradesFromWs([{ time: 2000, px: '5', sz: '1', tid: 7, side: 'B' }, { time: 1, px: '0', sz: '1' }]), [{ time: 2, px: 5, sz: 1, tid: 7, side: 'B' }]);
});

class FakeWS { static all = []; constructor(u) { this.u = u; this.readyState = 0; this.sent = []; FakeWS.all.push(this); } send(m) { this.sent.push(JSON.parse(m)); } close() { this.readyState = 3; this.onclose?.(); } open() { this.readyState = 1; this.onopen?.(); } msg(o) { this.onmessage?.({ data: JSON.stringify(o) }); } }
test('WebSocket : abonnements rejoués à la reconnexion, attente exponentielle avec gigue, état stale puis reconnexion, routage par canal', () => {
  FakeWS.all = []; const timers = [], st = []; let t = 0;
  const s = new HLSocket({ WS: FakeWS, onStatus: (x) => st.push(x), setTimer: (f, d) => { timers.push({ f, d }); return timers.length; }, clearTimer: () => {}, rand: () => 1, now: () => t });
  const got = []; s.subscribe({ type: 'candle', coin: 'BTC', interval: '1m' }, (d) => got.push(['candle', d.c])); s.subscribe({ type: 'trades', coin: 'BTC' }, (d) => got.push(['trades', d.length]));
  s.connect(); const ws = FakeWS.all[0]; ws.open();
  assert.deepEqual(ws.sent.filter((x) => x.method === 'subscribe').map((x) => x.subscription.type), ['candle', 'trades']);
  ws.msg({ channel: 'candle', data: { s: 'BTC', i: '1m', c: '5' } }); ws.msg({ channel: 'candle', data: { s: 'ETH', i: '1m', c: '9' } }); ws.msg({ channel: 'trades', data: [{ coin: 'BTC' }, { coin: 'BTC' }] }); ws.msg({ channel: 'trades', data: [{ coin: 'SOL' }] });
  assert.deepEqual(got, [['candle', '5'], ['trades', 2]]);
  t = 25000; timers.at(-1).f(); assert.equal(s.status, 'stale'); // plus de message depuis 25 s
  t = 45000; timers.at(-1).f(); assert.equal(ws.readyState, 3); assert.equal(s.status, 'reconnecting'); // trop longtemps muet : fermeture puis reconnexion
  const d1 = timers.at(-1).d; timers.at(-1).f(); const ws2 = FakeWS.all[1]; ws2.open();
  assert.equal(ws2.sent.filter((x) => x.method === 'subscribe').length, 2, 'abonnements rejoués'); assert.equal(s.status, 'open');
  ws2.close(); ws2.onclose; assert.ok(timers.at(-1).d >= d1 && timers.at(-1).d <= 30000);
  s.close(); assert.equal(s.status, 'closed');
});

test('scanner : observations réelles seulement, seuils explicites, financement proche de la référence = pas un signal', () => {
  const c = (o) => ({ coin: 'X', mark: 1, prevDay: 1, change24hPct: 0, fundingAnnPct: 10.95, oiUsd: 1e8, volUsd: 1e8, premium: 0, ...o });
  assert.deepEqual(scan([c({}), c({ coin: 'Y', change24hPct: 50, volUsd: 1e5 })]), [], 'calme, ou trop peu liquide');
  const s = scan([c({ coin: 'A', change24hPct: -22 }), c({ coin: 'B', fundingAnnPct: 90 }), c({ coin: 'C', premium: 0.004 }), c({ coin: 'D', volUsd: 5e8, oiUsd: 1e8 })]);
  assert.deepEqual(s.map((x) => `${x.coin}:${x.kind}:${x.severity}`).sort(), ['A:move:3', 'B:funding:3', 'C:premium:2', 'D:turnover:1']); assert.ok(s.every((x) => x.observed && x.source));
  near(aggregateFunding([c({ fundingAnnPct: 10, oiUsd: 1 }), c({ fundingAnnPct: 40, oiUsd: 3 })]), 32.5); assert.equal(aggregateFunding([]), null);
});

import { squarify } from '../public/axon/lib/treemap.js';
test('carte thermique : surfaces proportionnelles, aucun recouvrement, tout reste dans le cadre', () => {
  const items = [50, 30, 20, 10, 5, 5, 1, 0, -3].map((weight, i) => ({ id: i, weight }));
  const r = squarify(items, 10, 20, 400, 300); assert.equal(r.length, 7, 'poids nuls ou négatifs écartés');
  const total = 121, area = 400 * 300;
  for (const t of r) { near(t.w * t.h, (t.item.weight / total) * area, 1e-6); assert.ok(t.x >= 10 - 1e-9 && t.y >= 20 - 1e-9 && t.x + t.w <= 410 + 1e-9 && t.y + t.h <= 320 + 1e-9); }
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; assert.ok(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6, `${i}/${j} se recouvrent`); }
  assert.deepEqual(squarify([], 0, 0, 10, 10), []); assert.deepEqual(squarify(items, 0, 0, 0, 10), []);
});
