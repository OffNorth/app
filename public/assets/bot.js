// Catégorie « Bot » : terminal de suivi du bot de paper trading (simulation, argent fictif).
// État publié par le bot toutes les 15 s environ (/api/bot) : comptes FTMO et Lucid simulés, positions ouvertes avec
// entrée / SL / TP, trades clôturés. Graphique : le vrai graphique TradingView (widget, après consentement) par défaut ;
// vue « Trades du bot » : TradingView Lightweight Charts™ (servie par le site), bougies Yahoo (/api/candles), lignes
// d'entrée, de stop et d'objectif de chaque position, repères des trades clôturés.
// Mise en page « terminal » : bandeau d'état, liste des marchés, graphique, comptes, blotter à onglets.

import { createBotX } from './botx.js';
import { createMcSim } from './mcsim.js';

const LIB = '/vendor/lightweight-charts/lightweight-charts.standalone.production.js';
const TFS = ['1m', '5m', '15m', '1h', '1d'];
const TF_SEC = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400 };
const TV_TF = { '1m': '1', '5m': '5', '15m': '15', '1h': '60', '1d': 'D' };
const SRC_KEY = 'marches:botChart';
const ZONES_KEY = 'marches:botZones'; // zones des trades sur le graphique : récentes, toutes ou aucune
const readSrc = () => { try { return localStorage.getItem(SRC_KEY) === 'tv' ? 'tv' : 'bot'; } catch { return 'bot'; } };
const TV = { gold: 'COMEX:GC1!', nas100: 'NASDAQ:NDX', spx: 'SP:SPX', eurusd: 'FX:EURUSD', silver: 'COMEX:SI1!', dow: 'DJ:DJI', russell: 'TVC:RUT', nasx: 'CME_MINI:NQ1!', sol: 'BINANCE:SOLUSDT.P',
  tlt: 'NASDAQ:TLT', googl: 'NASDAQ:GOOGL', pltr: 'NASDAQ:PLTR', lly: 'NYSE:LLY', ba: 'NYSE:BA', tsla: 'NASDAQ:TSLA', ung: 'AMEX:UNG' };
// Symboles intégrables dans le widget (les indices et futures n'y sont pas disponibles : CFD équivalents, comme sur FTMO)
const TV_EMBED = { ...TV, gold: 'OANDA:XAUUSD', nas100: 'CAPITALCOM:US100', spx: 'CAPITALCOM:US500', silver: 'OANDA:XAGUSD', dow: 'CAPITALCOM:US30', russell: 'CAPITALCOM:RTY', btc: 'BINANCE:BTCUSDT.P', eth: 'BINANCE:ETHUSDT.P', nasx: 'CAPITALCOM:US100', sol: 'BINANCE:SOLUSDT.P' };
// Bouton « TV ↗ » : un marché qu'on peut trader, pas l'indice. Compte FTMO choisi → CFD ; sinon → contrat futures des prop firms
const TV_FUT = { nas100: 'CME_MINI:NQ1!', spx: 'CME_MINI:ES1!', dow: 'CBOT_MINI:YM1!', russell: 'CME_MINI:RTY1!' };
const FUT = { nas100: ['NQ', 'NQ=F', 0.25], spx: ['ES', 'ES=F', 0.25], dow: ['YM', 'YM=F', 1], russell: ['RTY', 'RTY=F', 0.1] }; // nom, symbole Yahoo, pas de cotation
/** Écart future − indice : médiane des 15 dernières minutes cotées par les deux (jamais un cours figé contre un cours en direct). */
export function futBasis(idx, fut) {
  const at = new Map((fut || []).map((c) => [c[0], c[4]]));
  const d = (idx || []).filter((c) => c[0] % 60 === 0 && at.has(c[0])).slice(-15);
  if (d.length < 5) return null;
  const v = d.map((c) => at.get(c[0]) - c[4]).sort((a, b) => a - b);
  return { basis: v[v.length >> 1], at: d[d.length - 1][0] };
}
const tvTrade = (market, firm) => (firm === 'FTMO' || firm === 'The5ers' ? TV_EMBED[market] : TV_FUT[market] || TV[market] || TV_EMBED[market]) || '';
const tvHref = (sym) => (sym ? `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}` : 'https://www.tradingview.com/chart/');
// Code court affiché à la place d'un émoji (contrat équivalent)
const CODE = { btc: 'BTC', eth: 'ETH', gold: 'XAU', nas100: 'NDX', spx: 'SPX', eurusd: 'EURUSD', silver: 'XAG', dow: 'DJI', russell: 'RUT', nasx: 'NQ', sol: 'SOL' };
const LIVE_MS = 15_000;
const CANDLE_MS = 30_000;
const PAGE = 40;
const local = (sec) => sec - new Date(sec * 1000).getTimezoneOffset() * 60;

/*
 * Or et argent en temps réel : bougies des contrats perpétuels publics de Binance (XAUUSDT / XAGUSDT), lues
 * directement par le navigateur (sans compte ni clé ; Yahoo a ≈ 10 min de retard). Les trades du bot sont publiés à
 * l'échelle Yahoo : ils sont décalés de l'écart Binance − Yahoo (celui du bot s'il trade sur Binance, sinon la médiane
 * des clôtures communes). Binance injoignable (pays bloqué) ou écart inconnu : bougies Yahoo, comme avant.
 */
const BN_SYM = { gold: 'XAUUSDT', silver: 'XAGUSDT', btc: 'BTCUSDT', eth: 'ETHUSDT', sol: 'SOLUSDT' };
const BN_CRYPTO = new Set(['btc', 'eth', 'sol']); // cotent 24 h / 24, même échelle que le bot (pas de décalage)
const NYH = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', hour12: false });
/** Marché des métaux ouvert (dimanche 18 h → vendredi 17 h à New York, pause de 17 h) : Binance cote aussi le week-end. */
function metalsOpen(t) {
  const p = Object.fromEntries(NYH.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  const h = Number(p.hour) % 24;
  if (p.weekday === 'Sat') return false;
  if (p.weekday === 'Sun') return h >= 18;
  if (p.weekday === 'Fri') return h < 17;
  return h !== 17;
}
async function getJSONTimeout(url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
// Binance n'autorise pas la lecture directe depuis un site web (CORS) : toujours le relais du site (/api/bn, serveur en Europe)
function binanceRows(sym, tf) { return getJSONTimeout(`/api/bn?symbol=${sym}&interval=${tf}`, 8000); }
async function binanceCandles(id, tf, yahoo, botBasis) {
  const sym = BN_SYM[id];
  if (!sym || tf === '1d') return null;
  try {
    const rows = await binanceRows(sym, tf);
    const bars = (Array.isArray(rows) ? rows : []).map((r) => [Math.floor(Number(r[0]) / 1000), +r[1], +r[2], +r[3], +r[4], +r[5]])
      .filter((b) => b[4] > 0 && (BN_CRYPTO.has(id) || metalsOpen(b[0])));
    if (bars.length < 10) return null;
    let shift = BN_CRYPTO.has(id) ? 0 : Number.isFinite(botBasis) ? botBasis : null;
    if (shift === null) {
      const ym = new Map((yahoo || []).map((c) => [c[0], c[4]]));
      const d = bars.filter((b) => ym.has(b[0])).slice(-60).map((b) => b[4] - ym.get(b[0])).sort((x, y) => x - y);
      if (d.length >= 3) shift = d[Math.floor(d.length / 2)];
    }
    return shift === null ? null : { candles: bars, shift, sym };
  } catch {
    return null;
  }
}


// Thème sombre de TradingView (couleurs des bougies, grille, réticule, volume)
const TVC = { bg: '#0f1217', txt: '#b2b5be', grid: 'rgba(42, 46, 57, 0.55)', line: '#2a2e39', cross: '#9598a1', label: '#363a45',
  up: '#089981', dn: '#f23645', volUp: 'rgba(8, 153, 129, 0.45)', volDn: 'rgba(242, 54, 69, 0.45)', entry: '#2962ff',
  font: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' };
const TVC_DARK = { ...TVC };
const TVC_LIGHT = { ...TVC, bg: '#ffffff', txt: '#131722', grid: 'rgba(42, 46, 57, 0.07)', line: '#e0e3eb', cross: '#9598a1', label: '#6a6d78' };
// Thème noir et gris (par défaut) : fond noir, bougies claires en hausse et gris foncé en baisse ; zones des trades en vert et rouge
const TVC_NOIR = { ...TVC, bg: '#0c0c0d', txt: '#a9a9ae', grid: 'rgba(255, 255, 255, 0.045)', line: '#2a2a2d', cross: '#8a8a90', label: '#3a3a3e',
  up: '#e6e6e8', dn: '#66666b', volUp: 'rgba(230, 230, 232, 0.28)', volDn: 'rgba(110, 110, 115, 0.35)', entry: '#ffffff' };
const isNoir = () => document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.larp === 'noir';
const isLight = () => document.documentElement.dataset.theme === 'light';
/** Couleurs du graphique selon le thème du site (sombre / clair). */
function applyChartTheme() { Object.assign(TVC, isLight() ? TVC_LIGHT : isNoir() ? TVC_NOIR : TVC_DARK); }

/**
 * Zones d'un trade, comme l'outil « position longue / courte » de TradingView : rouge de l'entrée au stop d'origine,
 * vert de l'entrée à l'objectif (ou au cours de sortie si l'objectif n'est pas connu), de l'entrée à la sortie
 * (position ouverte : jusqu'à la dernière bougie et un peu au-delà). Trait pointillé de l'entrée à la sortie.
 */
class PositionZones {
  constructor(prec, locale) { this.zones = []; this.times = []; this.sec = 60; this.prec = prec; this.locale = locale; this.chart = null; this.series = null; this.req = null; }
  attached({ chart, series, requestUpdate }) { this.chart = chart; this.series = series; this.req = requestUpdate; }
  detached() { this.chart = null; this.series = null; this.req = null; }
  set(zones, times, sec) { this.zones = zones; this.times = times; this.sec = sec; this.req?.(); }
  updateAllViews() {}
  // Temps → position logique (fractionnaire) dans la liste des bougies, y compris avant / après
  logical(t) {
    const T = this.times; const n = T.length;
    if (!n) return null;
    if (t <= T[0]) return (t - T[0]) / this.sec;
    if (t >= T[n - 1]) return n - 1 + (t - T[n - 1]) / this.sec;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
    return lo + Math.min(1, (t - T[lo]) / Math.max(1, T[hi] - T[lo]));
  }
  fmt(v) { return v.toLocaleString(this.locale, { minimumFractionDigits: this.prec, maximumFractionDigits: this.prec }); }
  paneViews() {
    return [{ zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.draw(target) }) }];
  }
  draw(target) {
    const ch = this.chart, se = this.series;
    if (!ch || !se || !this.zones.length) return;
    const ts = ch.timeScale();
    const lastL = this.times.length - 1;
    target.useBitmapCoordinateSpace(({ context: g, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
      const placed = []; // étiquettes déjà dessinées : on n'en superpose pas une autre
      for (const z of this.zones) {
        const l0 = this.logical(z.t0);
        const l1 = z.open ? lastL + 6 : this.logical(z.t1);
        if (l0 == null || l1 == null) continue;
        // logicalToCoordinate n'accepte que des positions entières : interpolation entre deux bougies
        const xOf = (l) => { const i = Math.floor(l); const a = ts.logicalToCoordinate(i), b = ts.logicalToCoordinate(i + 1); return a == null || b == null ? null : a + (l - i) * (b - a); };
        let x0 = xOf(l0), x1 = xOf(Math.max(l1, l0 + 1));
        if (x0 == null || x1 == null) continue;
        x0 = Math.round(x0 * hr); x1 = Math.round(x1 * hr);
        if (x1 < 0 || x0 > bitmapSize.width) continue;
        const yE = se.priceToCoordinate(z.entry);
        if (yE == null) continue;
        const long = z.side === 'long';
        const gain = (v) => Number.isFinite(v) && (long ? v > z.entry : v < z.entry);
        const tp = gain(z.tp) ? z.tp : gain(z.exit) ? z.exit : null;
        const box = (price, fill, stroke) => {
          const y = se.priceToCoordinate(price);
          if (y == null) return null;
          const a = Math.round(Math.min(y, yE) * vr), b = Math.round(Math.max(y, yE) * vr);
          g.fillStyle = fill; g.fillRect(x0, a, x1 - x0, Math.max(1, b - a));
          g.fillStyle = stroke; g.fillRect(x0, Math.round(y * vr), x1 - x0, Math.max(1, Math.round(vr)));
          return { a, b, y: Math.round(y * vr) };
        };
        // Stop du côté de la perte seulement (anciens trades : le stop publié peut avoir suivi le cours au-delà de l'entrée)
        const slOk = Number.isFinite(z.sl) && (long ? z.sl < z.entry : z.sl > z.entry);
        const fa = z.alpha ?? 0.2, la = z.lineAlpha ?? 0.85;
        const red = slOk ? box(z.sl, `rgba(242, 54, 69, ${fa})`, `rgba(242, 54, 69, ${la})`) : null;
        const green = tp != null ? box(tp, `rgba(8, 153, 129, ${fa})`, `rgba(8, 153, 129, ${la})`) : null;
        // Ligne d'entrée
        g.fillStyle = 'rgba(178, 181, 190, 0.9)'; g.fillRect(x0, Math.round(yE * vr), x1 - x0, Math.max(1, Math.round(vr)));
        // Trajet entrée → sortie (pointillé)
        if (!z.open && Number.isFinite(z.exit)) {
          const yX = se.priceToCoordinate(z.exit);
          if (yX != null) {
            g.save(); g.strokeStyle = z.win ? 'rgba(8, 153, 129, 0.95)' : 'rgba(242, 54, 69, 0.95)'; g.lineWidth = Math.max(1, Math.round(hr));
            g.setLineDash([4 * hr, 3 * hr]); g.beginPath(); g.moveTo(x0, Math.round(yE * vr)); g.lineTo(x1, Math.round(yX * vr)); g.stroke(); g.restore();
          }
        }
        // Libellés (si la zone est assez grande) : objectif et stop, en R
        const w = x1 - x0;
        if (w > 70 * hr) {
          const R = slOk ? Math.abs(z.entry - z.sl) : 0;
          g.font = `${Math.round(10.5 * vr)}px ${TVC.font}`; g.textBaseline = 'middle';
          const tag = (zone, txt, color) => {
            if (!zone || zone.b - zone.a < 14 * vr) return;
            const yy = zone.y === zone.a ? zone.a + 8 * vr : zone.b - 8 * vr;
            const tw = g.measureText(txt).width + 8 * hr;
            if (tw > w - 6 * hr) return; // pas assez de place dans la zone
            const box = { x: x0 + 3 * hr, y: yy - 7 * vr, w: tw, h: 14 * vr };
            if (placed.some((q) => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h)) return;
            placed.push(box);
            g.fillStyle = color; g.fillRect(x0 + 3 * hr, yy - 7 * vr, tw, 14 * vr);
            g.fillStyle = '#ffffff'; g.fillText(txt, x0 + 7 * hr, yy + 0.5 * vr);
          };
          if (green && tp != null) tag(green, `${tp === z.tp ? 'TP' : 'Sortie'} ${this.fmt(tp)}${R ? ` · ${(Math.abs(tp - z.entry) / R).toLocaleString(this.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} R` : ''}`, 'rgba(8, 153, 129, 0.95)');
          if (red) tag(red, `SL ${this.fmt(z.sl)}`, 'rgba(242, 54, 69, 0.95)');
        }
      }
    });
  }
}


/**
 * Script Pine (v6) des trades du bot sur un marché, à coller dans l'éditeur Pine de TradingView : zones rouge (risque)
 * et verte (objectif) comme l'outil position, ligne d'entrée, trajet jusqu'à la sortie, étiquettes et résultat.
 * Photo des trades au moment de la copie (TradingView ne peut pas lire le bot en direct).
 */
function pineScript({ market, name, tvSymbol, trades, at }) {
  const fl = (v) => { if (!Number.isFinite(v)) return '0.0'; let x = String(Number(v.toPrecision(10))); if (!/[.e]/.test(x)) x += '.0'; return x; };
  const str = (v) => `"${String(v).replace(/["\\]/g, '').slice(0, 40)}"`;
  const list = trades.slice(-150);
  const arr = (f) => list.map(f).join(', ');
  const d = new Date(at);
  const stamp = `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const head = `//@version=6
// Trades du bot de paper trading (simulation, argent fictif) · ${name}
// Généré le ${stamp} : ${list.length} trade(s). Les trades suivants n'y sont pas : recopie le script depuis le site.
// À ouvrir sur ${tvSymbol} (mêmes cours que le bot).
indicator("Trades du bot · ${name.replace(/"/g, '')}", overlay = true, max_boxes_count = 500, max_lines_count = 500, max_labels_count = 500)

showZones = input.bool(true, "Zones rouge / verte")
showLabels = input.bool(true, "Étiquettes")
showPath = input.bool(true, "Trajet entrée → sortie")

UP = #089981
DN = #f23645
`;
  if (!list.length) return `${head}
if barstate.islastconfirmedhistory
    label.new(bar_index, high, "Aucun trade du bot sur ce marché pour l'instant", style = label.style_label_down, color = color.gray, textcolor = color.white)
`;
  return `${head}
// Un trade par colonne : entrée et sortie (ms, UTC ; 0 = position ouverte), sens (1 achat, -1 vente), prix, stop d'origine,
// objectif (0 = inconnu), sortie, résultat ($), étiquette
var T0 = array.from(${arr((x) => Math.round(x.entryT * 1000))})
var T1 = array.from(${arr((x) => (x.exitT ? Math.round(x.exitT * 1000) : 0))})
var S = array.from(${arr((x) => (x.side === 'long' ? 1 : -1))})
var E = array.from(${arr((x) => fl(x.entry))})
var SL = array.from(${arr((x) => fl(x.sl0 ?? x.sl))})
var TP = array.from(${arr((x) => fl(x.tp))})
var X = array.from(${arr((x) => fl(x.exit))})
var PNL = array.from(${arr((x) => fl(x.pnl ?? 0))})
var TXT = array.from(${arr((x) => str(`${x.acct} ${x.sid}`))})

barMs = time - nz(time[1], time - 60000)

if barstate.islastconfirmedhistory
    n = array.size(T0)
    for i = 0 to n - 1
        t0 = array.get(T0, i)
        t1 = array.get(T1, i)
        isOpen = t1 == 0
        tEnd = isOpen ? time + 10 * barMs : t1
        ext = isOpen ? extend.right : extend.none
        e = array.get(E, i)
        sl = array.get(SL, i)
        tp = array.get(TP, i)
        x = array.get(X, i)
        s = array.get(S, i)
        pnl = array.get(PNL, i)
        win = pnl >= 0
        if showZones
            if sl > 0 and (s == 1 ? sl < e : sl > e)
                box.new(left = t0, top = math.max(e, sl), right = tEnd, bottom = math.min(e, sl), xloc = xloc.bar_time, extend = ext, border_color = color.new(DN, 20), bgcolor = color.new(DN, 80), text = "SL " + str.tostring(sl, format.mintick), text_color = color.new(DN, 0), text_size = size.tiny, text_halign = text.align_left, text_valign = s == 1 ? text.align_bottom : text.align_top)
            tgt = tp > 0 and (s == 1 ? tp > e : tp < e) ? tp : not isOpen and (s == 1 ? x > e : x < e) ? x : 0.0
            if tgt > 0
                box.new(left = t0, top = math.max(e, tgt), right = tEnd, bottom = math.min(e, tgt), xloc = xloc.bar_time, extend = ext, border_color = color.new(UP, 20), bgcolor = color.new(UP, 80), text = (tgt == tp ? "TP " : "Sortie ") + str.tostring(tgt, format.mintick), text_color = color.new(UP, 0), text_size = size.tiny, text_halign = text.align_left, text_valign = s == 1 ? text.align_top : text.align_bottom)
            line.new(t0, e, tEnd, e, xloc = xloc.bar_time, extend = ext, color = color.new(#b2b5be, 0), width = 1)
        if showPath and not isOpen
            line.new(t0, e, t1, x, xloc = xloc.bar_time, color = win ? UP : DN, style = line.style_dashed, width = 2)
        if showLabels
            label.new(t0, e, (s == 1 ? "▲ " : "▼ ") + array.get(TXT, i), xloc = xloc.bar_time, style = s == 1 ? label.style_label_up : label.style_label_down, color = #2962ff, textcolor = color.white, size = size.small)
            if not isOpen
                label.new(t1, x, (win ? "+" : "") + str.tostring(pnl, "#,##0") + " $", xloc = xloc.bar_time, style = label.style_label_left, color = win ? UP : DN, textcolor = color.white, size = size.small)

// Rappel du symbole : les prix du bot sont ceux de ${tvSymbol}
var table info = table.new(position.top_right, 1, 2)
if barstate.islastconfirmedhistory
    table.cell(info, 0, 0, "Trades du bot · ${name.replace(/"/g, '')} · ${list.length} trade(s) au ${stamp}", text_color = color.white, bgcolor = color.new(#2a2e39, 0), text_size = size.small)
    if syminfo.prefix + ":" + syminfo.ticker != "${tvSymbol}"
        table.cell(info, 0, 1, "Ouvre ce script sur ${tvSymbol} : ce graphique a d'autres prix", text_color = color.white, bgcolor = color.new(DN, 10), text_size = size.small)
`;
}

let libPromise = null;
function loadLib() {
  if (window.LightweightCharts) return Promise.resolve(window.LightweightCharts);
  libPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = LIB;
    s.onload = () => resolve(window.LightweightCharts);
    s.onerror = () => { libPromise = null; reject(new Error('lightweight-charts')); };
    document.head.append(s);
  });
  return libPromise;
}
const cssVar = (el, n, d) => (el && getComputedStyle(el).getPropertyValue(n).trim()) || d;

export function createBot(ctx) {
  const { t, esc, isNum, ND } = ctx;
  /** Textes envoyés par le bot (anglais ou français) → langue du site. */
  const R_VOTE = { 'votes changed': 'bot.rVotes', 'no more votes': 'bot.rNoVote', 'end of day': 'bot.rEod', news: 'bot.rNews', 'day target': 'bot.rDayGain', 'daily loss limit': 'bot.rDayLoss', 'max loss': 'bot.rMaxLoss', 'day stop': 'bot.rDayLoss', target: 'bot.rGoal' };
  function trReason(r) {
    const s = String(r || '').toLowerCase();
    if (!s) return '';
    if (R_VOTE[s]) return t(R_VOTE[s]);
    if (s.startsWith('trailing stop') || s.startsWith('stop suiveur')) return t('bot.rTrail');
    if (s.startsWith('stop loss')) return t('bot.rSl');
    if (s.startsWith('take profit')) return t('bot.rTp');
    if (s.startsWith('exit signal') || s.startsWith('signal de sortie')) return t('bot.rExit');
    return r;
  }
  function trProgram(p, phase) {
    const s = String(p || '');
    if (s === '1-step challenge') return t('bot.p1step');
    if (s.startsWith('2-step challenge')) return t('bot.p2step', { n: phase === 2 ? 2 : 1 });
    const m = s.match(/^(.+) (evaluation|funded)$/);
    if (m) return t(m[2] === 'funded' ? 'bot.pFunded' : 'bot.pEval', { f: m[1] });
    return s;
  }
  function trAdapt(a) {
    const s = String(a || '').replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '');
    const m = s.match(/AI v(\d+).*last review on (.+)$/);
    return m ? t('bot.adapt', { v: m[1], d: m[2] }) : s;
  }
  const st = { d: null, at: 0, err: false, loading: false, market: null, tf: '1m', timer: null, chart: null, el: null, tab: 'pos', shown: PAGE, focus: null, curves: {}, src: readSrc() };
  const cls = (v) => (!isNum(v) || Math.abs(v) < 0.5 ? '' : v > 0 ? 'up' : 'dn');
  const money = (v) => (isNum(v) ? ctx.money(v) : ND);
  const signed = (v) => (isNum(v) ? ctx.signed(v) : ND);
  const px = (v) => (isNum(v) ? (Math.abs(v) < 10 ? v.toFixed(5) : v.toLocaleString(ctx.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : ND);
  const mkName = (id) => st.d?.markets?.find((m) => m.id === id)?.name || id;
  const code = (id) => CODE[id] || String(id).toUpperCase();
  const side = (s) => `<span class="tm-dir ${s === 'long' ? 'up' : 'dn'}">${esc(t(s === 'long' ? 'bot.buy' : 'bot.sell'))}</span>`;
  const firm = (a) => `<span class="tm-firm tm-firm-${esc(a.id)}">${esc(a.firm)}</span>`;
  const hhmm = (sec) => `${esc(ctx.day(sec * 1000))} ${esc(ctx.time(sec * 1000))}`;

  /**
   * Archive des challenges précédents : envoyée à part par le bot (emplacement « archive », mis à jour toutes les
   * 10 min) et chargée seulement quand l'historique, les stratégies, l'image ou le mode TV en ont besoin.
   */
  const archOf = (a) => (a.archive?.length ? a.archive : st.arch?.[a.id] || []);
  async function needArchive() {
    if (st.archLoading || (st.arch && Date.now() - st.archAt < 600_000)) return;
    st.archLoading = true;
    try { const r = await ctx.getJSON('/api/bot?slot=archive'); st.arch = r.body?.data?.accounts || {}; st.archAt = Date.now(); } catch { /* plus tard */ }
    st.archLoading = false;
    if (st.el?.isConnected && st.d) { const b = st.el.querySelector('#bot-blot'); if (b && (st.tab === 'hist' || st.tab === 'strat' || st.tab === 'cal')) b.innerHTML = blotterHTML(); const td = st.el.querySelector('#bot-today'); if (td) td.innerHTML = todayHTML(); }
  }
  /**
   * Historique complet d'un compte (table Supabase des trades, envoyée par le bot toutes les 5 min) : chargé quand
   * l'historique est filtré sur ce compte, 1 000 trades par page ; repli sur les derniers trades si indisponible.
   */
  st.full = {};
  const tkey = (x) => `${x.market}|${x.sid}|${x.entryT}|${x.exitT}`;
  async function needFull(id, more = false) {
    const f = st.full[id];
    if (f?.loading || (!more && f && Date.now() - f.at < 300_000)) return;
    st.full[id] = { ...(f || { list: [] }), loading: true };
    try {
      const before = more && f?.list.length ? Math.min(...f.list.map((x) => x.exitT)) : '';
      const r = await ctx.getJSON(`/api/bot?slot=trades&acct=${encodeURIComponent(id)}${before ? `&before=${before}` : ''}`);
      const b = r.body || {};
      if (!Array.isArray(b.trades)) throw new Error('vide');
      const list = more ? [...f.list, ...b.trades] : b.trades;
      st.full[id] = { list, total: b.total || list.length, more: !!b.more, at: Date.now(), err: false };
    } catch { st.full[id] = { ...(f || { list: [] }), at: Date.now(), err: true }; }
    st.full[id].loading = false;
    if (st.el?.isConnected && st.d && (st.hacct || 'all') === id) { const b = st.el.querySelector('#bot-blot'); if (b && (st.tab === 'hist' || st.tab === 'cal')) b.innerHTML = blotterHTML(); }
  }
  /** CSV des trades affichés (un compte) : ouvrable dans Excel / Numbers / Google Sheets. */
  function exportCsv(id, rows) {
    const q = (v) => { const s2 = v == null ? '' : String(v); return /[;"\n]/.test(s2) ? `"${s2.replace(/"/g, '""')}"` : s2; };
    const iso = (sec) => (sec ? new Date(sec * 1000).toISOString().replace('T', ' ').slice(0, 19) : '');
    const head = ['exit_utc', 'entry_utc', 'attempt', 'market', 'strategy', 'side', 'entry', 'exit', 'sl', 'tp', 'size', 'risk_usd', 'pnl_usd', 'r', 'reason'];
    const lines = rows.map((x) => [iso(x.exitT), iso(x.entryT), x.attempt ?? '', x.market, x.sid, x.side, x.entry, x.exit, x.sl0 ?? x.sl ?? '', x.tp ?? '', x.n ?? '', x.risk ?? '', x.pnl ?? '', isNum(x.risk) && x.risk > 0 ? (x.pnl / x.risk).toFixed(2) : '', x.reason || ''].map(q).join(';'));
    const blob = new Blob([`\ufeff${head.join(';')}\n${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
    const u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u; a.download = `trades-${id}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  }
  // Compte AXON (papier, serveur Supabase) : 5 stratégies crypto à 100 000 $ chacune ; état lu directement, toutes les 60 s
  const AXON_URL = 'https://glvxxxoxcxsxdnbofgqf.supabase.co/functions/v1/axon-agent';
  async function loadAxon() {
    if (st.axonAt && Date.now() - st.axonAt < 55e3) return;
    st.axonAt = Date.now();
    try {
      const r = await fetch(AXON_URL, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (d.error || !d.books) throw new Error(d.error || 'no books');
      const e0 = Number(d.equity0) || 100000, marks = d.marks || {};
      const strategies = Object.entries(d.books).filter(([id]) => d.names?.[id]).map(([id, b]) => {
        const unreal = (b.pos || []).reduce((s2, p) => { const m = marks[p.coin]; return m > 0 ? s2 + (p.side === 'long' ? 1 : -1) * (m - p.entry) * p.qty : s2; }, 0);
        const cl = b.closed || [];
        return { id, name: d.names[id], equity: e0 + (b.realized || 0) + unreal, unreal, n: cl.length, wins: cl.filter((c) => c.pnl > 0).length, pos: (b.pos || []).map((p) => ({ ...p, mark: marks[p.coin] })), halted: b.halted || null };
      });
      st.axon = strategies.length ? { start: e0, strategies, lastRun: d.lastRun || 0, enabled: d.enabled !== false } : null;
    } catch { /* AXON injoignable : la carte garde les dernières valeurs, ou n'apparaît pas */ }
  }
  async function load(after) {
    if (st.loading) return;
    st.loading = true;
    try {
      const r = await ctx.getJSON('/api/bot');
      if (r.body.error) throw new Error(r.body.error);
      st.d = r.body.data || null;
      st.err = false;
      notifyNew(st.d?.events, st.d);
    } catch { st.err = true; }
    st.at = Date.now();
    await loadAxon();
    st.loading = false;
    after?.();
  }

  // Libellé court d'un compte : « Lucid financé », « Lucid journalier », « Lucid intraday » (2 évaluations Lucid)
  // plans d'une même firme (v144) : MFFU Builder / Rapid EOD / Pro, LucidPro / LucidDaily
  const PLAN = { mffu: 'Builder', mffur: 'Rapid EOD', mffup: 'Pro', lucidpro: 'Pro', luciddaily: 'Daily', bulenoxu: 'Ultra Prime 💎', topstepu: 'Ultra Prime 💎', apexu: 'Ultra Prime 💎', tradeifyu: 'Ultra Prime 💎', mffuu: 'Builder Ultra Prime 💎', mffuru: 'Rapid EOD Ultra Prime 💎', mffupu: 'Pro Ultra Prime 💎', lucidprou: 'Pro Ultra Prime 💎', luciddailyu: 'Daily Ultra Prime 💎', lucidu: 'Flex Ultra Prime 💎', alphas: 'Standard', bulenox1: '1 trade/jour 1️⃣', topstep1: '1 trade/jour 1️⃣', apexu1: '1 trade/jour 1️⃣', mffuu1: 'Builder 1 trade/jour 1️⃣', lucidprou1: 'Pro 1 trade/jour 1️⃣', luciddailyu1: 'Daily 1 trade/jour 1️⃣', luciddaily1: 'Daily 50K 1 trade/jour 1️⃣', luciddaily150: 'Daily 150K 1 trade/jour 1️⃣', ftmo1: '100K 1 trade/jour 1️⃣', prime26: 'Prime 2026 🧪', prime27: 'Prime 2027 🛡️', blitz: 'Blitz 200K ⚡', lucidvote: 'Daily 50K vote 🗳️', ftmovote: 'Vote 200K 🗳️', the5ers1: '100K 1 trade/jour 1️⃣', topstepu1: '1 trade/jour 1️⃣', alphas1: 'Standard 1 trade/jour 1️⃣' };
  // comptes « sélectifs » (v153) : plan de la firme + « sélectif »
  const SEL_PLAN = { mffus: 'Builder', mffurs: 'Rapid EOD', mffups: 'Pro', lucidpros: 'Pro', luciddailys: 'Daily', luciddaily100s: 'Daily 100K' };
  const tagOf = (a) => { if (PLAN[a.id]) return PLAN[a.id]; if (a.tag === 'selective') return `${SEL_PLAN[a.id] ? `${SEL_PLAN[a.id]} ` : ''}${t('bot.tagSelective')} 🎯`; const g = a.tag || (a.id === 'lucidf' ? 'funded' : ''); return g === 'funded' ? t('bot.fundedShort') : g === 'daily' ? t('bot.tagDaily') : g === 'intraday' ? t('bot.tagIntraday') : g === 'combined' ? t('bot.tagCombined') : g === 'aggressive' ? t('bot.tagAggressive') : g === 'safe' ? t('bot.tagSafe') : g === 'top6' ? t('bot.tagTop6') : g === 'claude' ? t('bot.tagClaude') : g === 'top10' ? t('bot.tagTop10') : ''; };
  const acctName = (a) => (tagOf(a) ? `${a.firm} ${tagOf(a)}` : a.firm);
  const positionsOn = (market) => (st.d?.accounts || []).flatMap((a) => a.open.filter((p) => p.market === market).map((p) => ({ ...p, acct: acctName(a) })));
  const allOpen = () => (st.d?.accounts || []).flatMap((a) => a.open.map((p) => ({ a, p })));

  /* ---------- Bandeau d'état ---------- */
  function statusHTML() {
    const at = st.d?.at;
    const age = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
    const live = age !== null && age < 180;
    const pnl = (st.d?.accounts || []).reduce((s, a) => s + (a.unrealized || 0), 0);
    return `<div class="tm-stat">
      <span class="tm-dot ${live ? 'on' : 'off'}"></span><b>${live ? t('bot.tmLive') : t('bot.tmOff')}</b>
      <span class="tm-k">${t('bot.tmUpd')}</span><span class="tm-v">${at ? esc(ctx.time(at)) : ND}</span>
      <span class="tm-k">${t('bot.tmAge')}</span><span class="tm-v">${age === null ? ND : `${age} s`}</span>
      <span class="tm-k">${t('bot.tmOpen')}</span><span class="tm-v">${allOpen().length}</span>
      <span class="tm-k">${t('bot.tmUnreal')}</span><span class="tm-v ${cls(pnl)}">${signed(pnl)}</span>
      ${st.d?.version ? `<span class="tm-k">${t('bot.tmVer')}</span><span class="tm-v">${esc(String(st.d.version).slice(0, 7))}</span>` : ''}
      <span class="tm-sp"></span><button type="button" class="tm-tv tm-pdf" data-jumphist>🧾 ${esc(t('bot.tmTabHist'))}</button><a class="tm-tv tm-pdf" href="/docs/strategies-bot.pdf" target="_blank" rel="noopener" title="${esc(t('bot.pdf'))}">📄 PDF</a><a class="tm-tv tm-pdf" href="/docs/weekly-latest.pdf" target="_blank" rel="noopener" title="${esc(t('bot.weekly'))}">📊 ${esc(t('bot.weeklyShort'))}</a><a class="tm-tv tm-pdf" href="/memes.html" target="_blank" rel="noopener" title="${esc(t('bot.memesTitle'))}">🐸 ${esc(t('bot.memesShort'))}</a><span class="tm-sim">${t('bot.tmSim')}</span>
    </div>`;
  }

  /* ---------- Aujourd'hui : résultat du jour de chaque compte ---------- */
  const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };
  const dayKey = (sec) => { const d = new Date(sec * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  /** Trades fermés aujourd'hui (heure locale) d'un compte, du plus ancien au plus récent. */
  const todayOf = (a) => { const t0 = dayStart(); return [...a.closed, ...archOf(a)].filter((x) => x.exitT >= t0).sort((p, q) => p.exitT - q.exitT); };
  const bx = createBotX({ st, t, esc, cls, money, signed, firm, tagOf, acctName, code, ctx, archOf, dayKey, dayStart, lsGet: (k) => lsGet(k), lsSet: (k, v) => lsSet(k, v), notifOn: () => notifOn(), needBacktest: () => needBacktest() });
  const mcs = createMcSim({ t, esc }); // Monte Carlo animé (parcours enregistrés par la simulation du bot)
  /** Courbe du jour (gain cumulé des trades fermés, puis latent) en petit SVG. */
  function spark(vals) {
    if (vals.length < 2) return '<svg class="tm-spark" viewBox="0 0 60 18"><line x1="0" y1="9" x2="60" y2="9" class="z"/></svg>';
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), k = hi - lo || 1;
    const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * 60).toFixed(1)},${(17 - ((v - lo) / k) * 16).toFixed(1)}`).join(' ');
    const zero = (17 - ((0 - lo) / k) * 16).toFixed(1);
    return `<svg class="tm-spark ${vals[vals.length - 1] >= 0 ? 'up' : 'dn'}" viewBox="0 0 60 18"><line x1="0" y1="${zero}" x2="60" y2="${zero}" class="z"/><polyline points="${pts}"/></svg>`;
  }
  function todayHTML() {
    const accts = st.d?.accounts || [];
    if (!accts.length) return '';
    let tot = 0, tn = 0, tw = 0;
    const cards = accts.map((a) => {
      const tr = todayOf(a);
      const real = tr.reduce((s, x) => s + (x.pnl || 0), 0), unr = a.unrealized || 0;
      const w = tr.filter((x) => x.pnl > 0).length;
      tot += real + unr; tn += tr.length; tw += w;
      let c = 0; const curve = [0, ...tr.map((x) => (c += x.pnl || 0))]; if (unr) curve.push(c + unr);
      return `<button type="button" class="tm-day" data-acct="${esc(a.id)}" title="${esc(a.label)}">
        <span class="tm-day-h">${firm(a)}<span>${esc(tagOf(a) || a.label.replace(/^LucidFlex 50K |^.+ 50K$/, ''))}</span></span>
        <b class="${cls(real + unr)}">${signed(real + unr)}</b>${spark(curve)}
        <small>${tr.length ? t('bot.dayTrades', { n: tr.length, w }) : t('bot.dayNone')}${a.open.length ? ` · ${a.open.length} pos` : ''}</small></button>`;
    }).join('');
    return `<div class="tm-today"><div class="tm-today-h"><b>${esc(t('bot.today'))}</b><span class="${cls(tot)}">${signed(tot)}</span>
      <small>${t('bot.dayTrades', { n: tn, w: tw })}</small><span class="tm-sp"></span>
      <a class="tm-tv" href="/ia.html" style="text-decoration:none">🧠 IA neuronale</a><button type="button" class="tm-tv" data-bshare>📸 ${esc(t('bot.share'))}</button><button type="button" class="tm-tv tm-flex" data-bflex>💖 ${esc(t('bot.flex'))}</button><button type="button" class="tm-tv" data-btv aria-pressed="${!!st.tv}">📺 ${esc(t('bot.tvMode'))}</button><button type="button" class="tm-tv" data-bnotif aria-pressed="${notifOn()}" title="${esc(t('bot.notifTip'))}">🔔 ${esc(t('bot.notif'))}</button></div>
      ${bx.riskBanner()}<div class="tm-days">${cards}</div>${bx.dayAnalysis()}</div>`;
  }

  /* ---------- Image du jour à partager (canvas → PNG) ---------- */
  async function shareImage() {
    await needArchive();
    const accts = st.d?.accounts || [];
    if (!accts.length) return;
    const W = 1080, rowH = 74, H = 300 + accts.length * rowH + 120;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#0b0d14'); bg.addColorStop(1, '#15112a');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W * 0.2, 0, 10, W * 0.2, 0, 600); glow.addColorStop(0, 'rgba(177,151,252,.35)'); glow.addColorStop(1, 'transparent');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    const UPc = '#2ebd85', DNc = '#f6465d', MUT = '#8794a3', HI = '#eef2f6', ACC = '#b197fc';
    const plain = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v)).toLocaleString(ctx.locale())} $`;
    let tot = 0, tn = 0, tw = 0;
    const rows = accts.map((a) => { const tr = todayOf(a); const v = tr.reduce((s, x) => s + (x.pnl || 0), 0) + (a.unrealized || 0); tot += v; tn += tr.length; tw += tr.filter((x) => x.pnl > 0).length; let c = 0; return { a, v, tr, curve: [0, ...tr.map((x) => (c += x.pnl || 0))] }; });
    g.fillStyle = ACC; g.fillRect(60, 70, 14, 14);
    g.font = '700 30px Inter, system-ui, sans-serif'; g.fillStyle = HI; g.fillText(t('bot.shareTitle'), 90, 86);
    g.font = '500 24px Inter, system-ui, sans-serif'; g.fillStyle = MUT; g.fillText(ctx.day(Date.now()), 60, 130);
    g.font = '800 76px Inter, system-ui, sans-serif'; g.fillStyle = tot >= 0 ? UPc : DNc; g.fillText(plain(tot), 60, 220);
    g.font = '500 24px Inter, system-ui, sans-serif'; g.fillStyle = MUT; g.fillText(t('bot.dayTrades', { n: tn, w: tw }), 60, 262);
    rows.forEach(({ a, v, tr, curve }, i) => {
      const y = 300 + i * rowH;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.025)' : 'rgba(255,255,255,.05)'; g.fillRect(40, y, W - 80, rowH - 8);
      g.font = '700 22px Inter, system-ui, sans-serif'; g.fillStyle = HI; g.fillText(`${a.firm}${tagOf(a) ? ` · ${tagOf(a)}` : ''}`, 64, y + 32);
      g.font = '500 18px Inter, system-ui, sans-serif'; g.fillStyle = MUT; g.fillText(tr.length ? t('bot.dayTrades', { n: tr.length, w: tr.filter((x) => x.pnl > 0).length }) : t('bot.dayNone'), 64, y + 56);
      // mini courbe
      if (curve.length > 1) {
        const lo = Math.min(0, ...curve), hi = Math.max(0, ...curve), k = hi - lo || 1;
        g.beginPath(); curve.forEach((c, j) => { const x = 560 + (j / (curve.length - 1)) * 200, yy = y + 54 - ((c - lo) / k) * 40; if (j) g.lineTo(x, yy); else g.moveTo(x, yy); });
        g.strokeStyle = v >= 0 ? UPc : DNc; g.lineWidth = 3; g.stroke();
      }
      g.font = '800 30px Inter, system-ui, sans-serif'; g.textAlign = 'right'; g.fillStyle = v > 0 ? UPc : v < 0 ? DNc : MUT; g.fillText(plain(v), W - 64, y + 44); g.textAlign = 'left';
    });
    g.font = '500 20px Inter, system-ui, sans-serif'; g.fillStyle = MUT; g.fillText(t('bot.shareFoot'), 60, H - 50);
    cv.toBlob((blob) => showShot(blob, `bot-${dayKey(Date.now() / 1000)}.png`), 'image/png');
  }
  /** Aperçu d'une image du bot : fermer, partager (si l'appareil sait), télécharger. */
  function showShot(blob, name) {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const d = document.createElement('div'); d.className = 'tm-shot'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = `<div class="tm-shot-c"><img src="${url}" alt="${esc(t('bot.shareTitle'))}"><div class="tm-shot-a"><button type="button" class="tm-tv" data-x>${esc(t('bot.acctsClose'))}</button>${navigator.canShare?.({ files: [new File([blob], name, { type: 'image/png' })] }) ? `<button type="button" class="tm-tv" data-s>${esc(t('bot.shareBtn'))}</button>` : ''}<a class="tm-tv tm-tv-on" href="${url}" download="${name}">⬇ ${esc(t('bot.download'))}</a></div></div>`;
    const close = () => { d.remove(); URL.revokeObjectURL(url); };
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-x]')) close(); if (e.target.closest('[data-s]')) navigator.share({ files: [new File([blob], name, { type: 'image/png' })] }).catch(() => {}); });
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.body.appendChild(d); d.querySelector('[data-x]').focus();
  }

  /* ---------- « Flex card » : story verticale 1080×1920 aux couleurs du thème larp (comptes simulés, mention gardée) ---------- */
  async function flexCard() {
    await needArchive();
    const accts = st.d?.accounts || [];
    if (!accts.length) return;
    const css = getComputedStyle(document.documentElement);
    const v = (k, d) => (css.getPropertyValue(k).trim() || d);
    const MAIN = v('--l-main', '#ff4fa3'), LIGHT = v('--l-light', '#ffb3d9'), PALE = v('--l-pale', '#ffe3f1'), DARK = v('--l-dark', '#b8236e'), RGB = v('--l-main-rgb', '255, 79, 163');
    const UPc = '#2ee59d', DNc = '#ff4d6d', MUT = isNoir() ? '#a1a1a6' : '#b8a6b2', HI = isNoir() ? '#ffffff' : '#fff4fa';
    const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const SERIF = 'Didot, "Bodoni 72", "Playfair Display", Georgia, serif', SANS = 'Inter, system-ui, sans-serif';
    const plain = (x) => (Math.round(x) === 0 ? '$0' : `${x > 0 ? '+' : '−'}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`);
    let tot = 0, tn = 0, tw = 0, best = null;
    const rows = accts.map((a) => {
      const tr = todayOf(a); const x = tr.reduce((s, y) => s + (y.pnl || 0), 0) + (a.unrealized || 0);
      tot += x; tn += tr.length; tw += tr.filter((y) => y.pnl > 0).length;
      for (const y of tr) if (!best || (y.pnl || 0) > (best.x.pnl || 0)) best = { x: y, a };
      return { a, v: x };
    }).sort((p, q) => q.v - p.v);
    // fond : noir profond, halos de la couleur du thème, quadrillage léger, paillettes
    g.fillStyle = isNoir() ? '#070708' : '#07030a'; g.fillRect(0, 0, W, H);
    const halo = (x, y, r, a) => { const h = g.createRadialGradient(x, y, 0, x, y, r); h.addColorStop(0, `rgba(${RGB},${a})`); h.addColorStop(1, `rgba(${RGB},0)`); g.fillStyle = h; g.fillRect(0, 0, W, H); };
    halo(W * 0.85, 120, 900, 0.35); halo(W * 0.1, H * 0.95, 800, 0.22); halo(W / 2, 760, 520, 0.18);
    g.strokeStyle = `rgba(${RGB},.06)`; g.lineWidth = 1; for (let y = 0; y < H; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    for (let i = 0; i < 140; i++) { const x = Math.random() * W, y = Math.random() * H, r = Math.random() * 2.6 + 0.4; g.fillStyle = `rgba(${RGB},${(Math.random() * 0.6 + 0.15).toFixed(2)})`; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    const star = (x, y, s) => { g.save(); g.translate(x, y); g.fillStyle = PALE; g.shadowColor = MAIN; g.shadowBlur = 24; g.beginPath(); for (let k = 0; k < 8; k++) { const r = k % 2 ? s * 0.18 : s; const an = (k * Math.PI) / 4; g.lineTo(Math.cos(an) * r, Math.sin(an) * r); } g.closePath(); g.fill(); g.restore(); };
    star(160, 300, 26); star(930, 520, 18); star(880, 1260, 22); star(140, 1500, 16);
    // cadre fin à la couleur du thème
    const fr = g.createLinearGradient(0, 0, W, H); fr.addColorStop(0, LIGHT); fr.addColorStop(0.5, DARK); fr.addColorStop(1, LIGHT);
    g.strokeStyle = fr; g.lineWidth = 4; g.strokeRect(40, 40, W - 80, H - 80);
    g.textAlign = 'center';
    const goldText = (txt, y, font, glow = 30) => { g.font = font; const m = g.measureText(txt).width; const lg = g.createLinearGradient(W / 2 - m / 2, 0, W / 2 + m / 2, 0); lg.addColorStop(0, DARK); lg.addColorStop(0.35, LIGHT); lg.addColorStop(0.55, MAIN); lg.addColorStop(0.75, PALE); lg.addColorStop(1, DARK); g.fillStyle = lg; g.shadowColor = `rgba(${RGB},.7)`; g.shadowBlur = glow; g.fillText(txt, W / 2, y); g.shadowBlur = 0; };
    goldText('MARKETS', 210, `700 92px ${SERIF}`);
    g.font = `800 26px ${SANS}`; g.fillStyle = PALE; g.fillText('P R I V A T E   D E S K', W / 2, 262);
    g.font = `500 32px ${SANS}`; g.fillStyle = MUT; g.fillText(ctx.day(Date.now()), W / 2, 360);
    g.font = `700 34px ${SANS}`; g.fillStyle = LIGHT; g.fillText(t('bot.today').toUpperCase(), W / 2, 560);
    g.font = `800 190px ${SERIF}`; g.fillStyle = tot >= 0 ? UPc : DNc; g.shadowColor = tot >= 0 ? 'rgba(46,229,157,.7)' : 'rgba(255,77,109,.6)'; g.shadowBlur = 60; g.fillText(plain(tot), W / 2, 760); g.shadowBlur = 0;
    g.font = `600 36px ${SANS}`; g.fillStyle = HI; g.fillText(t('bot.dayTrades', { n: tn, w: tw }), W / 2, 840);
    // meilleur trade
    if (best && (best.x.pnl || 0) > 0) {
      g.fillStyle = `rgba(${RGB},.12)`; g.strokeStyle = `rgba(${RGB},.55)`; g.lineWidth = 2;
      g.beginPath(); g.roundRect(120, 920, W - 240, 190, 28); g.fill(); g.stroke();
      g.font = `700 28px ${SANS}`; g.fillStyle = LIGHT; g.fillText(`👑  ${t('bot.flexBest').toUpperCase()}`, W / 2, 980);
      g.font = `700 44px ${SERIF}`; g.fillStyle = HI; g.fillText(`${code(best.x.market)} · ${best.x.side === 'short' ? 'SHORT' : 'LONG'}`, W / 2, 1040);
      g.font = `800 48px ${SERIF}`; g.fillStyle = UPc; g.fillText(plain(best.x.pnl), W / 2, 1094);
    }
    // meilleurs comptes
    g.font = `700 28px ${SANS}`; g.fillStyle = LIGHT; g.fillText(`✦  ${t('bot.flexTop').toUpperCase()}  ✦`, W / 2, 1220);
    const moved = rows.filter((r) => Math.round(r.v) !== 0);
    (moved.length ? moved : rows).slice(0, 4).forEach((r, i) => {
      const y = 1270 + i * 100;
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.03)' : 'rgba(255,255,255,.06)'; g.beginPath(); g.roundRect(120, y, W - 240, 84, 18); g.fill();
      g.textAlign = 'left'; g.font = `700 32px ${SANS}`; g.fillStyle = HI; g.fillText(`${r.a.firm}${tagOf(r.a) ? ` · ${tagOf(r.a)}` : ''}`.slice(0, 30), 150, y + 54);
      g.textAlign = 'right'; g.font = `800 38px ${SERIF}`; g.fillStyle = r.v > 0 ? UPc : r.v < 0 ? DNc : MUT; g.fillText(plain(r.v), W - 150, y + 56);
    });
    g.textAlign = 'center';
    g.font = `600 28px ${SANS}`; g.fillStyle = MUT; g.fillText(t('bot.flexFoot'), W / 2, H - 110);
    cv.toBlob((blob) => showShot(blob, `flex-${dayKey(Date.now() / 1000)}.png`), 'image/png');
  }

  /* ---------- Mode TV : plein écran, défile tout seul entre les marchés où le bot travaille ---------- */
  function tvMarkets() {
    const t0 = dayStart();
    const busy = new Set([...allOpen().map(({ p }) => p.market), ...(st.d?.accounts || []).flatMap((a) => a.closed.filter((x) => x.exitT >= t0).map((x) => x.market))]);
    const list = (st.d?.markets || []).map((m) => m.id).filter((id) => busy.has(id));
    return list.length ? list : ['nas100', 'gold', 'spx'].filter((id) => st.d?.markets?.some((m) => m.id === id));
  }
  function toggleTV(force) {
    st.tv = force ?? !st.tv;
    clearInterval(st.tvTimer); st.tvTimer = null;
    const box = st.el;
    if (st.tv) {
      if (box.requestFullscreen && !document.fullscreenElement) box.requestFullscreen().catch(() => box.classList.add('tm-tvmode'));
      else box.classList.add('tm-tvmode');
      st.tvTimer = setInterval(() => {
        if (!st.el?.isConnected) { toggleTV(false); return; }
        const list = tvMarkets(); const i = list.indexOf(st.market);
        st.market = list[(i + 1) % list.length]; st.src = 'bot';
        st.chart?.chart?.remove(); st.chart = null; fill();
      }, 12_000);
    } else {
      box.classList.remove('tm-tvmode');
      if (document.fullscreenElement === box) document.exitFullscreen?.();
    }
    box.querySelector('[data-btv]')?.setAttribute('aria-pressed', String(!!st.tv));
  }
  document.addEventListener('fullscreenchange', () => { if (st.tv && document.fullscreenElement !== st.el) toggleTV(false); });
  // Thème changé : graphique redessiné avec les bonnes couleurs
  new MutationObserver(() => { if (st.chart && st.el?.isConnected) { st.chart.chart.remove(); st.chart = null; fill(); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------- Notifications des événements du bot (évaluation réussie, compte perdu, financé, retrait) ----------
     Affichées par le site lui-même, tant qu'il est ouvert (même en arrière-plan ou application installée) :
     relevé de l'état du bot toutes les minutes. */
  const NOTIF_KEY = 'marches:botNotif', SEEN_KEY = 'marches:botEvSeen';
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };
  function notifOn() { return lsGet(NOTIF_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted'; }
  function evText(e) {
    const a = `${e.firm || ''} ${String(e.label || '').replace(/^LucidFlex 50K /, '')}`.trim();
    return t(`bot.ev.${e.kind}`, { a, n: e.attempt ?? '', v: isNum(e.amount) ? `${Math.round(e.amount).toLocaleString(ctx.locale())} $` : '' });
  }
  async function notifyNew(events, d) {
    // alertes de trades (stop touché, objectif pris) : choisies dans l'onglet Alertes, comptes et mode nuit compris
    try {
      const nt = bx.newTrades(d);
      if (nt.some((n) => n.kind === 'tp' && n.x.pnl > 0)) window.marchesLarp?.celebrate('tp');
      for (const n of nt) {
        if (!notifOn() || !bx.allow(n.kind, n.a.id)) continue;
        const reg0 = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
        const title = t(n.kind === 'stop' ? 'bx.ntStop' : 'bx.ntTp', { a: acctName(n.a), s: n.x.sid, m: code(n.x.market), v: signed(n.x.pnl) });
        const o = { body: t('bot.evBody'), tag: `bot-t-${n.a.id}-${n.x.sid}-${n.x.entryT}`, data: { url: '/#bot' }, icon: '/icons/apple-touch-icon.png' };
        try { if (reg0?.showNotification) await reg0.showNotification(title, o); else new Notification(title, o); } catch { /* refusé */ }
      }
    } catch { /* alertes de trades facultatives */ }
    if (!Array.isArray(events) || !events.length) return;
    const seen = Number(lsGet(SEEN_KEY) || 0);
    const fresh = events.filter((e) => e.t > seen && Date.now() / 1000 - e.t < 6 * 3600 && bx.allow(e.kind, e.acct)).slice(-3);
    lsSet(SEEN_KEY, String(Math.max(seen, ...events.map((e) => e.t))));
    const big = events.filter((e) => e.t > seen && seen && Date.now() / 1000 - e.t < 6 * 3600 && ['passed', 'funded', 'payout'].includes(e.kind));
    if (big.length) window.marchesLarp?.celebrate(big.some((e) => e.kind === 'payout') ? 'payout' : 'pass');
    if (!notifOn() || !fresh.length) return;
    const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
    for (const e of fresh) {
      const opts = { body: t('bot.evBody'), tag: `bot-${e.id || e.t}`, data: { url: '/#bot' }, icon: '/icons/apple-touch-icon.png' };
      try { if (reg?.showNotification) await reg.showNotification(evText(e), opts); else new Notification(evText(e), opts); } catch { /* refusé */ }
    }
  }
  async function toggleNotif() {
    if (notifOn()) lsSet(NOTIF_KEY, null);
    else {
      if (!('Notification' in window)) { alert(t('bot.notifNa')); return; }
      const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (perm !== 'granted') { alert(t('bot.notifDenied')); return; }
      lsSet(NOTIF_KEY, '1');
      lsSet(SEEN_KEY, String(Math.max(0, ...(st.d?.events || []).map((e) => e.t)))); // pas d'annonce des anciens événements
    }
    st.el?.querySelector('[data-bnotif]')?.setAttribute('aria-pressed', String(notifOn()));
    startNotifPoll();
  }
  function startNotifPoll() {
    clearInterval(st.notifTimer); st.notifTimer = null;
    if (!notifOn()) return;
    st.notifTimer = setInterval(async () => {
      if (st.el?.isConnected) return; // onglet Bot ouvert : déjà relevé par son propre rafraîchissement
      try { const r = await ctx.getJSON('/api/bot'); notifyNew(r.body?.data?.events, r.body?.data); } catch { /* plus tard */ }
    }, 60_000);
  }
  startNotifPoll();

  /* ---------- Calendrier du mois : gain ou perte de chaque jour (compte choisi par les puces, ou tous) ---------- */
  function monthCalHTML() {
    const now = new Date();
    st.calM ??= { y: now.getFullYear(), m: now.getMonth() };
    const { y, m } = st.calM;
    // trades du compte choisi (ou de tous), fermés dans le mois, regroupés par jour (heure locale)
    const hid = st.hacct || 'all';
    const accs = (st.d?.accounts || []).filter((a) => hid === 'all' || a.id === hid);
    const by = new Map();
    for (const a of accs) for (const x of [...a.closed, ...archOf(a)]) {
      const d = new Date(x.exitT * 1000);
      if (d.getFullYear() !== y || d.getMonth() !== m) continue;
      const k = dayKey(x.exitT); const v = by.get(k) || { p: 0, n: 0, w: 0 };
      v.p += x.pnl || 0; v.n++; if (x.pnl > 0) v.w++; by.set(k, v);
    }
    // aujourd'hui : gain latent des positions ouvertes ajouté (comme le bandeau du jour)
    const todayK = dayKey(Date.now() / 1000);
    const unr = accs.reduce((s2, a) => s2 + (a.unrealized || 0), 0);
    if (y === now.getFullYear() && m === now.getMonth() && Math.abs(unr) > 0.5) { const v = by.get(todayK) || { p: 0, n: 0, w: 0 }; v.u = unr; by.set(todayK, v); }
    const vals = [...by.values()].map((v) => Math.abs(v.p + (v.u || 0)));
    const max = Math.max(1, ...vals);
    const short = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v)).toLocaleString(ctx.locale())} $`;
    const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
    const cells = []; let week = { p: 0, n: 0 }; const weeks = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="mc-c mc-x"></div>');
    for (let d = 1; d <= days; d++) {
      const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const v = by.get(k), tot = v ? v.p + (v.u || 0) : 0;
      const a = v ? 0.12 + 0.6 * Math.min(1, Math.abs(tot) / max) : 0;
      const bg = !v ? '' : `background:color-mix(in srgb, var(${tot >= 0 ? '--tm-up' : '--tm-dn'}) ${Math.round(a * 100)}%, var(--tm-bg1))`;
      if (v) { week.p += tot; week.n += v.n; }
      cells.push(`<button type="button" class="mc-c${k === todayK ? ' mc-today' : ''}${v ? ' mc-on' : ''}" ${v?.n ? `data-cday="${k}"` : 'disabled'} style="${bg}" title="${esc(ctx.day(new Date(y, m, d).getTime()))}">
        <span class="mc-d">${d}</span>${v ? `<b class="${cls(tot)}">${short(tot)}</b><small>${v.n ? t('bot.calTr', { n: v.n, w: v.w }) : ''}${v.u ? ` ${t('bot.calLive')}` : ''}</small>` : ''}</button>`);
      if ((lead + d) % 7 === 0 || d === days) {
        weeks.push(week); cells.push(`<div class="mc-w"><small>${esc(t('bot.calWeek'))}</small>${week.n || week.p ? `<b class="${cls(week.p)}">${short(week.p)}</b>` : '—'}</div>`);
        if (d === days) { const rest = (7 - ((lead + d) % 7)) % 7; if (rest) cells.splice(cells.length - 1, 0, ...Array(rest).fill('<div class="mc-c mc-x"></div>')); }
        week = { p: 0, n: 0 };
      }
    }
    const all = [...by.entries()]; const tot = all.reduce((s2, [, v]) => s2 + v.p + (v.u || 0), 0);
    const green = all.filter(([, v]) => v.p + (v.u || 0) > 0.5).length, red = all.filter(([, v]) => v.p + (v.u || 0) < -0.5).length;
    const best = all.reduce((b, e) => (!b || e[1].p > b[1].p ? e : b), null), worst = all.reduce((b, e) => (!b || e[1].p < b[1].p ? e : b), null);
    const title = new Date(y, m, 1).toLocaleDateString(ctx.locale(), { month: 'long', year: 'numeric' });
    const wd = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(ctx.locale(), { weekday: 'short' }));
    return `<div class="mc">
      <div class="mc-h"><button type="button" class="tm-tv" data-calm="-1" aria-label="${esc(t('bot.calPrev'))}">◀</button><b>${esc(title)}</b><button type="button" class="tm-tv" data-calm="1" aria-label="${esc(t('bot.calNext'))}">▶</button>
        <span class="mc-tot ${cls(tot)}">${short(tot)}</span><small>${t('bot.calStats', { g: green, r: red })}${best && best[1].p > 0 ? ` · ${t('bot.calBest', { v: short(best[1].p) })}` : ''}${worst && worst[1].p < 0 ? ` · ${t('bot.calWorst', { v: short(worst[1].p) })}` : ''}</small></div>
      <div class="mc-g">${wd.map((x) => `<div class="mc-wd">${esc(x)}</div>`).join('')}<div class="mc-wd mc-wk">${esc(t('bot.calWeek'))}</div>${cells.join('')}</div>
      <p class="tm-sum">${t('bot.calNote')}</p></div>`;
  }

  /* ---------- Calendrier des résultats (12 semaines, un carré par jour) ---------- */
  function calendarHTML(rows) {
    const by = new Map();
    for (const x of rows) { const k = dayKey(x.exitT); const v = by.get(k) || { p: 0, n: 0 }; v.p += x.pnl || 0; v.n++; by.set(k, v); }
    const end = new Date(); end.setHours(0, 0, 0, 0);
    const start = new Date(end); start.setDate(start.getDate() - 7 * 12 + 1 - ((end.getDay() + 6) % 7) + 6);
    while ((start.getDay() + 6) % 7 !== 0) start.setDate(start.getDate() - 1); // lundi
    const vals = [...by.values()].map((v) => Math.abs(v.p)); const max = Math.max(1, ...vals);
    const cells = [];
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const k = dayKey(d.getTime() / 1000), v = by.get(k);
      const a = v ? 0.25 + 0.75 * Math.min(1, Math.abs(v.p) / max) : 0;
      const col = !v ? '' : v.p >= 0 ? `background:color-mix(in srgb, var(--tm-up) ${Math.round(a * 100)}%, transparent)` : `background:color-mix(in srgb, var(--tm-dn) ${Math.round(a * 100)}%, transparent)`;
      cells.push(`<i style="${col}" title="${esc(ctx.day(d.getTime()))}${v ? ` : ${signed(v.p).replace(/<[^>]+>/g, '')} (${v.n})` : ''}"></i>`);
    }
    const days = [...by.entries()].filter(([k]) => k >= dayKey(start.getTime() / 1000));
    const green = days.filter(([, v]) => v.p > 0).length;
    return `<div class="tm-cal"><div class="tm-cal-g">${cells.join('')}</div><small>${t('bot.calSum', { g: green, n: days.length })}</small></div>`;
  }

  /* ---------- Statistiques par stratégie (trades des comptes, sans doublon entre comptes) ---------- */
  // Les stratégies « top 6 » ont été choisies sur leurs résultats du 19/11 au 30/11 : seuls les trades à partir du 1er/12 sont hors échantillon
  const SELECT_CUT = Date.UTC(2026, 11, 1) / 1000, MIN_N = 30;
  function stratRows() {
    const seen = new Set(), by = new Map();
    const now = Date.now() / 1000;
    for (const a of st.d?.accounts || []) for (const x of [...a.closed, ...archOf(a)]) {
      const k = `${x.sid}|${x.market}|${Math.round(x.entryT / 60)}`;
      if (seen.has(k) || !(x.risk > 0)) continue;
      seen.add(k);
      const r = x.pnl / x.risk;
      const s = by.get(x.sid) || { sid: x.sid, name: x.name, markets: new Set(), n: 0, w: 0, r: 0, r7: 0, n7: 0, r30: 0, n30: 0, last: 0, rs: [], rPost: 0, nPost: 0 };
      s.markets.add(x.market); s.n++; if (r > 0) s.w++; s.r += r; s.last = Math.max(s.last, x.exitT); s.rs.push(r); if (x.exitT >= SELECT_CUT) { s.rPost += r; s.nPost++; }
      if (now - x.exitT < 7 * 86400) { s.r7 += r; s.n7++; }
      if (now - x.exitT < 30 * 86400) { s.r30 += r; s.n30++; }
      by.set(x.sid, s);
    }
    return [...by.values()].sort((p, q) => q.r - p.r);
  }
  // Résultats attendus (backtest) par stratégie, pour comparer avec le live ; chargés une fois
  function needBacktest() {
    if (st.bt !== undefined) return;
    st.bt = null;
    fetch('/data/backtest-r.json').then((r) => (r.ok ? r.json() : null)).then((j) => { st.bt = j?.s || {}; const b = st.el?.querySelector('#bot-blot'); if (b && (st.tab === 'strat' || st.tab === 'cmp')) b.innerHTML = blotterHTML(); }).catch(() => { st.bt = {}; });
  }
  function stratTable() {
    needBacktest();
    const rows = stratRows();
    if (!rows.length) return `<p class="tm-empty">${t('bot.noTrades')}</p>`;
    const R = (v) => `<span class="${cls(v * 10)}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} R</span>`;
    // Backtest : gain moyen attendu ; ⚠ quand le live (assez de trades) reste nettement en dessous
    const btCell = (s) => { const b = st.bt?.[s.sid]; if (!b) return '—'; const live = s.r / s.n; const off = s.n >= 20 && live < b.r - 0.1; const mx = Math.max(0.1, Math.abs(b.r), Math.abs(live)); const w = (v) => Math.max(2, Math.round((Math.abs(v) / mx) * 40));
      return `<span title="${esc(t('bot.btRow', { n: b.n, src: b.src }))}">${off ? '⚠ ' : ''}${R(b.r)}<span class="bx-evr" aria-hidden="true"><i class="e" style="width:${w(b.r)}px"></i><i class="${live >= 0 ? 'u' : 'd'}" style="width:${s.n >= 5 ? w(live) : 0}px"></i></span></span>`; };
    // R moyen sans le meilleur trade : un gain isolé ne doit pas faire passer une stratégie pour rentable
    const exBest = (s) => { if (s.n < 2) return '—'; const m = (s.r - Math.max(...s.rs)) / (s.n - 1); return R(m); };
    return `<div class="tm-sum">${t('bot.stratNote')}</div><table class="tm-t"><thead><tr><th>${t('bot.strat')}</th><th>${t('bot.market')}</th><th class="r">Trades</th><th class="r">${t('bot.winRate')}</th><th class="r">${t('bot.avgR')}</th><th class="r" title="${esc(t('bot.btTip'))}">${t('bot.btCol')}</th><th class="r" title="${esc(t('bot.exBestTip'))}">${t('bot.exBest')}</th><th class="r" title="${esc(t('bot.postTip'))}">${t('bot.post')}</th><th class="r">7 j</th><th class="r">30 j</th><th class="r">Total</th><th class="r">${t('bot.lastTrade')}</th></tr></thead><tbody>
      ${rows.map((s) => { const bad = s.n30 >= 5 && s.r30 < 0; return `<tr${bad ? ' class="tm-warn"' : ''}><td title="${esc(s.name || '')}">${bad ? '<i class="tm-flag" title="' + esc(t('bot.stratBad')) + '"></i>' : ''}${esc(s.sid)}</td><td>${[...s.markets].map((m) => esc(code(m))).join(' ')}</td>
        <td class="r">${s.n}${s.n < MIN_N ? ` <i class="tm-few" title="${esc(t('bot.fewTip', { n: MIN_N }))}">${esc(t('bot.few'))}</i>` : ''}</td><td class="r">${Math.round((s.w / s.n) * 100)} %</td><td class="r">${R(s.r / s.n)}</td><td class="r">${btCell(s)}</td><td class="r">${exBest(s)}</td><td class="r">${s.nPost ? `${R(s.rPost / s.nPost)} <small>(${s.nPost})</small>` : '—'}</td><td class="r">${s.n7 ? R(s.r7) : '—'}</td><td class="r">${s.n30 ? R(s.r30) : '—'}</td><td class="r"><b>${R(s.r)}</b></td><td class="r">${esc(ctx.day(s.last * 1000))}</td></tr>`; }).join('')}</tbody></table>`;
  }

  /* ---------- Liste des marchés ---------- */
  function watchHTML() {
    const ms = st.d?.markets || [];
    const rows = ms.map((m) => {
      const pos = positionsOn(m.id);
      const pnl = pos.reduce((s, p) => s + (p.pnl || 0), 0);
      const dir = pos.length ? (pos.every((p) => p.side === 'long') ? 'up' : pos.every((p) => p.side === 'short') ? 'dn' : '') : '';
      return `<button type="button" class="tm-w${m.id === st.market ? ' on' : ''}" data-bmk="${esc(m.id)}" aria-pressed="${m.id === st.market}">
        <span class="tm-w-c">${esc(code(m.id))}</span><span class="tm-w-p">${px(m.price)}</span>
        <span class="tm-w-n">${esc(m.name)}</span><span class="tm-w-x ${dir}">${pos.length ? `${pos.length} POS <i class="${cls(pnl)}">${signed(pnl)}</i>` : '—'}</span>
      </button>`;
    }).join('');
    return `<div class="tm-ph"><span>${t('bot.tmWatch')}</span><span>${ms.length}</span></div><div class="tm-wl" role="group" aria-label="${t('bot.market')}">${rows}</div>`;
  }

  /* ---------- Comptes ---------- */
  function bar(frac, tone) {
    const w = Math.max(0, Math.min(1, isNum(frac) ? frac : 0)) * 100;
    return `<span class="tm-bar"><i class="${tone}" style="width:${w.toFixed(1)}%"></i></span>`;
  }
  // Journal commenté du trader LLM : ses derniers trades avec la raison donnée à l'ouverture, la confiance et le 2e avis
  function llmJournal(cl) {
    const last = [...cl].filter((x) => x.thesis || x.idea).sort((p, q) => q.exitT - p.exitT).slice(0, 12);
    if (!last.length) return '';
    const conf = (x) => (typeof x.conf === 'number' ? `${Math.round(x.conf * 100)} %` : '');
    const sec = (x) => (x.second === 'agree' ? `<span class="up">${esc(t('bx.jAgree'))}</span>` : x.second === 'disagree' ? `<span class="dn">${esc(t('bx.jDisagree'))}</span>` : '');
    return `<details class="bx-journal"><summary>${esc(t('bx.journalH'))} (${last.length})</summary>${last.map((x) => `<div class="bx-jrow"><div><b>${esc(x.market.toUpperCase())}</b> ${esc(x.side)} · ${esc(x.name || '')} · <span class="${cls(x.pnl)}">${signed(x.pnl)}</span>${conf(x) ? ` · ${conf(x)}` : ''} ${sec(x)}</div>${x.idea ? `<div class="bx-jidea">${esc(x.idea)}</div>` : ''}${x.thesis ? `<div class="bx-jwhy">${esc(x.thesis)}</div>` : ''}</div>`).join('')}</details>`;
  }
  /** Trades d'un compte, directement dans sa carte : positions ouvertes, résultat du jour, 5 derniers trades fermés,
   *  lien vers tout son historique (onglet Historique filtré sur ce compte). Ouvert d'office quand un seul compte est affiché. */
  function acctTradesHTML(a) {
    const t0 = new Date(); t0.setHours(0, 0, 0, 0); const d0 = t0.getTime() / 1000;
    const today = a.closed.filter((x) => x.exitT >= d0).reduce((s2, x) => s2 + (x.pnl || 0), 0) + (a.unrealized || 0);
    const last = [...a.closed].sort((p, q) => q.exitT - p.exitT).slice(0, 5);
    const open = a.open.map((p) => `<button type="button" class="tm-atr-r" data-mk="${esc(p.market)}" data-pe="${p.entryT || ''}"><b>${esc(code(p.market))}</b>${side(p.side)}<span>${esc(p.sid)}</span><span>${px(p.entry)}</span><span class="${cls(p.pnl)}">${signed(p.pnl)}</span></button>`).join('');
    const closed = last.map((x) => `<button type="button" class="tm-atr-r" data-mk="${esc(x.market)}" data-te="${x.entryT}" data-tx="${x.exitT}"><b>${esc(code(x.market))}</b>${side(x.side)}<span>${esc(x.exitT >= d0 ? ctx.time(x.exitT * 1000) : ctx.day(x.exitT * 1000))}</span><span>${esc(x.sid)}</span><span class="${cls(x.pnl)}">${signed(x.pnl)}</span></button>`).join('');
    const sum = `${t('bot.atOpen', { n: a.open.length })} · ${t('bot.atToday', { v: `<span class="${cls(today)}">${signed(today)}</span>` })}`;
    return `<details class="tm-atr" data-atr="${esc(a.id)}"${(st.atr?.has(a.id) ?? st.acct === a.id) ? ' open' : ''}><summary><b>${esc(t('bot.atTrades'))}</b><span>${sum}</span></summary>
      ${open ? `<div class="tm-atr-h">${esc(t('bot.tmTabPos'))}</div>${open}` : ''}
      ${closed ? `<div class="tm-atr-h">${esc(t('bot.atLast'))}</div>${closed}` : ''}
      ${!open && !closed ? `<p class="tm-atr-n">${esc(t('bot.atNone'))}</p>` : ''}
      <button type="button" class="tm-atr-all" data-accthist="${esc(a.id)}">${esc(t('bot.atAll'))}</button>
    </details>`;
  }
  // Firme qui interdit les bots (Apex, data.accounts[].bots = 'banned', bot v6.96) : en vrai, ce compte se trade à la main
  const botsBan = (a) => (a.id === 'prime26' ? `<span class="tm-ban" title="${esc(t('bot.primeNote'))}">🧪 ${esc(t('bot.primeTag'))}</span>` : a.id === 'prime27' ? `<span class="tm-ph-t" title="${esc(t('bot.prime27Note'))}">🛡️ ${esc(t('bot.prime27Tag'))}</span>` : a.id === 'blitz' ? `<span class="tm-ph-t" title="${esc(t('bot.blitzNote'))}">⚡ ${esc(t('bot.blitzTag'))}</span>` : a.bots === 'banned' ? `<span class="tm-ban" title="${esc(t('mc.apexBots', { f: a.firm }))}">🚫 ${esc(t('mc.botsBan'))}</span>` : '');
  /** Compte « vote » (a.plan, bot v6.110 : LucidDaily 50K ; v6.111 : FTMO 200K, sans nombre d'évaluations maximum) : voix du moment, évaluations achetées et argent du plan (lignes de la carte). */
  function planRows(a, row) {
    const p = a.plan;
    if (!p) return '';
    const usd = (x) => `${Math.round(x).toLocaleString(ctx.locale())} $`, max = isNum(p.maxEvals);
    const v = p.votes, next = p.next ? esc(ctx.day(new Date(`${p.next}T12:00:00`).getTime())) : esc(t('bot.vNextDay'));
    const dir = v ? `<span class="${v.up ? 'up' : ''}">▲ ${v.up}</span> <span class="${v.down ? 'dn' : ''}">▼ ${v.down}</span>` : esc(t('bot.vNoVote'));
    return `${p.state === 'off' ? row(esc(t('bot.vNext')), next) : p.state === 'wait' ? row(esc(t(max ? 'bot.vWait' : 'bot.vPause')), esc(t(max ? 'bot.vWaitV' : 'bot.vPauseV'))) : row(esc(t('bot.vVotes', { n: p.names?.length || 12 })), dir, v?.t ? `<em>${esc(ctx.time(v.t * 1000))}</em>` : '')}
        ${v?.news ? row(esc(t('bot.vNews')), esc(v.news)) : ''}${p.stop ? row(esc(t('bot.vToday')), esc(t(`bot.vStop_${p.stop}`))) : ''}
        ${row(esc(t(max ? 'bot.vEvals' : 'bot.vEvalsAll')), max ? `${p.evals} / ${p.maxEvals}` : p.evals, `<em>${usd(p.price)}</em>`)}
        ${row(esc(t('bot.vMoney')), `<span class="${cls(p.net)}">${signed(p.net)}</span>`, `<em>${usd(p.paid)} − ${usd(p.fees)}</em>`)}`;
  }
  /** Compte « vote » : le vote de chaque stratégie, puis ses chances simulées et ses limites. */
  function planMore(a) {
    const p = a.plan;
    if (!p) return '';
    const side = Object.fromEntries((p.votes?.list || []).map((x) => [x.id, x.side]));
    const name = (x) => { const k = `bot.vn_${x.id}`, s = t(k); return s === k ? x.name : s; };
    const list = (p.names || []).map((x) => `<li class="${side[x.id] > 0 ? 'up' : side[x.id] < 0 ? 'dn' : ''}"><i>${side[x.id] > 0 ? '▲' : side[x.id] < 0 ? '▼' : '·'}</i>${esc(name(x))}</li>`).join('');
    const box = (id, title, body) => `<details class="tm-atr" data-atr="${esc(a.id)}-${id}"${st.atr?.has(`${a.id}-${id}`) ? ' open' : ''}><summary><b>${esc(title)}</b></summary>${body}</details>`;
    return (p.state === 'on' && list ? box('who', t('bot.vWho'), `<ul class="tm-votes">${list}</ul>`) : '')
      + box('odds', t('bot.vOdds'), `<p class="tm-atr-n">${esc(t(a.id === 'ftmovote' ? 'bot.voteNoteF' : 'bot.voteNote'))}</p><button type="button" class="tm-atr-all" data-mcopen="${esc(a.id)}">${esc(t('bot.vMc'))}</button>`);
  }
  function accountHTML(a) {
    const ret = ((a.equity / a.capital) - 1) * 100;
    const danger = (u) => (u > 0.6 ? 'dn' : u > 0.3 ? 'wn' : 'up');
    const phase = a.phase === 'funded' ? t('bot.funded') : `${esc(trProgram(a.program, a.phase))} · ${t('bot.attempt', { n: a.attempt })}`;
    const row = (k, v, extra = '') => `<div class="tm-kv"><span>${k}</span><b>${v}</b>${extra}</div>`;
    const dayStop = row(t(a.plan && isNum(a.dailyLimitPct) ? 'bot.vDayStop' : 'bot.tmDayStop', { v: money(a.dayStopUsd) }), a.dayStopped ? t('bot.tmDayStopped') : money(a.dayStopFloor), `<em>${Math.round((a.dayStopUsed || 0) * 100)} %</em>${bar(a.dayStopUsed, danger(a.dayStopUsed))}`);
    if (a.id === 'llm' || (a.id === 'llmstocks' && !isNum(a.target))) { // test paper du trader LLM (crypto) ; l'IA bourse a ses règles façon Lucid (carte normale + journal) : pas d'objectif ni de perte max, juste le solde et les trades
      const cl = a.closed, w = cl.filter((x) => x.pnl > 0).length;
      return `<section class="tm-acct">
      <div class="tm-ph">${firm(a)}<span class="tm-ph-t">${esc(a.label)}</span><span class="tm-ph-m">${esc(t('bx.llmPaper'))}${a.enabled ? '' : ` · ${esc(t('bx.llmOff'))}`}</span></div>
      <div class="tm-eq"><b>${money(a.equity)}</b><span class="${cls(ret * 100)}">${ctx.pct(ret)}</span></div>
      <div class="tm-kvs">
        ${row(t('bot.tmBal'), money(a.balance))}
        ${row(t('bot.tmUnreal'), `<span class="${cls(a.unrealized)}">${signed(a.unrealized)}</span>`, `<em>${a.open.length} pos</em>`)}
        ${row(t('bot.tmReal'), `<span class="${cls(a.realized)}">${signed(a.realized)}</span>`)}
        ${row(t('bx.llmTrades'), `${cl.length}`, `<em>${cl.length ? Math.round((w / cl.length) * 100) : 0} % ${esc(t('bot.winRate'))}</em>`)}
      </div>
      <div class="tm-curve" data-curve="${esc(a.id)}"></div>
      ${acctTradesHTML(a)}
      ${llmJournal(cl)}
    </section>`;
    }
    return `<section class="tm-acct">
      <div class="tm-ph">${firm(a)}<span class="tm-ph-t">${esc(a.label)}</span>${botsBan(a)}<span class="tm-ph-m">${phase}</span></div>
      <div class="tm-eq"><b>${money(a.equity)}</b><span class="${cls(ret * 100)}">${ctx.pct(ret)}</span></div>
      <div class="tm-kvs">
        ${row(t('bot.tmBal'), money(a.balance))}
        ${row(t('bot.tmUnreal'), `<span class="${cls(a.unrealized)}">${signed(a.unrealized)}</span>`, `<em>${a.open.length} pos</em>`)}
        ${row(t('bot.tmReal'), `<span class="${cls(a.realized)}">${signed(a.realized)}</span>`)}
        ${isNum(a.target)
    ? row(t('bot.tmTarget', { p: a.targetPct }), money(a.target), `<em>${Math.round(Math.min(1, Math.max(0, a.progress || 0)) * 100)} %</em>${bar(a.progress, 'up')}`)
    : row(t('bot.funded'), `${a.split} %`)}
        ${isNum(a.dailyLimitPct)
    ? row(t('bot.tmDay', { p: a.dailyLimitPct }), money(a.dailyFloor), `<em>${Math.round((a.dailyUsed || 0) * 100)} %</em>${bar(a.dailyUsed, danger(a.dailyUsed))}`)
    : isNum(a.dayStopUsd) ? dayStop : row(t('bot.tmDayNone'), '—')}
        ${a.plan && isNum(a.dailyLimitPct) && isNum(a.dayStopUsd) ? dayStop : ''}
        ${isNum(a.daysLeft) ? row(t('bot.tmWindow'), t('bot.tmDaysLeft', { n: a.daysLeft, m: a.windowDays })) : ''}
        ${row(t(a.trailing ? 'bot.tmMaxT' : 'bot.tmMax', { v: money(a.maxLoss) }), money(a.maxFloor), `<em>${Math.round((a.maxUsed || 0) * 100)} %</em>${bar(a.maxUsed, danger(a.maxUsed))}`)}
        ${a.phase === 'funded'
    ? row(t('bot.tmPayouts'), `${a.payouts?.n || 0}${a.payoutsMax ? ` / ${a.payoutsMax}` : ''}`, `<em>${money(a.payouts?.trader || 0)}</em>`) + (a.maxContracts ? row(t('bot.tmContracts'), `${a.maxContracts} micros`) : '')
    : row(t('bot.tmDays'), `${a.days} / ${a.minDays}`, a.bestDayPct ? `<em>${t('bot.tmBest', { p: a.bestDayPct })}</em>` : '')}
        ${planRows(a, row)}
      </div>
      <div class="tm-curve" data-curve="${esc(a.id)}"></div>
      ${planMore(a)}${acctTradesHTML(a)}
      ${a.ai ? llmJournal(a.closed) : ''}
    </section>`;
  }

  /** Portefeuille perso simulé (50 % monde, 10 % or, 40 % bot) : valeur en €, répartition, poches du bot. */
  function portfolioHTML(p) {
    const eur = (v) => `${Math.round(v).toLocaleString(ctx.locale())} €`;
    const sp = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} %`;
    const w = p.weights || {};
    const row = (k, v, extra = '') => `<div class="tm-kv"><span>${k}</span><b>${v}</b>${extra}</div>`;
    const alloc = [['WORLD', t('bot.ppWorld')], ['GLD', t('bot.ppGold')], ['BOT', t('bot.ppBot')]]
      .map(([k, name]) => row(name, `${Math.round((w[k] || 0) * 100)} %`, `<em>${t('bot.ppTarget', { p: Math.round((p.target?.[k] || 0) * 100) })}</em>`)).join('');
    return `<section class="tm-acct">
      <div class="tm-ph"><span class="tm-firm tm-firm-perso">PERSO</span><span class="tm-ph-t">${t('bot.ppTitle')}</span><span class="tm-ph-m">${t('bot.ppSince', { d: ctx.day(p.startT * 1000) })}</span></div>
      <div class="tm-eq"><b>${eur(p.value)}</b><span class="${cls(p.ret * 1000)}">${sp(p.ret)}</span></div>
      <div class="tm-kvs">
        ${row(t('bot.ppDd'), `<span class="${cls(p.drawdown * 1000)}">${sp(p.drawdown)}</span>`, `<em>${t('bot.ppMaxDd', { v: sp(p.maxDrawdown) })}</em>`)}
        ${alloc}
        ${(p.sleeves || []).map((s) => row(esc(s.name), `<span class="${s.open ? 'up' : ''}">${s.open ? `${esc(s.sym)}${isNum(s.expo) ? ` ${Math.round(s.expo * 100)} %` : ''}` : t('bot.ppCash')}</span>`)).join('')}
      </div>
      <div class="tm-curve" data-curve="perso"></div>
    </section>`;
  }

  /** Compte Solana à 100 € (paper) : un compte de 100 € par stratégie, gains réinvestis. */
  function solHTML(sol) {
    const eur = (v) => `${(Number(v) || 0).toLocaleString(ctx.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    const total = sol.strategies.reduce((s, x) => s + (x.equity || 0), 0);
    const start = sol.start * sol.strategies.length;
    const ret = (total / start - 1) * 100;
    const strat = sol.strategies.map((x) => {
      const r = ((x.equity || 0) / sol.start - 1) * 100;
      const n = x.closed.length, w = x.closed.filter((c) => c.pnl > 0).length;
      const pos = x.open ? `<span>${esc(t(x.open.side === 'long' ? 'bot.buy' : 'bot.sell'))} ${px(x.open.entry)} · SL ${px(x.open.sl)}${isNum(x.open.tp) ? ` · TP ${px(x.open.tp)}` : ''} · <span class="${cls(x.unrealized)}">${x.unrealized >= 0 ? '+' : '−'}${eur(Math.abs(x.unrealized))}</span></span>` : '';
      return `<div class="tm-sol-s"><div class="tm-sol-h"><b title="${esc(x.name)}">${esc(x.sid)}</b><span>${eur(x.equity)} <i class="${cls(r)}">${ctx.pct(r)}</i></span></div>
        <div class="tm-sol-m">${t('bot.solTrades', { n, w: n ? Math.round((w / n) * 100) : 0 })}</div>${pos ? `<div class="tm-sol-m">${pos}</div>` : ''}</div>`;
    }).join('');
    return `<section class="tm-acct">
      <div class="tm-ph"><span class="tm-firm tm-firm-sol">SOL</span><span class="tm-ph-t">${t('bot.solTitle', { v: sol.start })}</span><span class="tm-ph-m">${isNum(sol.price) ? `SOL ${px(sol.price)}` : ''}</span></div>
      <div class="tm-eq"><b>${eur(total)}</b><span class="${cls(ret)}">${ctx.pct(ret)}</span></div>
      <div class="tm-sol">${strat}</div>
      <p class="tm-sol-note">${t('bot.solNote', { v: sol.start })}</p>
    </section>`;
  }

  /** Compte crypto à part (100 €, 24 h/24, son propre feu vert) : positions ouvertes, derniers trades, refus du feu vert. */
  function cryptoHTML(cx) {
    const eur = (v) => `${(Number(v) || 0).toLocaleString(ctx.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    const ret = (cx.value / cx.start - 1) * 100, n = cx.closed.length, w = cx.closed.filter((c) => c.pnl > 0).length;
    const name = (sid) => (sid === 'cx_brk4h' ? '4h' : '20d');
    const open = cx.open.length ? cx.open.map((p) => `<span>${esc(p.coin)} ${esc(t(p.side === 'long' ? 'bot.buy' : 'bot.sell'))} ${px(p.entry)} · SL ${px(p.sl)} · ${name(p.sid)} · <span class="${cls(p.unrealized)}">${p.unrealized >= 0 ? '+' : '−'}${eur(Math.abs(p.unrealized))}</span></span>`).join('<br>') : esc(t('bot.cxNone'));
    const last = cx.closed.slice(-6).reverse().map((c) => `<span>${esc(c.coin)} ${esc(t(c.side === 'long' ? 'bot.buy' : 'bot.sell'))} · ${name(c.sid)} · <i class="${cls(c.R)}">${c.R >= 0 ? '+' : ''}${(Number(c.R) || 0).toFixed(2)} R</i></span>`).join('<br>');
    return `<section class="tm-acct">
      <div class="tm-ph"><span class="tm-firm tm-firm-sol">CX</span><span class="tm-ph-t">${t('bot.cxTitle', { v: cx.start })}</span><span class="tm-ph-m">${t('bot.cxOpen', { n: cx.open.length })}</span></div>
      <div class="tm-eq"><b>${eur(cx.value)}</b><span class="${cls(ret)}">${ctx.pct(ret)}</span></div>
      <div class="tm-sol"><div class="tm-sol-s"><div class="tm-sol-m">${open}</div></div>
        <div class="tm-sol-s"><div class="tm-sol-m">${t('bot.solTrades', { n, w: n ? Math.round((w / n) * 100) : 0 })} · ${t('bot.cxRefused', { n: cx.refused.length })}</div>${last ? `<div class="tm-sol-m">${last}</div>` : ''}</div></div>
      <p class="tm-sol-note">${t('bot.cxNote')}</p>
    </section>${(cx.props || []).map(cxPropHTML).join('')}`;
  }
  /** Comptes Crypto Fund Trader « Break » 50K (v145) : mêmes signaux que le compte crypto, règles de la prop firm. */
  function cxPropHTML(x) {
    const usd = (v) => `${Math.round(Number(v) || 0).toLocaleString(ctx.locale())} $`;
    const ret = (x.value / x.cap - 1) * 100;
    const room = Math.max(0, Math.min(100, ((x.value - x.floor) / Math.max(1, x.cap - x.floor + (x.target || 0))) * 100));
    const line = x.phase === 'eval' ? t('bot.cxpEval', { a: x.attempt, p: x.passes, l: x.fails, c: usd(x.cost) }) : t('bot.cxpFunded', { a: x.attempt, n: x.payouts, v: usd(x.paid), l: x.fails, c: usd(x.cost) });
    const last = (x.closed || []).slice(-5).reverse().map((c) => `<span>${esc(c.coin)} ${esc(t(c.side === 'long' ? 'bot.buy' : 'bot.sell'))} · <i class="${cls(c.pnl)}">${c.pnl >= 0 ? '+' : '−'}${usd(Math.abs(c.pnl))}</i></span>`).join('<br>');
    return `<section class="tm-acct">
      <div class="tm-ph"><span class="tm-firm tm-firm-cft">CFT</span><span class="tm-ph-t">${esc(x.label)}</span><span class="tm-ph-m">${t('bot.cxOpen', { n: x.open })}</span></div>
      <div class="tm-eq"><b>${usd(x.value)}</b><span class="${cls(ret)}">${ctx.pct(ret)}</span></div>
      <div class="tm-sol"><div class="tm-sol-s"><div class="tm-sol-m">${t('bot.cxpFloor', { v: usd(x.floor) })}${x.target ? ` · ${t('bot.cxpTarget', { v: usd(x.cap + x.target) })}` : ''}</div>
        <div class="tm-sol-m"><progress max="100" value="${room.toFixed(0)}" style="width:100%"></progress></div><div class="tm-sol-m">${line}</div></div>
        ${last ? `<div class="tm-sol-s"><div class="tm-sol-m">${last}</div></div>` : ''}</div>
      <p class="tm-sol-note">${t('bot.cxpNote')}</p>
    </section>`;
  }

  /** Compte AXON (papier) : une stratégie crypto par ligne, 100 000 $ chacune. */
  function axonHTML(ax) {
    const usd = (v) => `${(Number(v) || 0).toLocaleString(ctx.locale(), { maximumFractionDigits: 0 })} $`;
    const total = ax.strategies.reduce((s, x) => s + x.equity, 0), start = ax.start * ax.strategies.length, ret = (total / start - 1) * 100;
    const strat = ax.strategies.map((x) => {
      const r = (x.equity / ax.start - 1) * 100;
      const pos = x.pos.length ? `<div class="tm-sol-m">${x.pos.map((p) => `<span>${esc(p.coin)} ${esc(t(p.side === 'long' ? 'bot.buy' : 'bot.sell'))} ${px(p.entry)} · SL ${px(p.stop)}${isNum(p.target) ? ` · TP ${px(p.target)}` : ''}</span>`).join('<br>')}</div>` : '';
      return `<div class="tm-sol-s"><div class="tm-sol-h"><b title="${esc(x.name)}">${esc(x.name)}</b><span>${usd(x.equity)} <i class="${cls(r)}">${ctx.pct(r)}</i></span></div>
        <div class="tm-sol-m">${t('bot.solTrades', { n: x.n, w: x.n ? Math.round((x.wins / x.n) * 100) : 0 })}${x.halted ? ` · ${esc(x.halted)}` : ''}</div>${pos}</div>`;
    }).join('');
    return `<section class="tm-acct">
      <div class="tm-ph"><span class="tm-firm tm-firm-axon">AXON</span><span class="tm-ph-t">${esc(t('bot.axonTitle'))}</span><span class="tm-ph-m">${ax.lastRun ? esc(ctx.time(ax.lastRun)) : ''}</span></div>
      <div class="tm-eq"><b>${usd(total)}</b><span class="${cls(ret)}">${ctx.pct(ret)}</span></div>
      <div class="tm-sol">${strat}</div>
      <p class="tm-sol-note">${esc(t('bot.axonNote'))} <a href="/axon.html">AXON ›</a></p>
    </section>`;
  }

  /** Courbe de la valeur du compte (trades clôturés, puis valeur actuelle). */
  async function drawCurves(root) {
    const LWC = await loadLib().catch(() => null);
    if (!LWC || !st.d) return;
    const pf = st.d.portfolio;
    const pbox = root.querySelector('[data-curve="perso"]');
    if (pf && pbox && pf.curve?.length > 1) {
      st.curves.perso?.remove?.();
      pbox.innerHTML = '';
      st.curves.perso = equityChart(LWC, pbox, pf.curve.map(([time, value]) => ({ time, value })), pf.capital, {});
    }
    for (const a of st.d.accounts) {
      const box = root.querySelector(`[data-curve="${a.id}"]`);
      if (!box) continue;
      st.curves[a.id]?.remove?.();
      box.innerHTML = '';
      const pts = [];
      let v = a.balance - a.closed.reduce((s, x) => s + (x.pnl || 0), 0);
      const t0 = a.closed[0]?.entryT || Math.floor(Date.now() / 1000) - 86400;
      pts.push({ time: local(t0), value: v });
      for (const x of [...a.closed].sort((p, q) => p.exitT - q.exitT)) { v += x.pnl || 0; pts.push({ time: local(x.exitT), value: v }); }
      pts.push({ time: local(Math.floor((st.d.at || Date.now()) / 1000)), value: a.equity });
      const uniq = []; for (const p of pts) { if (uniq.length && p.time <= uniq[uniq.length - 1].time) p.time = uniq[uniq.length - 1].time + 1; uniq.push(p); }
      st.curves[a.id] = equityChart(LWC, box, uniq, a.capital, { floor: a.maxFloor, target: a.target });
    }
  }
  /** Courbe du capital : ligne pleine (segments droits, pas de marches), remplissage en dégradé vert au-dessus du capital de départ et rouge en dessous,
   *  point animé sur la dernière valeur ; perte max (rouge) et objectif (vert) en pointillés discrets s'ils sont dans l'échelle. */
  function equityChart(LWC, box, data, base, { floor, target }) {
    const up = cssVar(st.el, '--tm-up', '#2ebd85'), dn = cssVar(st.el, '--tm-dn', '#f6465d'), mut = cssVar(st.el, '--tm-mut', '#6b7785');
    const rgba = (hex, a) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim()); return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : hex; };
    const ch = LWC.createChart(box, { height: 80, autoSize: true, layout: { background: { type: 'solid', color: 'transparent' }, textColor: mut, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } }, rightPriceScale: { visible: false, scaleMargins: { top: 0.15, bottom: 0.1 } }, timeScale: { visible: false },
      handleScroll: false, handleScale: false, crosshair: { mode: 0, vertLine: { color: rgba(mut, 0.5), width: 1, style: 2, labelVisible: false }, horzLine: { visible: false, labelVisible: false } } });
    const s = ch.addSeries(LWC.BaselineSeries, { baseValue: { type: 'price', price: base }, lineWidth: 2, lineType: 0, priceLineVisible: false, lastValueVisible: false, lastPriceAnimation: 1,
      topLineColor: up, topFillColor1: rgba(up, 0.32), topFillColor2: rgba(up, 0.02), bottomLineColor: dn, bottomFillColor1: rgba(dn, 0.02), bottomFillColor2: rgba(dn, 0.32),
      crosshairMarkerRadius: 4, crosshairMarkerBorderWidth: 2, priceFormat: { type: 'price', precision: 0, minMove: 1 } });
    // courbe plate au capital (aucun trade) : vue en vert plutôt que vert + rouge superposés
    if (data.every((d) => d.value === base)) s.applyOptions({ baseValue: { type: 'price', price: base - 1 } });
    s.setData(data);
    s.createPriceLine({ price: base, color: rgba(mut, 0.6), lineStyle: 2, lineWidth: 1, axisLabelVisible: false, title: '' });
    if (Number.isFinite(floor)) s.createPriceLine({ price: floor, color: rgba(dn, 0.55), lineStyle: 1, lineWidth: 1, axisLabelVisible: false, title: '' });
    if (Number.isFinite(target)) s.createPriceLine({ price: target, color: rgba(up, 0.55), lineStyle: 1, lineWidth: 1, axisLabelVisible: false, title: '' });
    ch.timeScale().fitContent();
    return ch;
  }

  /* ---------- Graphique ---------- */
  /** Positions regroupées par compte et par sens : { acct, side, n, avg, min, max } (bandeau plus court). */
  function posGroups(pos) {
    const g = new Map();
    for (const p of pos) {
      const k = `${p.acct}|${p.side}`;
      const x = g.get(k) || { acct: p.acct, side: p.side, n: 0, sum: 0, min: Infinity, max: -Infinity };
      x.n++; x.sum += p.entry; x.min = Math.min(x.min, p.entry); x.max = Math.max(x.max, p.entry);
      g.set(k, x);
    }
    return [...g.values()].map((x) => ({ ...x, avg: x.sum / x.n }));
  }
  function zmode() { if (!st.zmode) { try { st.zmode = localStorage.getItem(ZONES_KEY) || 'recent'; } catch { st.zmode = 'recent'; } } return st.zmode; }
  /* Niveaux des positions ouvertes convertis au prix du future (NQ, ES, YM, RTY), sous le graphique */
  async function futLevels() {
    const box = st.el?.querySelector('#bot-fut'); if (!box) return;
    const mk = st.market, F = FUT[mk], m = st.d?.markets?.find((x) => x.id === mk), pos = F ? positionsOn(mk) : [];
    if (!F || !m || !pos.length) { box.hidden = true; return; }
    const c = (st.fut ??= {})[mk];
    if (!c || Date.now() - c.t > 120_000) {
      const get = async (sym) => (await ctx.getJSON(`/api/candles?kind=i&symbol=${encodeURIComponent(sym)}&tf=1m`)).body?.candles;
      let b = null;
      try { b = futBasis(...await Promise.all([get(m.symbol), get(F[1])])); } catch { /* n/d */ }
      st.fut[mk] = { t: Date.now(), b: b || c?.b || null };
      if (st.market !== mk || !box.isConnected) return;
    }
    const b = st.fut[mk].b;
    box.hidden = false;
    if (!b) { box.innerHTML = `<b>${F[0]}</b> ${esc(t('bot.futNa'))}`; return; }
    const dp = F[2] === 1 ? 0 : F[2] === 0.1 ? 1 : 2;
    const f = (v) => v.toLocaleString(ctx.locale(), { minimumFractionDigits: dp, maximumFractionDigits: dp });
    const conv = (v) => Math.round((v + b.basis) / F[2]) * F[2];
    const g = new Map();
    for (const p of pos) { const k = [p.side, p.entry, p.sl, p.tp].join('|'); g.set(k, { p, n: (g.get(k)?.n || 0) + 1 }); }
    const cell = (l, v, e, cls) => (Number.isFinite(v) ? `<span><i>${l}</i><b class="${cls}">${f(conv(v))}</b>${e == null ? '' : `<small>${v >= e ? '+' : '−'}${f(Math.abs(conv(v) - conv(e)))}</small>`}</span>` : '<span></span>');
    box.innerHTML = `<div class="tm-fut-h"><b>${esc(t('bot.futTitle', { f: F[0] }))}</b><span>${F[0]} ≈ ${f(conv(m.price))}</span></div>
      ${[...g.values()].map(({ p, n }) => `<div class="tm-fut-r"><span>${side(p.side)}<small>×${n}</small></span>${cell(esc(t('bot.futEntry')), p.entry, null, '')}${cell('SL', p.sl, p.entry, 'dn')}${cell('TP', p.tp, p.entry, 'up')}</div>`).join('')}
      <p>${esc(t('bot.futNote', { f: F[0], b: `${b.basis >= 0 ? '+' : '−'}${f(Math.abs(b.basis))}` }))}</p>`;
  }
  const tvSym = () => tvTrade(st.market, st.d?.accounts?.find((a) => a.id === st.acct)?.firm);
  const tvLbl = () => `TV ${esc(tvSym().split(':').pop())} ↗`;
  /** Compte changé : le lien TradingView suit (CFD pour FTMO, futures pour les autres). */
  function tvLink() { const a = st.el?.querySelector('[data-tvlink]'); if (a) { a.href = tvHref(tvSym()); a.title = t('bot.openTV', { m: tvSym() }); a.innerHTML = tvLbl(); } }
  function chartBarHTML() {
    const m = st.d?.markets?.find((x) => x.id === st.market);
    const pos = positionsOn(st.market);
    return `<div class="tm-cb">
      <b class="tm-cb-s">${esc(code(st.market))}</b><span class="tm-cb-n">${esc(m?.name || '')}</span><span class="tm-cb-p">${px(m?.price)}</span>
      ${pos.length ? `<span class="tm-cb-pos">${posGroups(pos).map((g) => `${esc(g.acct)} ${g.n > 1 ? `${g.n} × ` : ''}${side(g.side)} @ ${g.n > 1 && g.min !== g.max ? '≈ ' : ''}${px(g.avg)}`).join(' · ')}</span>` : ''}
      <span class="tm-sp"></span>
      <span class="tm-tfs" role="group" aria-label="${t('bot.src')}">${[['tv', t('bot.srcTV')], ['bot', t('bot.srcBot')]].map(([v, l]) => `<button type="button" data-bsrc="${v}" aria-pressed="${srcOf() === v}">${esc(l)}</button>`).join('')}</span>
      <span class="tm-tfs" role="group" aria-label="${t('bot.tf')}">${TFS.map((x) => `<button type="button" data-btf="${x}" aria-pressed="${x === st.tf}">${x}</button>`).join('')}</span>
      ${srcOf() === 'bot' ? `<span class="tm-tfs" role="group" aria-label="${esc(t('bot.zones'))}"><i class="tm-tfs-l">${esc(t('bot.zones'))}</i>${[['recent', t('bot.zRecent')], ['all', t('bot.zAll')], ['off', t('bot.zOff')]].map(([v, l]) => `<button type="button" data-bz="${v}" aria-pressed="${zmode() === v}">${esc(l)}</button>`).join('')}</span>` : ''}
      <button type="button" class="tm-tv" data-pine title="${esc(t('bot.pineTitle'))}">Pine</button>
      <button type="button" class="tm-tv tm-fs" data-bfs title="${esc(t('bot.fs'))}" aria-label="${esc(t('bot.fs'))}">⛶</button>
      <a class="tm-tv" data-tvlink href="${esc(tvHref(tvSym()))}" target="_blank" rel="noopener" title="${esc(t('bot.openTV', { m: tvSym() || m?.name || '' }))}">${tvLbl()}</a>
    </div>`;
  }
  // Légende O H L C (style TradingView) : symbole · unité de temps · source, puis les cours de la bougie
  function ohlcHTML(m, b, bars) {
    if (!b) return '';
    const i = bars.indexOf(b);
    const prev = i > 0 ? bars[i - 1].close : b.open;
    const d = b.close - prev;
    const dp = m.id === 'eurusd' ? 5 : 2;
    const fd = (v) => v.toLocaleString(ctx.locale(), { minimumFractionDigits: dp, maximumFractionDigits: dp });
    const c2 = b.close >= b.open ? 'up' : 'dn';
    return `<span class="tm-ohlc-s">${esc(code(m.id))} · ${esc(st.tf)} · ${esc(m.name || '')}</span>
      <span>O<b class="${c2}">${px(b.open)}</b></span><span>H<b class="${c2}">${px(b.high)}</b></span><span>L<b class="${c2}">${px(b.low)}</b></span><span>C<b class="${c2}">${px(b.close)}</b></span>
      <b class="${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : '−'}${fd(Math.abs(d))} (${d >= 0 ? '+' : '−'}${Math.abs((d / prev) * 100).toLocaleString(ctx.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %)</b>`;
  }
  const srcOf = () => (st.src === 'tv' && TV_EMBED[st.market] && ctx.tv ? 'tv' : 'bot');
  async function drawChart() {
    const box = st.el?.querySelector('#bot-chart');
    if (!box || !st.d) return;
    futLevels();
    const legend = st.el.querySelector('#bot-legend');
    if (legend) legend.textContent = srcOf() === 'tv' ? t('bot.tvLegend') : t('bot.legend');
    if (srcOf() === 'tv') {
      // Vrai graphique TradingView : rechargé seulement si le marché, l'unité de temps ou le consentement changent
      const m = st.d.markets.find((x) => x.id === st.market) || st.d.markets[0];
      const key = `tv:${m?.id}:${st.tf}`;
      if (box.dataset.k === key && box.firstElementChild) return;
      st.chart?.chart?.remove(); st.chart = null;
      box.dataset.k = key;
      box.classList.add('tm-chart-tv');
      ctx.tv(box, TV_EMBED[m.id], TV_TF[st.tf], m.name || m.id);
      return;
    }
    if (box.dataset.k) { delete box.dataset.k; box.classList.remove('tm-chart-tv'); box.innerHTML = ''; }
    const LWC = await loadLib().catch(() => null);
    if (srcOf() === 'tv') return;
    if (!LWC) { box.innerHTML = `<p class="tm-empty">${t('bot.chartNa')}</p>`; return; }
    const m = st.d.markets.find((x) => x.id === st.market) || st.d.markets[0];
    if (!m) return;
    let data = null;
    const tf0 = st.tf, mk0 = st.market;
    try { data = (await ctx.getJSON(`/api/candles?kind=i&symbol=${encodeURIComponent(m.symbol)}&tf=${tf0}`)).body; } catch { /* n/d */ }
    // Or / argent : bougies Binance en temps réel si joignables (décalage des trades : sh)
    const bn = BN_SYM[m.id] ? await binanceCandles(m.id, tf0, data?.candles, m.feed === 'binance' ? m.basis : null) : null;
    const sh = bn ? bn.shift : 0;
    if (bn) data = { ...(data || {}), candles: bn.candles };
    if (!box.isConnected || srcOf() === 'tv') return; // entre-temps : retour au graphique TradingView
    if (st.tf !== tf0 || st.market !== mk0) return; // réponse d'un ancien choix : le nouveau graphique arrive
    if (!data?.candles?.length) { box.innerHTML = `<p class="tm-empty">${t('bot.chartNa')}</p>`; st.chart?.chart?.remove(); st.chart = null; return; }
    applyChartTheme();
    const key = `${m.id}:${st.tf}:${document.documentElement.dataset.theme}:${document.documentElement.dataset.larp || ''}`; // autre couleur : graphique recréé
    // Couleurs et réglages de TradingView (thème sombre)
    const UP = TVC_DARK.up, DN = TVC_DARK.dn; // objectif, stop et résultats : toujours vert / rouge ; bougies : TVC
    const prec = m.id === 'eurusd' ? 5 : 2;
    if (!st.chart || st.chart.key !== key || !box.contains(st.chart.host)) {
      st.chart?.chart?.remove();
      box.innerHTML = '';
      const host = document.createElement('div');
      host.className = 'tm-chart-host';
      const ohlc = document.createElement('div');
      ohlc.className = 'tm-ohlc';
      box.append(host, ohlc);
      applyChartTheme();
      // Axe des prix au format de la langue du site (27 700,00 en français)
      const nf = new Intl.NumberFormat(ctx.locale(), { minimumFractionDigits: prec, maximumFractionDigits: prec });
      const chart = LWC.createChart(host, { autoSize: true, localization: { locale: ctx.locale(), priceFormatter: (v) => nf.format(v) },
        layout: { background: { type: 'solid', color: TVC.bg }, textColor: TVC.txt, fontSize: 11, fontFamily: TVC.font, attributionLogo: true },
        grid: { vertLines: { color: TVC.grid }, horzLines: { color: TVC.grid } },
        rightPriceScale: { borderColor: TVC.line, scaleMargins: { top: 0.1, bottom: 0.22 } },
        crosshair: { mode: 0, vertLine: { color: TVC.cross, width: 1, style: 3, labelBackgroundColor: TVC.label }, horzLine: { color: TVC.cross, width: 1, style: 3, labelBackgroundColor: TVC.label } },
        timeScale: { borderColor: TVC.line, timeVisible: st.tf !== '1d', secondsVisible: false, rightOffset: 8 } });
      const series = chart.addSeries(LWC.CandlestickSeries, { upColor: TVC.up, downColor: TVC.dn, borderVisible: false, wickUpColor: TVC.up, wickDownColor: TVC.dn,
        priceFormat: { type: 'price', precision: prec, minMove: prec === 5 ? 0.00001 : 0.01 },
        // Zoom automatique en prix : l'échelle englobe l'entrée, le stop et l'objectif des trades visibles
        autoscaleInfoProvider: (orig) => {
          const r = orig();
          const c = st.chart;
          if (!r?.priceRange || !c?.zones) return r;
          const vr = chart.timeScale().getVisibleRange();
          if (!vr) return r;
          let lo = r.priceRange.minValue, hi = r.priceRange.maxValue;
          for (const z of c.zones.zones) {
            const t1 = z.open ? Infinity : z.t1;
            if (t1 < vr.from || z.t0 > vr.to) continue;
            for (const v of [z.entry, z.sl, z.tp]) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
          }
          return { ...r, priceRange: { minValue: lo, maxValue: hi } };
        } });
      const vol = chart.addSeries(LWC.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
      chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      const zones = new PositionZones(prec, ctx.locale());
      series.attachPrimitive(zones);
      st.chart = { key, host, chart, series, vol, zones, ohlc, bars: [], LWC, lines: [], markers: null, first: true };
      // Légende O H L C en haut à gauche, comme TradingView (suit le réticule)
      chart.subscribeCrosshairMove((param) => {
        const c = st.chart;
        if (!c || c.chart !== chart) return;
        const bar = param?.time ? c.bars.find((b) => b.time === param.time) : null;
        c.ohlc.innerHTML = ohlcHTML(m, bar || c.bars[c.bars.length - 1], c.bars) + (c.srcTag || '') + (c.stale ? `<span class="tm-stale">${esc(c.stale)}</span>` : '');
      });
    }
    const c = st.chart;
    c.bars = data.candles.map(([time, o, h, l, cl]) => ({ time: local(time), open: o, high: h, low: l, close: cl }));
    c.series.setData(c.bars);
    const hasVol = data.candles.some((x) => x[5] > 0);
    c.vol.setData(hasVol ? data.candles.map(([time, o, , , cl, v]) => ({ time: local(time), value: v || 0, color: cl >= o ? TVC.volUp : TVC.volDn })) : []);
    c.srcTag = bn ? `<span class="tm-src" title="${esc(t('bot.srcBinanceTip'))}">${esc(t('bot.srcBinance', { s: bn.sym }))}</span>` : '';
    c.ohlc.innerHTML = ohlcHTML(m, c.bars[c.bars.length - 1], c.bars) + c.srcTag;
    // Données figées (marché fermé, jour férié, flux Yahoo en retard) : dite clairement plutôt qu'un graphique qui semble bloqué
    const lastT = data.candles[data.candles.length - 1][0];
    const ageMin = (Date.now() / 1000 - lastT) / 60;
    c.stale = ageMin > Math.max(20, (3 * TF_SEC[st.tf]) / 60) && st.tf !== '1d'
      ? t(m.synthetic ? 'bot.staleSyn' : 'bot.stale', { d: ctx.day(lastT * 1000), t: ctx.time(lastT * 1000) }) : '';
    if (c.stale) c.ohlc.insertAdjacentHTML('beforeend', `<span class="tm-stale">${esc(c.stale)}</span>`);
    // Lignes des positions ouvertes : stop actuel (il peut avoir suivi le cours) ; entrée et objectif sont dans les zones
    for (const l of c.lines) c.series.removePriceLine(l);
    c.lines = [];
    const add = (price, color, title, style = 0) => { if (isNum(price)) c.lines.push(c.series.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title })); };
    // Trades publiés à l'échelle Yahoo → échelle des bougies affichées (Binance : + écart)
    const S = (v) => (isNum(v) ? v + sh : v);
    const shifted = (x) => (sh ? { ...x, entry: S(x.entry), sl: S(x.sl), sl0: S(x.sl0), tp: S(x.tp), exit: S(x.exit) } : x);
    // une seule ligne par niveau de prix (positions de plusieurs comptes / stratégies au même prix), titre court ;
    // le détail (compte, stratégie) reste dans le tableau des positions sous le graphique
    const levels = new Map();
    const lvl = (price, kind, color, style, label) => {
      if (!isNum(price)) return;
      const k = `${kind}|${price.toPrecision(8)}`;
      const x = levels.get(k) || { price, color, style, label, n: 0 };
      x.n++; levels.set(k, x);
    };
    for (const p of positionsOn(m.id).map(shifted)) {
      lvl(p.entry, `e${p.side}`, TVC.entry, 0, t(p.side === 'long' ? 'bot.buy' : 'bot.sell'));
      lvl(p.sl, 'sl', DN, 2, 'SL');
      lvl(p.tp, 'tp', UP, 2, 'TP');
    }
    for (const x of levels.values()) add(x.price, x.color, x.n > 1 ? `${x.label} ×${x.n}` : x.label, x.style);
    // Zones rouge (risque : entrée → stop) et verte (objectif : entrée → TP), comme l'outil « position » de TradingView
    const first = data.candles[0][0];
    const paperMode = st.tab === 'paper';
    let hist = histRows().filter((y) => y.market === m.id && y.exitT >= first).map(shifted);
    // Zones des trades fermés : toutes, les 6 plus récentes (et le trade choisi dans l'historique) ou aucune
    const zm = zmode(), foc = st.focus;
    const isFoc = (y) => foc && Math.abs(y.entryT - foc.entryT) < 2;
    if (zm === 'off') hist = hist.filter(isFoc);
    else if (zm === 'recent') { const recent = new Set(hist.filter((y) => y.entryT >= first).sort((a, b) => b.exitT - a.exitT).slice(0, 6)); hist = hist.filter((y) => recent.has(y) || isFoc(y)); } // trades ouverts pendant la période affichée
    const open = positionsOn(m.id).map(shifted);
    const zl = [];
    const seenH = new Set(); // même trade fermé sur plusieurs comptes : une seule zone
    for (const x of hist) {
      const k = [x.side, x.entry, x.sl0 ?? x.sl, x.tp, x.exit, x.entryT, x.exitT].map((v) => (isNum(v) ? Number(v).toPrecision(8) : String(v))).join('|');
      if (seenH.has(k)) continue;
      seenH.add(k);
      zl.push({ side: x.side, entry: x.entry, sl: x.sl0 ?? x.sl, tp: x.tp, exit: x.exit, t0: local(x.entryT), t1: local(x.exitT), win: paperMode ? x.pnlPct >= 0 : x.pnl >= 0 });
    }
    // positions ouvertes : une seule zone par position identique (même trade copié sur plusieurs comptes), et des zones
    // d'autant plus transparentes qu'elles sont nombreuses (sinon leur superposition devient un aplat rouge / vert vif)
    const seenZ = new Set();
    const openZ = [];
    for (const p of open) {
      const k = [p.side, p.entry, p.sl0 ?? p.sl, p.tp, p.entryT].map((v) => (isNum(v) ? Number(v).toPrecision(8) : String(v))).join('|');
      if (seenZ.has(k)) continue;
      seenZ.add(k);
      openZ.push({ side: p.side, entry: p.entry, sl: p.sl0 ?? p.sl, tp: p.tp, exit: null, t0: local(p.entryT), t1: null, open: true, label: `${p.acct} ${p.sid}` });
    }
    const fade = Math.max(0.035, 0.2 / Math.max(1, openZ.length));
    // trades fermés superposés : plus transparents quand ils sont nombreux (le trade choisi reste bien visible)
    const fadeH = Math.max(0.05, 0.2 / Math.max(1, zl.length));
    for (const z of zl) if (z.alpha === undefined) { z.alpha = fadeH; z.lineAlpha = zl.length > 2 ? 0.6 : 0.85; }
    if (zm !== 'off') for (const z of openZ) zl.push({ ...z, alpha: fade, lineAlpha: openZ.length > 2 ? 0.55 : 0.85 });
    c.zones.set(zl, c.bars.map((b) => b.time), TF_SEC[st.tf]);
    // Repères : entrée (flèche) et sortie (résultat)
    const sec = TF_SEC[st.tf];
    const snap = (x) => local(Math.floor(x / sec) * sec);
    const marks = [];
    for (const x of hist) {
      const win = paperMode ? x.pnlPct >= 0 : x.pnl >= 0;
      if (x.entryT >= first) marks.push({ time: snap(x.entryT), position: x.side === 'long' ? 'belowBar' : 'aboveBar', color: TVC.entry, shape: x.side === 'long' ? 'arrowUp' : 'arrowDown', text: x.sid });
      marks.push({ time: snap(x.exitT), position: x.side === 'long' ? 'aboveBar' : 'belowBar', color: win ? UP : DN, shape: 'circle', text: paperMode ? ctx.pct(x.pnlPct) : signed(x.pnl), val: paperMode ? x.pnlPct : x.pnl });
    }
    for (const p of open) if (p.entryT >= first) marks.push({ time: snap(p.entryT), position: p.side === 'long' ? 'belowBar' : 'aboveBar', color: TVC.entry, shape: p.side === 'long' ? 'arrowUp' : 'arrowDown', text: p.sid });
    marks.sort((a, b) => a.time - b.time);
    // repères au même endroit (même bougie, même côté, même forme) réunis : nom de la stratégie s'il est seul, sinon « ×n »
    const merged = [];
    for (const k of marks) {
      const prev = merged.find((y) => y.time === k.time && y.position === k.position && y.shape === k.shape && y.color === k.color);
      if (!prev) { merged.push({ ...k, n: 1 }); continue; }
      prev.n++;
      prev.text = Number.isFinite(prev.val) && Number.isFinite(k.val)
        ? (prev.val += k.val, paperMode ? ctx.pct(prev.val) : signed(prev.val)) : `×${prev.n}`;
    }
    marks.length = 0; marks.push(...merged.map(({ n, val, ...k }) => k));
    if (c.markers) c.markers.setMarkers(marks); else c.markers = c.LWC.createSeriesMarkers(c.series, marks);
    // Zoom automatique sur la position : trade choisi, sinon (nouveau graphique) la dernière position ouverte du marché
    const n = data.candles.length;
    const target = st.focus || (c.first && open.length ? { entryT: Math.max(...open.map((p) => p.entryT)), exitT: null } : null);
    const l0 = target ? c.zones.logical(local(target.entryT)) : null;
    try {
      if (target && l0 != null && l0 >= 0 && l0 <= n - 1) {
        const l1 = Math.max(l0, Math.min(n - 1, target.exitT ? c.zones.logical(local(target.exitT)) : n - 1));
        // au moins ~120 bougies visibles : on voit le contexte autour du trade, pas seulement 3 bougies en gros plan
        const pad = Math.max(50, Math.round((l1 - l0) * 0.5));
        const from = Math.max(0, l0 - pad), to = Math.max(from + 120, target.exitT ? l1 + pad : n - 1 + Math.max(10, pad / 3));
        c.chart.timeScale().setVisibleLogicalRange({ from, to });
      } else if (c.first || target) c.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 220), to: n + 6 }); // position plus récente que les bougies : fin du graphique
    } finally { c.first = false; st.focus = null; }
  }

  /* ---------- Script Pine pour TradingView ---------- */
  function marketTrades(id) {
    const out = [];
    for (const a of st.d?.accounts || []) {
      for (const x of [...archOf(a), ...a.closed]) if (x.market === id) out.push({ ...x, acct: acctName(a) });
      for (const p of a.open) if (p.market === id) out.push({ ...p, acct: acctName(a), exitT: 0, exit: null, pnl: p.pnl });
    }
    return out.sort((p, q) => p.entryT - q.entryT);
  }
  function openPine() {
    const m = st.d?.markets?.find((x) => x.id === st.market);
    if (!m) return;
    const trades = marketTrades(m.id);
    const code = pineScript({ market: m.id, name: m.name || m.id, tvSymbol: TV[m.id] || '', trades, at: Date.now() });
    document.querySelector('#bot-pine')?.remove();
    const dlg = document.createElement('div');
    dlg.id = 'bot-pine'; dlg.className = 'snap'; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'bot-pine-t');
    dlg.innerHTML = `<div class="snap-card pine-card">
      <h2 id="bot-pine-t">${esc(t('bot.pineH', { m: m.name || m.id }))}</h2>
      <ol class="pine-steps">${t('bot.pineSteps', { s: `<b>${esc(TV[m.id] || '')}</b>`, n: Math.min(150, trades.length) })}</ol>
      <textarea class="pine-code" readonly spellcheck="false" aria-label="Pine Script">${esc(code)}</textarea>
      <p class="pine-msg" role="status"></p>
      <div class="snap-actions"><button type="button" class="btn" data-pclose>${esc(t('snap.close'))}</button><button type="button" class="btn btn-primary" data-pcopy>${esc(t('bot.pineCopy'))}</button></div>
    </div>`;
    document.body.append(dlg);
    document.body.style.overflow = 'hidden';
    const close = () => { dlg.remove(); document.body.style.overflow = ''; };
    const ta = dlg.querySelector('textarea');
    dlg.addEventListener('click', async (e) => {
      if (e.target === dlg || e.target.closest('[data-pclose]')) { close(); return; }
      if (e.target.closest('[data-pcopy]')) {
        let ok = false;
        try { await navigator.clipboard.writeText(code); ok = true; } catch { ta.focus(); ta.select(); try { ok = document.execCommand('copy'); } catch { ok = false; } }
        dlg.querySelector('.pine-msg').textContent = ok ? t('bot.pineCopied') : t('bot.pineSelect');
      }
    });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    dlg.querySelector('[data-pcopy]').focus();
  }

  /* ---------- Blotter ---------- */
  function histRows() {
    if (!st.d) return [];
    if (st.tab === 'paper') return [...(st.d.paper || [])].sort((p, q) => q.exitT - p.exitT);
    // historique d'un compte (puces au-dessus du tableau) ou de tous les comptes ensemble ('all')
    const hid = st.tab.startsWith('hist-') ? st.tab.slice(5) : st.hacct || 'all';
    const accs = hid === 'all' ? st.d.accounts : st.d.accounts.filter((x) => x.id === hid);
    const one = (a) => {
      const recent = [...a.closed.map((x) => ({ ...x, attempt: a.attempt })), ...archOf(a)];
      const full = hid !== 'all' && st.full[a.id]?.list;
      if (!full?.length) return recent;
      const seen = new Set(recent.map(tkey));
      return [...recent, ...full.filter((x) => !seen.has(tkey(x)))];
    };
    return accs.flatMap((a) => one(a).map((x) => ({ ...x, acct: acctName(a) })))
      .filter((x) => !st.hday || dayKey(x.exitT) === st.hday)
      .sort((p, q) => q.exitT - p.exitT);
  }
  function tabsHTML() {
    const refused = st.d?.accounts?.find((a) => a.refused)?.refused;
    const tabs = [['pos', `${t('bot.tmTabPos')} <i>${allOpen().length}</i>`], ['hist', t('bot.tmTabHist')],
      ['cal', `📅 ${t('bot.tmTabCal')}`], ['strat', t('bot.tmTabStrat')], ['risk', `🛡️ ${t('bx.tabRisk')}`], ['fund', `💼 ${t('bx.tabFund')}`], ['cmp', `📈 ${t('bx.tabCmp')}`], ['alert', `🔔 ${t('bx.tabAlert')}`], ['mc', `🎲 ${t('mc.tab')}`], ['calls', `📣 ${t('bot.tabCalls')}`], ['paper', t('bot.tmTabPaper')], ...(refused ? [['ai', `${t('bot.tmTabAi')} <i>${refused.n}</i>`]] : [])];
    const tabRow = `<div class="tm-tabs" role="tablist">${tabs.map(([v, txt]) => `<button type="button" role="tab" data-tab2="${v}" aria-selected="${st.tab === v}">${txt}</button>`).join('')}</div>`;
    if (st.tab !== 'hist' && st.tab !== 'cal' && st.tab !== 'pos') return tabRow;
    // puces : tous les comptes, ou un seul
    const cur = st.hacct || 'all';
    const chips = [['all', t('bot.allAccts')], ...(st.d?.accounts || []).map((a) => [a.id, acctName(a)])];
    return tabRow + `<div class="tm-hchips" role="group" aria-label="${esc(t('bot.acct'))}">${chips.map(([v, txt]) => `<button type="button" data-hacct="${esc(v)}" aria-pressed="${cur === v}">${esc(txt)}</button>`).join('')}</div>`;
  }
  function posTable() {
    const rows = allOpen().filter(({ a }) => (st.hacct || 'all') === 'all' || a.id === st.hacct);
    if (!rows.length) return `<p class="tm-empty">${t('bot.noPos')}</p>`;
    return `<table class="tm-t"><thead><tr><th>${t('bot.acct')}</th><th>${t('bot.market')}</th><th>${t('bot.strat')}</th><th>${t('bot.side')}</th><th class="r">${t('bot.entry')}</th><th class="r">SL</th><th class="r">TP</th><th class="r">${t('bot.size')}</th><th class="r">${t('bot.risk')}</th><th class="r">${t('bot.tmOpened')}</th><th class="r">${t('bot.pnl')}</th></tr></thead><tbody>
      ${rows.map(({ a, p }) => `<tr data-mk="${esc(p.market)}" data-pe="${p.entryT || ''}" class="tm-click"><td>${firm(a)}${tagOf(a) ? ` <em>${esc(tagOf(a))}</em>` : ''}</td><td><b>${esc(code(p.market))}</b></td>
        <td title="${esc(p.name || '')}">${esc(p.sid)}${isNum(p.ai) ? ` <em>IA ${p.ai}%</em>` : ''}</td><td>${side(p.side)}</td>
        <td class="r">${px(p.entry)}</td><td class="r dn">${px(p.sl)}</td><td class="r up">${isNum(p.tp) ? px(p.tp) : '—'}</td>
        <td class="r">${p.n ? `${p.n} ${esc(p.contract || '')}` : money(p.notional)}</td><td class="r">${money(p.risk)}</td><td class="r">${p.entryT ? hhmm(p.entryT) : ND}</td>
        <td class="r ${cls(p.pnl)}"><b>${signed(p.pnl)}</b></td></tr>`).join('')}</tbody></table>`;
  }
  function histTable() {
    const one = st.tab !== 'paper' && (st.hacct || 'all') !== 'all' ? st.hacct : null;
    if (one) queueMicrotask(() => needFull(one));
    const rows = histRows();
    if (!rows.length) return `<p class="tm-empty">${t('bot.noTrades')}</p>`;
    const paperMode = st.tab === 'paper';
    const val = (x) => (paperMode ? x.pnlPct : x.pnl);
    const wins = rows.filter((x) => val(x) > 0).length;
    const total = rows.reduce((s2, x) => s2 + (val(x) || 0), 0);
    const sum = paperMode
      ? t('bot.sumPaper', { n: rows.length, w: Math.round((wins / rows.length) * 100), v: signed(Math.round(total * 10)) })
      : t('bot.sumAcct', { n: rows.length, w: Math.round((wins / rows.length) * 100), v: signed(total) });
    const multi = !paperMode && (st.hacct || 'all') === 'all';
    // tous les comptes : même trade (stratégie, marché, sens, entrée et sortie à la minute) regroupé en une ligne
    let items = rows.map((x) => ({ x, kids: null }));
    if (multi) {
      const g = new Map(); items = [];
      for (const x of rows) {
        const k = [x.sid, x.market, x.side, Math.round(x.entryT / 60), Math.round(x.exitT / 60)].join('|');
        const it = g.get(k);
        if (it) { it.kids.push(x); continue; }
        const n = { x, kids: [x], k }; g.set(k, n); items.push(n);
      }
      for (const it of items) if (it.kids.length > 1) it.x = { ...it.x, pnl: it.kids.reduce((s2, y) => s2 + (y.pnl || 0), 0), risk: it.kids.reduce((s2, y) => s2 + (y.risk || 0), 0), acct: t('bot.nAccts', { n: it.kids.length }) };
    }
    st.open2 ??= new Set();
    const shownItems = items.slice(0, st.shown);
    const rowHTML = (x, extra = '') => { const v = val(x); const wl = v > 0 ? 'tm-win' : v < 0 ? 'tm-loss' : ''; return `<tr data-mk="${esc(x.market)}" data-te="${x.entryT}" data-tx="${x.exitT}" class="tm-click ${wl} ${extra}"><td>${hhmm(x.exitT)}</td>
        ${multi ? `<td>${esc(x.acct || '')}</td>` : ''}${paperMode ? '' : `<td>${isNum(x.attempt) ? `#${x.attempt}` : '—'}</td>`}<td><b>${esc(code(x.market))}</b></td><td title="${esc(x.name || '')}">${esc(x.sid)}</td>
        <td><span class="tm-dir">${esc(t(x.side === 'long' ? 'bot.buy' : 'bot.sell'))}</span></td><td class="r">${px(x.entry)}</td><td class="r">${px(x.exit)}</td>
        <td class="r ${cls(paperMode ? x.pnlPct * 100 : x.pnl)}"><b>${paperMode ? ctx.pct(x.pnlPct) : signed(x.pnl)}</b></td>
        <td class="r">${!paperMode && isNum(x.risk) && x.risk > 0 ? (x.pnl / x.risk).toFixed(2) : '—'}</td><td class="tm-why">${esc(trReason(x.reason))}</td></tr>`; };
    const body = shownItems.map((it) => {
      if (!it.kids || it.kids.length < 2) return rowHTML(it.x);
      const open = st.open2.has(it.k);
      return rowHTML(it.x).replace(`<td>${esc(it.x.acct || '')}</td>`, `<td><button type="button" class="tm-grp" data-hgrp="${esc(it.k)}" aria-expanded="${open}">${open ? '▾' : '▸'} ${esc(it.x.acct)}</button></td>`)
        + (open ? it.kids.map((y) => rowHTML(y, 'tm-sub')).join('') : '');
    }).join('');
    const dayBar = st.hday ? `<div class="tm-hday">${esc(t('bot.calDay', { d: ctx.day(new Date(`${st.hday}T12:00:00`).getTime()) }))}<button type="button" class="tm-grp" data-hdayx>✕ ${esc(t('bot.calAll'))}</button></div>` : '';
    const F = one ? st.full[one] : null;
    const fullBar = one ? `<div class="tm-full">${F?.loading && !F.list?.length ? esc(t('bot.fullLoad')) : F?.err && !F.list?.length ? esc(t('bot.fullErr')) : F?.list?.length ? esc(t('bot.fullInfo', { n: Math.max(F.total || 0, rows.length), d: ctx.day(Math.min(...rows.map((x) => x.exitT)) * 1000) })) : ''}
      <button type="button" class="tm-grp" data-csv="${esc(one)}">⬇ ${esc(t('bot.csv'))}</button></div>` : '';
    return `${dayBar}${fullBar}${!paperMode && !st.hday ? calendarHTML(rows) : ''}<div class="tm-sum">${sum}${paperMode ? ` · ${t('bot.paperNote')}` : ''}</div>
      <table class="tm-t"><thead><tr><th>${t('bot.tmClosed')}</th>${!paperMode && (st.hacct || 'all') === 'all' ? `<th>${t('bot.acct')}</th>` : ''}${paperMode ? '' : `<th>${t('bot.challenge')}</th>`}<th>${t('bot.market')}</th><th>${t('bot.strat')}</th><th>${t('bot.side')}</th><th class="r">${t('bot.entry')}</th><th class="r">${t('bot.tmExit')}</th><th class="r">${t('bot.result')}</th><th class="r">R</th><th>${t('bot.why')}</th></tr></thead><tbody>
      ${body}</tbody></table>
      ${items.length > st.shown ? `<button type="button" class="tm-more" data-more>${t('bot.more', { n: Math.min(PAGE, items.length - st.shown), r: items.length - st.shown })}</button>` : ''}
      ${items.length <= st.shown && F?.more ? `<button type="button" class="tm-more" data-fullmore="${esc(one)}">${esc(t('bot.fullMore', { n: Math.max(0, (F.total || 0) - F.list.length) }))}</button>` : ''}`;
  }
  function aiTable() {
    const r = st.d?.accounts?.find((a) => a.refused)?.refused;
    if (!r) return `<p class="tm-empty">—</p>`;
    const head = `<div class="tm-sum">${t('bot.refused', { n: r.n, c: r.closed, v: signed(r.closedPnl), w: r.wins })}${r.closed ? ` · ${r.closedPnl <= 0 ? t('bot.aiRight') : t('bot.aiWrong')}` : ''}</div>`;
    if (!r.last?.length) return head;
    return `${head}<table class="tm-t"><thead><tr><th>${t('bot.date')}</th><th>${t('bot.market')}</th><th>${t('bot.strat')}</th><th>${t('bot.side')}</th><th class="r">${t('bot.entry')}</th><th class="r">${t('bot.tmProb')}</th><th class="r">${t('bot.result')}</th></tr></thead><tbody>
      ${[...r.last].reverse().map((x) => `<tr data-mk="${esc(x.market)}" class="tm-click"><td>${hhmm(x.entryT)}</td><td><b>${esc(code(x.market))}</b></td><td>${esc(x.sid)}</td><td>${side(x.side)}</td>
        <td class="r">${px(x.entry)}</td><td class="r">${x.p}%</td><td class="r ${cls(x.pnl)}">${signed(x.pnl)}${x.state === 'open' ? ' <em>*</em>' : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  /** Calls postés sur Discord (journal du bot, data.calls) : taux de réussite réel, en R, gagnants ET perdants. */
  function callsTab() {
    const list = st.d?.calls;
    if (!Array.isArray(list)) return `<p class="tm-empty">${esc(t('bot.callsWait'))}</p>`;
    if (!list.length) return `<p class="tm-empty">${esc(t('bot.callsNone'))}</p>`;
    const done = list.filter((c) => c.end), open = list.length - done.length;
    const wins = done.filter((c) => (c.r || 0) > 0).length, sumR = done.reduce((s2, c) => s2 + (c.r || 0), 0);
    const wr = done.length ? Math.round((wins / done.length) * 100) : 0;
    const rTxt = (r) => (isNum(r) ? `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)} R` : ND);
    const why = (c) => (!c.end ? `<em>${esc(t('bot.callsLive'))}</em>` : c.why === 'tp' ? '✅ TP' : c.why === 'sl' ? '🛑 SL' : `🔔 ${esc(t('bot.callsClosed'))}`);
    const kv = (k, v) => `<span class="tm-stat-i"><span class="tm-k">${esc(k)}</span> <b>${v}</b></span>`;
    const head = `<div class="tm-sum bx-calls-h">${kv(t('bot.callsN'), done.length)}${kv(t('bot.callsWr'), `<span class="${wr >= 50 ? 'up' : 'dn'}">${wr} %</span>`)}${kv(t('bot.callsSumR'), `<span class="${cls(sumR)}">${rTxt(sumR)}</span>`)}${kv(t('bot.callsAvgR'), `<span class="${cls(sumR)}">${rTxt(done.length ? sumR / done.length : 0)}</span>`)}${kv(t('bot.callsOpen'), open)}</div>
      <p class="bx-note">${esc(t('bot.callsNote'))}</p>`;
    return `${head}<table class="tm-t"><thead><tr><th>${t('bot.date')}</th><th>${t('bot.market')}</th><th>${t('bot.side')}</th><th class="r">${t('bot.entry')}</th><th class="r">SL</th><th class="r">TP</th><th class="r">${t('bot.callsExit')}</th><th>${t('bot.result')}</th><th class="r">R</th></tr></thead><tbody>
      ${[...list].sort((p2, q) => q.t - p2.t).map((c) => `<tr data-mk="${esc(c.market)}" class="tm-click"><td>${hhmm(c.t)}</td><td><b>${esc(code(c.market))}</b></td><td>${side(c.side)}</td>
        <td class="r">${px(c.entry)}</td><td class="r">${px(c.sl)}</td><td class="r">${px(c.tp)}</td><td class="r">${c.end ? px(c.exit) : ND}</td><td>${why(c)}</td><td class="r ${cls(c.r || 0)}">${c.end ? rTxt(c.r) : ND}</td></tr>`).join('')}</tbody></table>`;
  }
  function blotterHTML() {
    const body = st.tab === 'pos' ? posTable() : st.tab === 'ai' ? aiTable() : st.tab === 'strat' ? stratTable() : st.tab === 'cal' ? monthCalHTML() : st.tab === 'risk' ? bx.riskTab() : st.tab === 'fund' ? bx.fundedTab() : st.tab === 'cmp' ? bx.compareTab() : st.tab === 'alert' ? bx.alertsTab() : st.tab === 'mc' ? mcs.html() : st.tab === 'calls' ? callsTab() : histTable();
    if (st.tab === 'mc') queueMicrotask(() => mcs.mount(st.el?.querySelector('[data-mcs]')));
    return `${tabsHTML()}<div class="tm-scroll">${body}</div>`;
  }

  /* ---------- Tiroir des comptes ---------- */
  // Compte affiché : 'all' (tous) ou l'id d'un compte ; gardé d'une visite à l'autre
  const ACCT_KEY = 'marches:botAcct';
  if (st.acct === undefined) { try { st.acct = localStorage.getItem(ACCT_KEY) || 'all'; } catch { st.acct = 'all'; } }
  const groupOf = (a) => (a.firm === 'FTMO' ? 'FTMO' : /^Lucid/.test(a.firm || '') ? 'Lucid' : 'prop');
  // Tri des comptes (tiroir et cartes « tous les comptes ») : par prop firm ou par type de compte, gardé d'une visite à l'autre
  const SORT_KEY = 'marches:botAcctSort';
  const acctSort = () => (lsGet(SORT_KEY) === 'type' ? 'type' : 'firm');
  const firmOf = (a) => (/^Lucid/.test(a.firm || '') ? 'Lucid' : a.firm === 'MyFundedFutures' ? 'MFFU' : a.firm || '—');
  const typeOf = (a) => (['LLM', 'AI stocks'].includes(a.firm) ? 'ai' : a.tag === 'ultra' || /Ultra Prime/.test(a.label || '') ? 'ultra' : a.tag === 'top6' || a.tag === 'top10' ? 'top'
    : ['claude', 'extreme', 'selective'].includes(a.tag) || a.id === 'lucid1' || a.tag === 'oneday' || a.tag === 'prime26' || a.tag === 'prime27' || a.tag === 'blitz' || a.tag === 'vote' ? 'special' : a.tag === 'funded' || a.fundedOnly ? 'funded' : 'std');
  const TYPE_ORDER = ['ultra', 'std', 'top', 'special', 'funded', 'ai'];
  const FIRM_ORDER = ['FTMO', 'The5ers', 'Topstep', 'MFFU', 'Apex', 'Bulenox', 'Lucid', 'Alpha Futures', 'Tradeify'];
  function acctGroups() {
    const by = acctSort(), m = new Map();
    for (const a of st.d.accounts) { const k = by === 'type' ? typeOf(a) : firmOf(a); if (!m.has(k)) m.set(k, []); m.get(k).push(a); }
    const ord = by === 'type' ? TYPE_ORDER : FIRM_ORDER, rank = (k) => (ord.includes(k) ? ord.indexOf(k) : 99);
    // dans un groupe : par prop firm puis nom (par type), par type puis nom (par firme)
    for (const xs of m.values()) xs.sort((a, b) => (by === 'type' ? firmOf(a).localeCompare(firmOf(b)) : TYPE_ORDER.indexOf(typeOf(a)) - TYPE_ORDER.indexOf(typeOf(b))) || (a.label || '').localeCompare(b.label || ''));
    return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
      .map(([k, xs]) => [by === 'type' ? t(`bot.type_${k}`) : k, xs]);
  }
  function accountsHTML() {
    const accts = st.d.accounts;
    if (st.acct !== 'all' && st.acct !== 'perso' && !(st.acct === 'cx' && st.d.crypto) && !(st.acct === 'sol' && st.d.sol) && !(st.acct === 'axon' && st.axon) && !accts.some((a) => a.id === st.acct)) st.acct = 'all';
    const cur = st.acct === 'all' ? t('bot.allAccts') : st.acct === 'perso' ? t('bot.ppTitle') : st.acct === 'sol' ? t('bot.solTitle', { v: st.d.sol.start }) : st.acct === 'cx' ? t('bot.cxTitle', { v: st.d.crypto.start }) : st.acct === 'axon' ? t('bot.axonTitle') : (() => { const a = accts.find((x) => x.id === st.acct); return `${a.label}`; })();
    const n = accts.length + (st.d.portfolio ? 1 : 0) + (st.d.sol ? 1 : 0) + (st.d.crypto ? 1 : 0) + (st.axon ? 1 : 0);
    const barH = `<div class="tm-acct-bar"><button type="button" class="tm-acct-open" data-adrawer aria-haspopup="dialog">☰ ${esc(t('bot.accounts'))} <i>${n}</i></button><span class="tm-acct-cur">${esc(cur)}</span>${st.acct !== 'all' ? `<button type="button" class="tm-acct-all" data-acct="all">${esc(t('bot.allAccts'))}</button>` : ''}</div>`;
    const shown = st.acct === 'all' ? acctGroups().flatMap(([, xs]) => xs) : accts.filter((a) => a.id === st.acct);
    const cards = shown.map(accountHTML).join('') + (st.d.crypto && (st.acct === 'all' || st.acct === 'cx') ? cryptoHTML(st.d.crypto) : '') + (st.d.sol && (st.acct === 'all' || st.acct === 'sol') ? solHTML(st.d.sol) : '')
      + (st.axon && (st.acct === 'all' || st.acct === 'axon') ? axonHTML(st.axon) : '')
      + (st.d.portfolio && (st.acct === 'all' || st.acct === 'perso') ? portfolioHTML(st.d.portfolio) : '');
    return barH + (cards || `<p class="tm-empty">${t('bot.noAcct')}</p>`);
  }
  function drawerHTML() {
    let d = st.el.querySelector('#bot-drawer');
    if (!d) { d = document.createElement('div'); d.id = 'bot-drawer'; d.className = 'tm-drawer'; st.el.querySelector('#bot-body').appendChild(d); }
    d.hidden = !st.drawer;
    if (!st.drawer) { d.innerHTML = ''; return; }
    const row = (a) => {
      const ret = ((a.equity / a.capital) - 1) * 100;
      const prog = isNum(a.progress) && a.phase !== 'funded' ? Math.round(Math.min(1, Math.max(0, a.progress)) * 100) : null;
      const used = Math.round(Math.max(0, a.maxUsed || 0) * 100);
      const phase = a.phase === 'funded' ? t('bot.funded') : t('bot.attempt', { n: a.attempt });
      return `<button type="button" class="tm-drow${st.acct === a.id ? ' on' : ''}" data-acct="${esc(a.id)}" aria-pressed="${st.acct === a.id}">
        <span class="tm-drow-h">${firm(a)}<b>${esc(a.label)}</b><span class="tm-drow-v">${money(a.equity)} <i class="${cls(ret)}">${ctx.pct(ret)}</i></span></span>
        <span class="tm-drow-m">${esc(phase)}${prog !== null ? ` · ${t('bot.tmTarget', { p: a.targetPct })} ${prog} %` : ''} · ${t('bot.drawerMax')} ${used} %${a.open.length ? ` · ${a.open.length} pos` : ''}</span>
        ${prog !== null ? `<span class="tm-drow-bars">${bar(prog / 100, 'up')}${bar(used / 100, used > 60 ? 'dn' : used > 30 ? 'wn' : 'up')}</span>` : ''}
      </button>`;
    };
    const list = acctGroups().map(([title, xs]) => `<div class="tm-dgrp">${esc(title)} <i>${xs.length}</i></div>${xs.map(row).join('')}`).join('');
    const sortBar = `<div class="tm-dsort" role="group" aria-label="${esc(t('bot.sortBy'))}"><span>${esc(t('bot.sortBy'))}</span>${[['firm', t('bot.byFirm')], ['type', t('bot.byType')]]
      .map(([v, l]) => `<button type="button" data-dsort="${v}" aria-pressed="${acctSort() === v}">${esc(l)}</button>`).join('')}</div>`;
    const sol = st.d.sol ? (() => {
      const tot = st.d.sol.strategies.reduce((s, x) => s + (x.equity || 0), 0), r = (tot / (st.d.sol.start * st.d.sol.strategies.length) - 1) * 100;
      return `<div class="tm-dgrp">Solana</div><button type="button" class="tm-drow${st.acct === 'sol' ? ' on' : ''}" data-acct="sol" aria-pressed="${st.acct === 'sol'}"><span class="tm-drow-h"><span class="tm-firm tm-firm-sol">SOL</span><b>${esc(t('bot.solTitle', { v: st.d.sol.start }))}</b><span class="tm-drow-v">${tot.toFixed(2)} € <i class="${cls(r)}">${ctx.pct(r)}</i></span></span>
        <span class="tm-drow-m">${st.d.sol.strategies.map((x) => `${esc(x.sid)} ${(x.equity || 0).toFixed(2)} €${x.open ? ' ●' : ''}`).join(' · ')}</span></button>`;
    })() : '';
    const cx = st.d.crypto ? (() => {
      const c = st.d.crypto, r = (c.value / c.start - 1) * 100;
      return `<div class="tm-dgrp">Crypto</div><button type="button" class="tm-drow${st.acct === 'cx' ? ' on' : ''}" data-acct="cx" aria-pressed="${st.acct === 'cx'}"><span class="tm-drow-h"><span class="tm-firm tm-firm-sol">CX</span><b>${esc(t('bot.cxTitle', { v: c.start }))}</b><span class="tm-drow-v ${cls(r)}">${(Number(c.value) || 0).toFixed(2)} € · ${ctx.pct(r)}</span></span>
        <span class="tm-drow-m">${c.open.map((p) => `${esc(p.coin)} ${p.side === 'long' ? '▲' : '▼'}`).join(' · ') || esc(t('bot.cxNone'))}</span></button>`;
    })() : '';
    const axon = st.axon ? (() => {
      const tot = st.axon.strategies.reduce((s2, x) => s2 + x.equity, 0), r = (tot / (st.axon.start * st.axon.strategies.length) - 1) * 100;
      return `<div class="tm-dgrp">AXON</div><button type="button" class="tm-drow${st.acct === 'axon' ? ' on' : ''}" data-acct="axon" aria-pressed="${st.acct === 'axon'}"><span class="tm-drow-h"><span class="tm-firm tm-firm-axon">AXON</span><b>${esc(t('bot.axonTitle'))}</b><span class="tm-drow-v">${Math.round(tot).toLocaleString(ctx.locale())} $ <i class="${cls(r)}">${ctx.pct(r)}</i></span></span>
        <span class="tm-drow-m">${st.axon.strategies.map((x) => `${esc(x.name.split(' (')[0])} ${x.pos.length ? '●' : ''}`).join(' · ')}</span></button>`;
    })() : '';
    const perso = st.d.portfolio ? `<div class="tm-dgrp">${esc(t('bot.ppTitle'))}</div><button type="button" class="tm-drow${st.acct === 'perso' ? ' on' : ''}" data-acct="perso"><span class="tm-drow-h"><span class="tm-firm tm-firm-perso">PERSO</span><b>${esc(t('bot.ppTitle'))}</b></span></button>` : '';
    d.innerHTML = `<div class="tm-drawer-bg" data-dclose></div>
      <div class="tm-drawer-panel" role="dialog" aria-modal="true" aria-label="${esc(t('bot.accounts'))}">
        <div class="tm-drawer-h"><b>${esc(t('bot.accounts'))}</b><button type="button" class="tm-drawer-x" data-dclose aria-label="${esc(t('bot.acctsClose'))}">✕</button></div>
        <button type="button" class="tm-drow tm-drow-all${st.acct === 'all' ? ' on' : ''}" data-acct="all" aria-pressed="${st.acct === 'all'}"><span class="tm-drow-h"><b>${esc(t('bot.allAccts'))}</b><span class="tm-drow-v">${st.d.accounts.length + (st.d.portfolio ? 1 : 0) + (st.d.crypto ? 1 : 0) + (st.d.sol ? 1 : 0) + (st.axon ? 1 : 0)}</span></span></button>
        ${sortBar}${axon}${list}${cx}${sol}${perso}
      </div>`;
  }

  /* ---------- Rendu ---------- */
  function fill() {
    const el = st.el;
    if (!el?.isConnected) return;
    if (!st.d) {
      el.querySelector('#bot-body').innerHTML = `<p class="tm-empty">${st.err ? t('bot.na') : st.at ? t('bot.never') : t('loading')}</p>`;
      return;
    }
    if (!st.market || !st.d.markets.some((m) => m.id === st.market)) st.market = (allOpen()[0]?.p.market) || st.d.markets[0]?.id;
    const body = el.querySelector('#bot-body');
    if (!body.querySelector('#bot-chart')) {
      body.innerHTML = `<div class="tm-grid">
        <div class="tm-status" id="bot-status"></div>
        <section class="tm-panel tm-todayp" id="bot-today"></section>
        <aside class="tm-panel tm-watch" id="bot-watch"></aside>
        <section class="tm-panel tm-main"><div id="bot-cbar"></div><div id="bot-chart" class="tm-chart"></div>
          <div class="tm-fut" id="bot-fut" hidden></div><div class="tm-legend" id="bot-legend">${t('bot.legend')}</div></section>
        <aside class="tm-side" id="bot-accts"></aside>
        <section class="tm-panel tm-blot" id="bot-blot"></section>
        <div class="tm-foot">${t('bot.disclosure')}${st.d.adapt ? ` · ${esc(trAdapt(st.d.adapt))}` : ''}</div>
      </div>`;
    }
    body.querySelector('#bot-status').innerHTML = statusHTML();
    body.querySelector('#bot-today').innerHTML = todayHTML();
    body.querySelector('#bot-watch').innerHTML = watchHTML();
    body.querySelector('#bot-cbar').innerHTML = chartBarHTML();
    body.querySelector('#bot-accts').innerHTML = accountsHTML();
    drawerHTML();
    const sc = body.querySelector('.tm-scroll')?.scrollTop || 0; // garder la position dans le tableau
    body.querySelector('#bot-blot').innerHTML = blotterHTML();
    const scroller = body.querySelector('.tm-scroll'); if (scroller) scroller.scrollTop = sc;
    drawCurves(body);
    drawChart();
  }

  function tick() {
    if (!st.el?.isConnected || document.hidden) return;
    load(fill);
  }

  function render(el) {
    st.el = el;
    el.innerHTML = `<div class="tm" id="bot-body"></div>`;
    st.chart = null;
    fill();
    el.onclick = (e) => {
      if (e.target.closest('[data-pine]')) { openPine(); return; }
      if (e.target.closest('[data-jumphist]')) {
        needArchive();
        st.tab = 'hist'; st.shown = PAGE;
        el.querySelector('#bot-blot').innerHTML = blotterHTML(); drawChart();
        el.querySelector('#bot-blot')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const ah = e.target.closest('[data-accthist]');
      if (ah) {
        needArchive();
        st.tab = 'hist'; st.hacct = ah.dataset.accthist; st.hday = null; st.shown = PAGE;
        el.querySelector('#bot-blot').innerHTML = blotterHTML(); drawChart();
        el.querySelector('#bot-blot')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const mo = e.target.closest('[data-mcopen]'); // carte d'un compte → sa simulation dans l'onglet Monte Carlo
      if (mo) {
        st.tab = 'mc'; mcs.open(mo.dataset.mcopen);
        el.querySelector('#bot-blot').innerHTML = blotterHTML();
        el.querySelector('#bot-blot')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const cv = e.target.closest('[data-csv]');
      if (cv) { exportCsv(cv.dataset.csv, histRows()); return; }
      const fm = e.target.closest('[data-fullmore]');
      if (fm) { needFull(fm.dataset.fullmore, true); return; }
      const hc = e.target.closest('[data-hacct]');
      if (hc) { st.hacct = hc.dataset.hacct; st.shown = PAGE; el.querySelector('#bot-blot').innerHTML = blotterHTML(); drawChart(); return; }
      if (e.target.closest('[data-adrawer]')) { st.drawer = true; drawerHTML(); st.el.querySelector('.tm-drawer-x')?.focus(); return; }
      const ds = e.target.closest('[data-dsort]');
      if (ds) { lsSet(SORT_KEY, ds.dataset.dsort); drawerHTML(); st.el.querySelector('#bot-accts').innerHTML = accountsHTML(); return; }
      if (e.target.closest('[data-dclose]')) { st.drawer = false; drawerHTML(); st.el.querySelector('[data-adrawer]')?.focus(); return; }
      const ac = e.target.closest('[data-acct]');
      if (ac) {
        st.acct = ac.dataset.acct; st.drawer = false; tvLink();
        if (st.acct === 'all' || st.d?.accounts?.some((a) => a.id === st.acct)) { st.hacct = st.acct; st.shown = PAGE; el.querySelector('#bot-blot').innerHTML = blotterHTML(); }
        try { localStorage.setItem(ACCT_KEY, st.acct); } catch { /* stockage indisponible */ }
        el.querySelector('#bot-accts').innerHTML = accountsHTML();
        drawerHTML(); drawCurves(el.querySelector('#bot-body'));
        el.querySelector('#bot-accts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const ccm = e.target.closest('[data-cmp]');
      if (ccm) { st.cmp ??= new Set((st.d?.accounts || []).map((a) => a.id)); const id = ccm.dataset.cmp; if (st.cmp.has(id)) st.cmp.delete(id); else st.cmp.add(id); el.querySelector('#bot-blot').innerHTML = blotterHTML(); return; }
      const cmd = e.target.closest('[data-cmpd]');
      if (cmd) { st.cmpDays = Number(cmd.dataset.cmpd); el.querySelector('#bot-blot').innerHTML = blotterHTML(); return; }
      const alk = e.target.closest('[data-alert]');
      if (alk) { bx.setPref(alk.dataset.alert, alk.checked); return; }
      const ala = e.target.closest('[data-alert-acct]');
      if (ala) { bx.setPref(null, ala.checked, ala.dataset.alertAcct); return; }
      const cm = e.target.closest('[data-calm]');
      if (cm) { const c = st.calM; const d = new Date(c.y, c.m + Number(cm.dataset.calm), 1); st.calM = { y: d.getFullYear(), m: d.getMonth() }; el.querySelector('#bot-blot').innerHTML = blotterHTML(); return; }
      const cd = e.target.closest('[data-cday]');
      if (cd) { st.hday = cd.dataset.cday; st.tab = 'hist'; st.shown = PAGE; el.querySelector('#bot-blot').innerHTML = blotterHTML(); drawChart(); return; }
      if (e.target.closest('[data-hdayx]')) { st.hday = null; st.tab = 'cal'; el.querySelector('#bot-blot').innerHTML = blotterHTML(); return; }
      const hg = e.target.closest('[data-hgrp]');
      if (hg) { e.stopPropagation(); st.open2 ??= new Set(); if (st.open2.has(hg.dataset.hgrp)) st.open2.delete(hg.dataset.hgrp); else st.open2.add(hg.dataset.hgrp); el.querySelector('#bot-blot').innerHTML = blotterHTML(); return; }
      if (e.target.closest('[data-bshare]')) { shareImage(); return; }
      if (e.target.closest('[data-bflex]')) { flexCard(); return; }
      if (e.target.closest('[data-bnotif]')) { toggleNotif(); return; }
      if (e.target.closest('[data-btv]')) { toggleTV(); return; }
      const bz = e.target.closest('[data-bz]');
      if (bz) { st.zmode = bz.dataset.bz; try { localStorage.setItem(ZONES_KEY, st.zmode); } catch { /* stockage indisponible */ } el.querySelector('#bot-cbar').innerHTML = chartBarHTML(); drawChart(); return; }
      if (e.target.closest('[data-bfs]')) {
        const box = el.querySelector('.tm-main');
        if (document.fullscreenElement) document.exitFullscreen?.();
        else if (box?.requestFullscreen) box.requestFullscreen().catch(() => box.classList.toggle('tm-max'));
        else box?.classList.toggle('tm-max'); // iPhone : pas de plein écran pour un élément, panneau agrandi à la place
        return;
      }
      const b = e.target.closest('[data-bmk],[data-btf],[data-bsrc],[data-mk],[data-tab2],[data-more]');
      if (!b) return;
      if (b.dataset.tab2) {
        st.tab = b.dataset.tab2; st.shown = PAGE;
        if (st.tab === 'hist' || st.tab === 'strat' || st.tab === 'cal' || st.tab === 'cmp' || st.tab === 'fund') needArchive();
        if (st.tab !== 'hist') st.hday = null;
        el.querySelector('#bot-blot').innerHTML = blotterHTML();
        drawChart();
        return;
      }
      if (b.hasAttribute('data-more')) { st.shown += PAGE; el.querySelector('#bot-blot').innerHTML = blotterHTML(); return; }
      if (b.dataset.bmk) st.market = b.dataset.bmk;
      else if (b.dataset.btf) st.tf = b.dataset.btf;
      else if (b.dataset.bsrc) { st.src = b.dataset.bsrc; try { localStorage.setItem(SRC_KEY, st.src); } catch { /* stockage indisponible */ } }
      else if (b.dataset.mk) {
        st.market = b.dataset.mk;
        if (b.dataset.te) {
          // Trade de l'historique : unité de temps qui couvre sa date (Yahoo : 5 j en 5 min, 1 mois en 15 min, 3 mois en 1 h)
          const te = Number(b.dataset.te), tx = Number(b.dataset.tx);
          const age = (Date.now() / 1000 - te) / 86400;
          st.tf = age < 1.8 && tx - te < 8 * 3600 ? '1m' : age < 4 && tx - te < 86400 ? '5m' : age < 28 ? '15m' : age < 85 ? '1h' : '1d';
          st.focus = { entryT: te, exitT: tx };
          st.src = 'bot';
        }
        else if (b.dataset.pe) { st.focus = { entryT: Number(b.dataset.pe), exitT: null }; st.src = 'bot'; }
        el.querySelector('#bot-chart')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      st.chart?.chart?.remove(); st.chart = null;
      fill();
    };
    // sections « Trades du compte » ouvertes : gardées d'un rafraîchissement à l'autre
    if (!el.dataset.atrOn) {
      el.dataset.atrOn = '1';
      el.addEventListener('toggle', (e) => {
        const d = e.target.closest?.('[data-atr]'); if (!d) return;
        st.atr ??= new Set(st.acct !== 'all' ? [st.acct] : []);
        if (d.open) st.atr.add(d.dataset.atr); else st.atr.delete(d.dataset.atr);
      }, true);
    }
    el.onkeydown = (e) => { if (e.key === 'Escape' && st.drawer) { st.drawer = false; drawerHTML(); } };
    load(fill);
    clearInterval(st.timer);
    let n = 0;
    st.timer = setInterval(() => {
      if (!st.el?.isConnected) { clearInterval(st.timer); st.timer = null; return; }
      n++;
      tick();
      if ((n * LIVE_MS) % CANDLE_MS === 0) drawChart();
    }, LIVE_MS);
  }

  return { render, load };
}
