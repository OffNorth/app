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

import { parseInstruments, normLiq, parseLiqRows, normTrade, hlSide, OkxSocket } from '../public/axon/lib/okx.js';
import { LiqStore, liqBuckets } from '../public/axon/lib/liq.js';
import { FlowTracker } from '../public/axon/lib/flow.js';

const INST = parseInstruments([{ instId: 'BTC-USDT-SWAP', instFamily: 'BTC-USDT', ctType: 'linear', settleCcy: 'USDT', ctVal: '0.01', state: 'live' }, { instId: 'BTC-USD-SWAP', instFamily: 'BTC-USD', ctType: 'inverse', settleCcy: 'BTC', ctVal: '100', state: 'live' }, { instId: 'X-USDT-SWAP', instFamily: 'X-USDT', ctType: 'linear', settleCcy: 'USDT', ctVal: '0', state: 'live' }]);
test('OKX : seuls les contrats USDT linéaires valides sont retenus', () => { assert.deepEqual([...INST.keys()], ['BTC-USDT-SWAP']); assert.equal(INST.get('BTC-USDT-SWAP').coin, 'BTC'); });
test('OKX : liquidation = contrats × valeur du contrat × prix de faillite ; invalides écartées', () => {
  const l = normLiq({ sz: '16.47', bkPx: '43587.9', posSide: 'long', side: 'sell', ts: '1796506811429' }, 'BTC-USDT-SWAP', INST.get('BTC-USDT-SWAP'));
  near(l.base, 0.1647, 1e-12); near(l.usd, 0.1647 * 43587.9, 1e-6); assert.equal(l.side, 'long'); assert.equal(l.t, 1796506811429);
  for (const bad of [{ sz: '0', bkPx: '1', posSide: 'long', ts: '1' }, { sz: '1', bkPx: '0', posSide: 'long', ts: '1' }, { sz: '1', bkPx: '1', posSide: 'net', ts: '1' }, { sz: '1', bkPx: '1', posSide: 'long' }]) assert.equal(normLiq(bad, 'BTC-USDT-SWAP', INST.get('BTC-USDT-SWAP')), null);
  assert.equal(parseLiqRows([{ instId: 'ETH-USDT-SWAP', details: [{ sz: '1', bkPx: '1', posSide: 'long', ts: '1' }] }], INST).length, 0, 'instrument inconnu écarté');
});
test('OKX : échanges — côté du taker et taille en monnaie de base', () => {
  const t = normTrade({ px: '100', sz: '50', side: 'sell', ts: '2000', tradeId: '9' }, { ctVal: 0.01 }); near(t.sz, 0.5, 1e-12); assert.equal(t.side, 'sell'); assert.equal(t.time, 2);
  assert.equal(normTrade({ px: '100', sz: '1', side: 'x', ts: '1', tradeId: '1' }, { ctVal: 1 }), null); assert.equal(hlSide('B'), 'buy'); assert.equal(hlSide('A'), 'sell'); assert.equal(hlSide('?'), null);
});
test('LiqStore : doublons, fenêtres, couverture honnête, cascades, regroupement par bougie', () => {
  const now = 10_000_000, mk = (id, t, side, usd, coin = 'BTC') => ({ id, t, coin, inst: coin + '-USDT-SWAP', side, px: 1, base: usd, usd });
  const s = new LiqStore(); s.since = now - 60_000;
  assert.ok(s.add(mk('a', now - 1000, 'long', 100))); assert.equal(s.add(mk('a', now - 1000, 'long', 100)), false);
  s.add(mk('b', now - 2000, 'short', 40)); s.add(mk('c', now - 90_000, 'long', 500)); s.add(mk('d', now - 3000, 'long', 700, 'ETH'));
  let w = s.window(60_000, { coin: 'BTC', now }); assert.equal(w.longUsd, 100); assert.equal(w.shortUsd, 40); assert.equal(w.n, 2); assert.equal(w.complete, true);
  w = s.window(300_000, { coin: 'BTC', now }); assert.equal(w.longUsd, 600); assert.equal(w.complete, false, 'avant l\'ouverture de la page : non couvert'); assert.equal(w.coveredFrom, now - 60_000);
  s.addHistory('BTC', [mk('h1', now - 200_000, 'short', 10)], 100, now); assert.equal(s.window(300_000, { coin: 'BTC', now }).complete, true, 'historique non plein : tout est couvert');
  s.addHistory('SOL', Array.from({ length: 100 }, (_, i) => mk('s' + i, now - 1000 * (i + 1), 'long', 1, 'SOL')), 100, now); assert.equal(s.coverFrom('SOL'), now - 100_000, 'page pleine : couverture limitée à la plus ancienne ligne');
  assert.deepEqual(s.cascades(60_000, 600, now).map((c) => [c.coin, c.side]), [['ETH', 'long']]); assert.equal(s.byCoin(60_000, now)[0].coin, 'ETH');
  const b = liqBuckets(s.list, 'BTC', 60); assert.equal([...b.values()].reduce((a, x) => a + x.longUsd + x.shortUsd, 0), 100 + 40 + 500 + 10);
});
test('FlowTracker : delta, fenêtres, doublons, CVD sans intervalle inventé, gros échanges', () => {
  const f = new FlowTracker(); const now = 1000;
  const T = (tid, time, side, px = 10, sz = 1) => ({ tid, time, side, px, sz });
  assert.ok(f.push(T(1, 995, 'buy', 10, 3))); assert.equal(f.push(T(1, 995, 'buy', 10, 3)), false); f.push(T(2, 990, 'sell', 10, 1)); f.push(T(3, 900, 'sell', 10, 5)); assert.equal(f.push({ tid: 9, time: 1, px: 1, sz: 1, side: 'x' }), false);
  const [m1, m5] = f.windows([60, 300], now); assert.equal(m1.buyUsd, 30); assert.equal(m1.sellUsd, 10); assert.equal(m1.delta, 20); assert.equal(m1.n, 2); near(m1.buyPct, 75, 1e-9); assert.equal(m5.sellUsd, 60); assert.equal(m1.complete, true); assert.equal(m5.complete, false, 'données depuis 900 s seulement');
  const c = f.cvd(15); assert.deepEqual(c.map((x) => x.time), [900, 990]); assert.equal(c.at(-1).cvd, -50 + (20)); assert.equal(f.big(25).length, 2); assert.equal(FlowTracker.bigThreshold(1e9), 20000); assert.equal(FlowTracker.bigThreshold(1), 10000); assert.equal(FlowTracker.bigThreshold(1e12), 500000);
});
test('OkxSocket : abonnement rejoué après reconnexion, routage par canal, pong ignoré, stale', () => {
  const timers = []; const socks = []; let nowV = 0;
  class FakeWS { constructor(u) { this.u = u; this.sent = []; this.readyState = 0; socks.push(this); } send(x) { this.sent.push(x); } close() { this.readyState = 3; this.onclose?.(); } open() { this.readyState = 1; this.onopen(); } msg(o) { this.onmessage({ data: typeof o === 'string' ? o : JSON.stringify(o) }); } }
  const st = []; const s = new OkxSocket({ WS: FakeWS, onStatus: (x) => st.push(x), setTimer: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimer: () => {}, rand: () => 1, now: () => nowV });
  const got = []; s.connect(); socks[0].open(); s.subscribe({ channel: 'liquidation-orders', instType: 'SWAP' }, (d) => got.push(d)); s.subscribe({ channel: 'trades', instId: 'BTC-USDT-SWAP' }, (d) => got.push(['t', d]));
  socks[0].msg('pong'); socks[0].msg({ arg: { channel: 'liquidation-orders', instType: 'SWAP' }, data: [{ x: 1 }] }); socks[0].msg({ arg: { channel: 'trades', instId: 'ETH-USDT-SWAP' }, data: [{ y: 1 }] }); socks[0].msg({ event: 'subscribe', arg: {} });
  assert.deepEqual(got, [[{ x: 1 }]], 'seul le canal abonné reçoit'); assert.equal(s.msgCount, 3, 'pong non compté');
  nowV = 30000; timers.at(-1).f(); assert.equal(s.status, 'stale'); socks[0].close(); assert.equal(s.status, 'reconnecting'); timers.at(-1).f(); socks[1].open();
  assert.equal(socks[1].sent.length, 2, 'deux abonnements rejoués'); assert.equal(s.status, 'open');
});

import { signal, PaperBook, CFG } from '../public/axon/lib/agent.js';
const mkC = (closes, spread = 1) => closes.map((c, i) => ({ time: 1000 + i * 900, open: c, high: c + spread, low: c - spread, close: c, volume: 1 }));
// tendance haussière puis repli : EMA20 > EMA50, RSI bas
const upThenDip = () => { const a = Array.from({ length: 90 }, (_, i) => 100 + i * 0.5); for (let i = 0; i < 8; i++) a.push(a.at(-1) - 0.9); a.push(a.at(-1)); return mkC(a, 0.6); };
test('Agent : signal long en tendance haussière avec repli ; stop/objectif cohérents', () => {
  const c = upThenDip(), px = c.at(-1).close; const s = signal(c, { price: px, fundingAnnPct: 10, liq5m: { longUsd: 0, shortUsd: 0 } });
  assert.equal(s.side, 'long', JSON.stringify(s)); assert.ok(s.stop < px && s.target > px); near((s.target - px) / (px - s.stop), CFG.rr, 1e-9); assert.ok(s.why.length >= 3);
});
test('Agent : filtres financement et cascade bloquent, historique court refusé', () => {
  const c = upThenDip(), px = c.at(-1).close, base = { price: px, fundingAnnPct: 10, liq5m: { longUsd: 0, shortUsd: 0 } };
  assert.match(signal(c, { ...base, fundingAnnPct: 120 }).none, /financement/); assert.match(signal(c, { ...base, liq5m: { longUsd: 3e6, shortUsd: 0 } }).none, /cascade/);
  assert.match(signal(c.slice(0, 30), base).none, /insuffisant/); assert.ok(signal(mkC(Array(80).fill(100)), base).none, 'marché plat : aucune configuration');
});
test('PaperBook : taille par le risque, frais, stop et objectif, levier plafonné', () => {
  const b = new PaperBook({ ...CFG, slipBps: 0, feeRate: 0 }); const now = 1_700_000_000_000, marks = { X: 100 };
  const p = b.open({ coin: 'X', side: 'long', entry: 100, stop: 98, target: 104, now }, marks); near(p.qty, (100000 * 0.005) / 2, 1e-9); near(p.riskUsd, 500, 1e-9);
  assert.equal(b.onTick({ X: 101 }, now + 1000).length, 0); const r = b.onTick({ X: 104.5 }, now + 2000); assert.equal(r[0].reason, 'objectif'); near(r[0].pnl, 1000, 1e-6); near(r[0].r, 2, 1e-9); near(b.equity({}), 101000, 1e-6);
  const q = b.open({ coin: 'Y', side: 'short', entry: 50, stop: 51, target: 48, now: now + 5000 }, {}); assert.ok(q.notional <= b.equity({}) * 3 + 1e-6, 'levier plafonné'); const s = b.onTick({ Y: 51.2 }, now + 6000); assert.equal(s[0].reason, 'stop'); assert.ok(s[0].pnl < 0);
});
test('PaperBook : frais et glissement dégradent le résultat ; blocages (max positions, doublon, délai, perte journalière, coupe-circuit)', () => {
  const b = new PaperBook(); const now = 1_700_000_000_000; const p = b.open({ coin: 'A', side: 'long', entry: 100, stop: 99, target: 102, now }, {}); assert.ok(p.entry > 100 && p.feeIn > 0);
  const rec = b.close(p, 100, 'test', now + 1, {}); assert.ok(rec.pnl < 0, 'aller-retour au même prix = perte (frais + glissement)');
  assert.equal(b.canOpen('A', now + 1000, {}).ok, false, 'délai après sortie'); assert.equal(b.canOpen('B', now + 1000, {}).ok, true);
  for (const c of ['B', 'C', 'D']) b.open({ coin: c, side: 'long', entry: 10, stop: 9.5, target: 11, now }, {}); assert.match(b.canOpen('E', now, {}).why, /3 positions/); assert.match(b.canOpen('B', now, {}).why, /3 positions|déjà/);
  const f = b.flatten({ B: 9, C: 9, D: 9 }, now + 5000); assert.equal(f.length, 3); assert.equal(b.s.halted, 'daily', 'pertes cumulées > 2 % : pause journalière'); assert.match(b.canOpen('Z', now + 6000, {}).why, /journalière/);
  const nextDay = now + 26 * 3600e3; assert.equal(b.canOpen('Z', nextDay, {}).ok, true, 'reprise le jour suivant'); b.kill(); assert.match(b.canOpen('Z', nextDay, {}).why, /coupe-circuit/);
});

import { parseStables, parseBtc, parseEth, chainSignals } from '../public/axon/lib/chain.js';
test('On-chain : stablecoins — total, variations, jetons non-USD écartés, période manquante = variation inconnue', () => {
  const mk = (symbol, now, d1, d7, d30, pegType = 'peggedUSD') => ({ symbol, name: symbol, pegType, circulating: { peggedUSD: now }, circulatingPrevDay: { peggedUSD: d1 }, circulatingPrevWeek: { peggedUSD: d7 }, circulatingPrevMonth: { peggedUSD: d30 } });
  const s = parseStables({ peggedAssets: [mk('USDT', 100, 101, 102, 110), mk('USDC', 50, 50, 49, 40), mk('EURC', 999, 1, 1, 1, 'peggedEUR')] });
  near(s.total, 150, 1e-9); near(s.chg1d, (150 / 151 - 1) * 100, 1e-9); near(s.chg30d, (150 / 150 - 1) * 100, 1e-9); assert.equal(s.top.length, 2, 'EUR écarté');
  assert.equal(parseStables({ peggedAssets: [mk('X', 10, 0, 0, 0)] }).chg1d, null, 'période absente : variation inconnue, pas 0'); const part = parseStables({ peggedAssets: [mk('A', 100, 100, 100, 100), mk('B', 5, 0, 0, 0)] }); near(part.chg1d, 0, 1e-9); assert.equal(part.total, 105);  assert.equal(parseStables({ peggedAssets: [mk('A', 100, 100, 100, 100), mk('B', 50, 0, 0, 0)] }).chg1d, null, 'couverture < 90 %'); assert.equal(parseStables({ peggedAssets: [] }), null); assert.equal(parseStables(null), null);
});
test('On-chain : Bitcoin et Ethereum — analyse, données invalides refusées, signaux observés', () => {
  const b = parseBtc({ fees: { fastestFee: 60, hourFee: 30, economyFee: 5 }, mempool: { count: 1000, vsize: 5e6 }, blocks: [{ height: 10, timestamp: 100, tx_count: 3000 }], diff: { progressPercent: 50, difficultyChange: -2, estimatedRetargetDate: 5 }, hash: { currentHashrate: 9e20 } });
  assert.equal(b.fees.fast, 60); assert.equal(b.mempoolMB, 5); assert.equal(b.blockTime, 100000); near(b.hashEh, 900, 1e-9); assert.equal(parseBtc({ fees: {}, blocks: [] }), null);
  const e = parseEth({ number: '0x10', timestamp: '0x64', baseFeePerGas: '0x3b9aca00', gasUsed: '0x32', gasLimit: '0x64', transactions: [1, 2, 3] }); assert.equal(e.height, 16); near(e.baseGwei, 1, 1e-9); assert.equal(e.tx, 3); near(e.gasUsedPct, 50, 1e-9); assert.equal(parseEth({}), null);
  const sig = chainSignals({ stables: { chg1d: -0.8, chg7d: 0.1 }, btc: b }, 5); assert.deepEqual(sig.map((x) => x.id), ['stable-out', 'btc-fee']); assert.equal(chainSignals({ stables: { chg1d: 0.1, chg7d: 0.2 }, btc: { fees: { fast: 5 } } }).length, 0);
});

import { sigBreakout, sigMeanRev, sigFunding, sigLiqRev, evaluateAll, STRATS } from '../public/axon/lib/agent.js';
const flat = (n = 80, v = 100) => Array(n).fill(v);
const ctxOk = (px, extra = {}) => ({ price: px, fundingAnnPct: 10, liq5m: { longUsd: 0, shortUsd: 0 }, ...extra });
test('Stratégies : cassure (volume requis, filtres), retour à la moyenne, contrarien financement, rebond cascade', () => {
  // cassure : plat puis grosse bougie haussière à fort volume
  const base = mkC([...flat(70, 100).map((v, i) => v + Math.sin(i) * 0.3), 100.1, 102.5, 102.6], 0.3); base[base.length - 2].volume = 5; base[base.length - 2].close = 102.5; base[base.length - 2].high = 102.7;
  const bo = sigBreakout(base, ctxOk(102.6)); assert.equal(bo.side, 'long', JSON.stringify(bo)); assert.ok(bo.stop < 102.6 && bo.target > 102.6);
  base[base.length - 2].volume = 1; assert.match(sigBreakout(base, ctxOk(102.6)).none, /sans volume/); base[base.length - 2].volume = 5; assert.match(sigBreakout(base, ctxOk(110)).none, /trop avancée/); assert.match(sigBreakout(base, ctxOk(102.6, { fundingAnnPct: 150 })).none, /financement/);
  // retour à la moyenne : plat puis chute brutale sous la bande, RSI bas
  const down = mkC([...flat(70, 100).map((v, i) => v + Math.sin(i) * 0.3), 99, 97, 95, 93, 90, 90], 0.4); const mr = sigMeanRev(down, ctxOk(90.2)); assert.equal(mr.side, 'long', JSON.stringify(mr)); assert.ok(mr.target > 90.2 && mr.stop < 90.2);
  assert.match(sigMeanRev(mkC(flat(80)), ctxOk(100)).none, /pas d'excès|indisponibles/);
  // financement
  const up = mkC([...flat(70, 100).map((v, i) => v + Math.sin(i) * 0.3), 99.5, 99, 98.8], 0.5); const fs = sigFunding(up, ctxOk(98.7, { fundingAnnPct: 130 })); assert.equal(fs.side, 'short', JSON.stringify(fs)); assert.match(sigFunding(up, ctxOk(98.7)).none, /pas d'extrême/);
  // cascade
  const lr = sigLiqRev(down, ctxOk(90.2, { liq5m: { longUsd: 3e6, shortUsd: 0 } })); assert.equal(lr.side, 'long', JSON.stringify(lr)); assert.match(sigLiqRev(down, ctxOk(90.2)).none, /aucune cascade/);
  // toutes : historique court refusé, aucune exception, ids uniques
  const all = evaluateAll(mkC(flat(20)), ctxOk(100)); assert.equal(all.length, STRATS.length); assert.ok(all.every((x) => x.none && /insuffisant/.test(x.none))); assert.equal(new Set(STRATS.map((s) => s.id)).size, STRATS.length);
  assert.ok(evaluateAll(null, ctxOk(100)).every((x) => x.none), 'données nulles : aucune exception');
});

import { backtest, consensus, makeBtcFilter, maxDrawdownPct, evaluateWithConsensus, STRATS_ALL, BT_IDS } from '../public/axon/lib/agent.js';
const wave = (n, seed = 1) => { let x = 100, r = seed; const out = []; for (let i = 0; i < n; i++) { r = (r * 1103515245 + 12345) % 2147483648; const d = ((r / 2147483648) - 0.5) * 2.2 + Math.sin(i / 14) * 0.5, o = x; x = Math.max(5, x + d); out.push({ time: 1_700_000_000 + i * 900, open: o, high: Math.max(o, x) + 0.4, low: Math.min(o, x) - 0.4, close: x, volume: 100 + ((r >> 3) % 150) }); } return out; };
test('backtest : déterministe, sans regard vers l\'avenir', () => {
  const c = wave(900); for (const id of BT_IDS) {
    const a = backtest(c, id), b = backtest(c, id); assert.deepEqual(a.closed.map((t) => t.pnl), b.closed.map((t) => t.pnl), 'déterministe');
    const cut = backtest(c.slice(0, 600), id); const ref = a.closed.filter((t) => t.exitT < c[598].time * 1000), got = cut.closed.filter((t) => t.exitT < c[598].time * 1000);
    assert.deepEqual(got.map((t) => [t.entry, t.exit, t.side]), ref.map((t) => [t.entry, t.exit, t.side]), `${id} : les trades passés ne changent pas quand on retire le futur`);
    for (const t of a.closed) assert.ok(c.some((k) => Math.abs(k.open * (1 + (t.side === 'long' ? 1 : -1) * 1e-4) - t.entry) < 1e-9), 'entrée = ouverture d\'une bougie (+glissement)');
  }
});
test('backtest : frais comptés et statistiques cohérentes', () => {
  const r = backtest(wave(1500, 7), 'trend'); assert.ok(r.n >= 0); if (r.n) { assert.equal(r.n, r.closed.length); assert.ok(r.maxDdPct >= 0); assert.ok(r.closed.every((t) => t.pnl < t.qty * Math.abs(t.exit - t.entry) + 1e-6)); }
  assert.equal(backtest(wave(40), 'trend').n, 0);
});
test('consensus, filtre BTC, drawdown', () => {
  const L = (id, st) => ({ id, name: id, side: 'long', entry: 100, stop: 100 - st, target: 100 + 2 * st, why: ['x'] }), N = (id) => ({ id, name: id, none: 'rien' });
  assert.ok(consensus([L('trend', 1), N('breakout')]).none, '1 seul signal : pas assez');
  const c = consensus([L('trend', 1), L('breakout', 2), N('meanrev')]); assert.equal(c.side, 'long'); assert.equal(c.stop, 98, 'stop le plus large');
  assert.ok(consensus([L('trend', 1), { ...L('breakout', 1), side: 'short' }]).none, 'avis opposés');
  const btc = Array.from({ length: 200 }, (_, i) => ({ time: i * 900, close: i < 150 ? 100 : 94 })), f = makeBtcFilter(btc);
  assert.ok(f(190 * 900, 'long'), 'BTC −6 % : long bloqué'); assert.equal(f(190 * 900, 'short'), null); assert.equal(f(120 * 900, 'long'), null); assert.equal(f(50 * 900, 'long'), null, 'pas assez d\'historique : pas de blocage');
  assert.ok(Math.abs(maxDrawdownPct([110, 99, 120, 108], 100) - 10) < 1e-9);
  assert.equal(evaluateWithConsensus(wave(30), { price: 100 }).length, STRATS_ALL.length);
});

import { STRATS_LIVE, evaluateLive } from '../public/axon/lib/agent.js';
import * as SRV from '../supabase/functions/axon-agent/agent.js';
test('agent live : 5 stratégies de tendance actives, les 15 min sont retirées', () => {
  assert.deepEqual(STRATS_LIVE.map((s) => s.id), ['mom30', 'ema200', 'donchian', 'supertrend', 'ema2050d']);
  assert.equal(evaluateLive({ price: 100, byTf: {} }).length, 5); assert.ok(evaluateLive({ price: 100 }).every((r) => r.none));
});
test('copie serveur identique à la page (mêmes signaux et sorties sur mêmes bougies)', () => {
  const mk = (n, seed, tf) => { let x = 100, r = seed; const o = []; for (let i = 0; i < n; i++) { r = (r * 1103515245 + 12345) % 2147483648; const d = ((r / 2147483648) - 0.46) * 2.4 + Math.sin(i / 30) * 0.6, op = x; x = Math.max(5, x + d); o.push({ time: 1_700_000_000 + i * tf, open: op, high: Math.max(op, x) + 0.5, low: Math.min(op, x) - 0.5, close: x, volume: 100 + (r % 90) }); } return o; };
  let compared = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) for (const s of STRATS_LIVE) { const cs = mk(s.tf === '1d' ? 160 : 420, seed, s.tf === '1d' ? 86400 : 14400), t = SRV.STRATS.find((x) => x.id === s.id); assert.ok(t, s.id);
    for (let k = 90; k <= cs.length; k += 7) { const w = cs.slice(0, k), px = w[w.length - 1].open, a = JSON.stringify(s.fn(w, { price: px })), b = JSON.stringify(t.fn(w, { price: px })); assert.equal(a, b, `${s.id} @${k}`); for (const side of ['long', 'short']) assert.equal(s.exit(w, side), t.exit(w, side)); compared++; } }
  assert.ok(compared > 100);
});
