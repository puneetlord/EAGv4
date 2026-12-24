"use strict";

/* ---------- data access (shared helpers such as yf, groupCompanies and baseOf live in market.js) ---------- */
async function resolveListed(input) {
  const q = input.trim().replace(/^(NSE|BSE)\s*:\s*/i, "");
  const cands = [];
  const add = (symbol, name) => { if (!cands.some((c) => c.symbol === symbol)) cands.push({ symbol, name: name || symbol }); };

  const j = await yf(`/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=25&newsCount=0&lang=en-IN&region=IN`);
  for (const x of j.quotes || []) {
    if (isIndian(x.symbol) && (!x.quoteType || x.quoteType === "EQUITY")) add(x.symbol, x.longname || x.shortname);
  }

  // a bare NSE ticker (TCS, M&M) or BSE code (500325): probe the symbol directly
  if (!cands.length && /^[A-Za-z0-9&\-.]{1,25}$/.test(q)) {
    const up = q.toUpperCase();
    const syms = isIndian(up) ? [up] : /^\d{5,6}$/.test(up) ? [up + ".BO"] : [up + ".NS", up + ".BO"];
    for (const sym of syms) {
      try {
        const c = await yf(`/v8/finance/chart/${encodeURIComponent(sym)}?range=5d&interval=1d`);
        const m = c.chart && c.chart.result && c.chart.result[0] && c.chart.result[0].meta;
        const ok = m && (exOf(sym) === "NSE" ? m.exchangeName === "NSI" : /^(BSE|BOM)$/i.test(m.exchangeName || ""));
        if (ok) add(sym, m.longName || m.shortName);
      } catch (e) { /* not listed under this symbol */ }
    }
  }
  if (!cands.length) throw new NotListed();
  return groupCompanies(cands);
}

/* Find (and sanity-check) the listing on the other exchange. Returns its symbol or null.
   The check compares last closes: one company trades at nearly the same price on both exchanges. */
async function findCounterpart(group, have, load) {
  const other = have === "NSE" ? "BSE" : "NSE";
  let sym = group.listings[other];
  if (!sym) {
    const b = baseOf(group.listings[have]);
    if (have === "NSE") sym = b + ".BO"; else if (!/^\d+$/.test(b)) sym = b + ".NS";
  }
  if (!sym) return null;
  try {
    const d = await load(sym), base = await load(group.listings[have]);
    if (other === "NSE" && d.meta.exchangeName !== "NSI") return null;
    const ratio = d.rows[d.rows.length - 1].c / base.rows[base.rows.length - 1].c;
    return ratio > 0.8 && ratio < 1.25 ? sym : null;
  } catch (e) { return null; }
}

async function loadCandles(symbol) {
  const j = await yf(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`);
  const r = j.chart && j.chart.result && j.chart.result[0];
  if (!r || !r.timestamp) throw new Error("No price history returned for " + symbol);
  const q = r.indicators.quote[0];
  const rows = [];
  r.timestamp.forEach((t, i) => {
    if (q.close[i] == null || q.high[i] == null || q.low[i] == null || q.open[i] == null) return;
    rows.push({ t: t * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 });
  });
  if (rows.length < 30) throw new Error("Not enough price history to compute indicators for " + symbol);
  return { rows, meta: r.meta };
}

/* ---------- indicators ---------- */
const smaS = (a, n) => { const o = Array(a.length).fill(null); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };
const emaS = (a, n) => {
  const k = 2 / (n + 1), o = Array(a.length).fill(null); let p = null, cnt = 0, sum = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]; if (x == null) continue;
    if (p == null) { cnt++; sum += x; if (cnt === n) { p = sum / n; o[i] = p; } }
    else { p = x * k + p * (1 - k); o[i] = p; }
  }
  return o;
};
function rsiS(c, n = 14) {
  const o = Array(c.length).fill(null); if (c.length <= n) return o;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; }
  g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
    o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return o;
}
function bollS(c, n = 20, m = 2) {
  const mid = smaS(c, n), up = Array(c.length).fill(null), lo = Array(c.length).fill(null);
  for (let i = n - 1; i < c.length; i++) {
    let v = 0; for (let j = i - n + 1; j <= i; j++) v += (c[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / n); up[i] = mid[i] + m * sd; lo[i] = mid[i] - m * sd;
  }
  return { mid, up, lo };
}
function atrS(rows, n = 14) {
  const o = Array(rows.length).fill(null); if (rows.length <= n) return o;
  const tr = rows.map((r, i) => i === 0 ? r.h - r.l : Math.max(r.h - r.l, Math.abs(r.h - rows[i - 1].c), Math.abs(r.l - rows[i - 1].c)));
  let a = 0; for (let i = 1; i <= n; i++) a += tr[i]; a /= n; o[n] = a;
  for (let i = n + 1; i < rows.length; i++) { a = (a * (n - 1) + tr[i]) / n; o[i] = a; }
  return o;
}
function stochK(rows, n = 14) {
  return rows.map((r, i) => {
    if (i < n - 1) return null;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, rows[j].h); lo = Math.min(lo, rows[j].l); }
    return hi === lo ? 50 : ((r.c - lo) / (hi - lo)) * 100;
  });
}
function adx(rows, n = 14) {
  if (rows.length < n * 2 + 1) return null;
  const tr = [], pdm = [], mdm = [];
  for (let i = 1; i < rows.length; i++) {
    const up = rows[i].h - rows[i - 1].h, dn = rows[i - 1].l - rows[i].l;
    pdm.push(up > dn && up > 0 ? up : 0); mdm.push(dn > up && dn > 0 ? dn : 0);
    tr.push(Math.max(rows[i].h - rows[i].l, Math.abs(rows[i].h - rows[i - 1].c), Math.abs(rows[i].l - rows[i - 1].c)));
  }
  let sTR = tr.slice(0, n).reduce((a, b) => a + b, 0), sP = pdm.slice(0, n).reduce((a, b) => a + b, 0), sM = mdm.slice(0, n).reduce((a, b) => a + b, 0);
  const dxs = []; let pdi = 0, mdi = 0;
  for (let i = n; i <= tr.length; i++) {
    if (i > n) { sTR = sTR - sTR / n + tr[i - 1]; sP = sP - sP / n + pdm[i - 1]; sM = sM - sM / n + mdm[i - 1]; }
    pdi = (100 * sP) / sTR; mdi = (100 * sM) / sTR;
    dxs.push(pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi));
  }
  let a = dxs.slice(0, n).reduce((x, y) => x + y, 0) / n;
  for (let i = n; i < dxs.length; i++) a = (a * (n - 1) + dxs[i]) / n;
  return { adx: a, pdi, mdi };
}

function compute(rows) {
  const c = rows.map((r) => r.c), last = c.length - 1;
  const ema12 = emaS(c, 12), ema26 = emaS(c, 26);
  const macd = c.map((_, i) => ema12[i] != null && ema26[i] != null ? ema12[i] - ema26[i] : null);
  const sig = emaS(macd, 9);
  const bb = bollS(c);
  return {
    c, sma20: smaS(c, 20), sma50: smaS(c, 50), sma200: smaS(c, 200), ema12, ema26,
    macd, sig, bb, rsi: rsiS(c), atr: atrS(rows), stoch: stochK(rows), adx: adx(rows), last
  };
}

/* ---------- formatting ---------- */
const inr = (x, d = 2) => x == null ? "n/a" : "₹" + x.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const num = (x, d = 2) => x == null ? "n/a" : x.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, d = 2) => x == null ? "n/a" : (x >= 0 ? "+" : "") + x.toFixed(d) + "%";
const vol = (x) => x >= 1e7 ? (x / 1e7).toFixed(2) + " Cr" : x >= 1e5 ? (x / 1e5).toFixed(2) + " L" : Math.round(x).toLocaleString("en-IN");
const cls = (x) => x > 0 ? "up" : x < 0 ? "down" : "flat";

/* ---------- metric groups + signals ---------- */
const B = ["Bullish", "up", 1], R = ["Bearish", "down", -1], N = ["Neutral", "flat", 0];

function buildGroups(rows, I) {
  const L = I.last, c = I.c, px = c[L];
  const v = (a) => a[L];
  const ret = (d) => L - d >= 0 ? (px / c[L - d] - 1) * 100 : null;
  const yr = rows.slice(-252), hi52 = Math.max(...yr.map((r) => r.h)), lo52 = Math.min(...yr.map((r) => r.l));
  const rec = rows.slice(-60), sup = Math.min(...rec.map((r) => r.l)), res = Math.max(...rec.map((r) => r.h));
  const avgVol20 = rows.slice(-20).reduce((a, r) => a + r.v, 0) / Math.min(20, rows.length);
  const avgVol50 = rows.slice(-50).reduce((a, r) => a + r.v, 0) / Math.min(50, rows.length);
  const dr = []; for (let i = Math.max(1, L - 59); i <= L; i++) dr.push(Math.log(c[i] / c[i - 1]));
  const mean = dr.reduce((a, b) => a + b, 0) / dr.length;
  const volAnn = Math.sqrt(dr.reduce((a, b) => a + (b - mean) ** 2, 0) / dr.length) * Math.sqrt(252) * 100;
  const bw = v(I.bb.up) != null ? ((v(I.bb.up) - v(I.bb.lo)) / v(I.bb.mid)) * 100 : null;
  const pb = v(I.bb.up) != null ? (px - v(I.bb.lo)) / (v(I.bb.up) - v(I.bb.lo)) : null;
  const rsi = v(I.rsi), st = v(I.stoch), macd = v(I.macd), sg = v(I.sig);
  const s50 = v(I.sma50), s200 = v(I.sma200);
  const cross = (() => { // most recent 50/200 crossover within last 60 sessions
    for (let i = L; i > Math.max(L - 60, 1); i--) {
      const a = I.sma50[i], b = I.sma200[i], pa = I.sma50[i - 1], pb2 = I.sma200[i - 1];
      if ([a, b, pa, pb2].some((x) => x == null)) return null;
      if (pa <= pb2 && a > b) return "Golden cross " + (L - i) + "d ago";
      if (pa >= pb2 && a < b) return "Death cross " + (L - i) + "d ago";
    }
    return null;
  })();
  const volRatio = avgVol50 ? avgVol20 / avgVol50 : null;

  const sma = (name, val) => ({ k: name, v: inr(val), s: val == null ? null : px > val ? B : R });
  const A = I.adx;
  return [
    { title: "Price and range", rows: [
      { k: "Last close", v: inr(px) },
      { k: "52-week high", v: inr(hi52), s: px >= hi52 * 0.97 ? B : null },
      { k: "52-week low", v: inr(lo52), s: px <= lo52 * 1.03 ? R : null },
      { k: "Position in 52-week range", v: num(((px - lo52) / (hi52 - lo52)) * 100, 0) + "%", s: (px - lo52) / (hi52 - lo52) > 0.66 ? B : (px - lo52) / (hi52 - lo52) < 0.33 ? R : N },
      { k: "Support (60-day low)", v: inr(sup) },
      { k: "Resistance (60-day high)", v: inr(res) }
    ]},
    { title: "Trend", rows: [
      sma("SMA 20", v(I.sma20)), sma("SMA 50", s50), sma("SMA 200", s200),
      { k: "EMA 12 vs EMA 26", v: inr(v(I.ema12)) + " / " + inr(v(I.ema26)), s: v(I.ema12) > v(I.ema26) ? B : R },
      { k: "50-day vs 200-day average", v: cross || (s50 != null && s200 != null ? (s50 > s200 ? "50-day above" : "50-day below") : "n/a"), s: s50 == null || s200 == null ? null : s50 > s200 ? B : R },
      { k: "ADX 14 (trend strength)", v: A ? num(A.adx, 1) : "n/a", s: A ? (A.adx < 20 ? N : A.pdi > A.mdi ? B : R) : null }
    ]},
    { title: "Momentum", rows: [
      { k: "RSI 14", v: num(rsi, 1), s: rsi == null ? null : rsi > 70 ? ["Overbought", "down", -1] : rsi < 30 ? ["Oversold", "up", 1] : rsi >= 50 ? B : R },
      { k: "MACD (12, 26, 9)", v: num(macd, 2) + " / " + num(sg, 2), s: macd == null || sg == null ? null : macd > sg ? B : R },
      { k: "MACD histogram", v: macd == null || sg == null ? "n/a" : num(macd - sg, 2) },
      { k: "Stochastic %K 14", v: num(st, 1), s: st == null ? null : st > 80 ? ["Overbought", "down", -1] : st < 20 ? ["Oversold", "up", 1] : st >= 50 ? B : R },
      { k: "Rate of change, 10 days", v: pct(ret(10)), s: ret(10) == null ? null : ret(10) > 0 ? B : R }
    ]},
    { title: "Volatility", rows: [
      { k: "Bollinger %B (20, 2)", v: pb == null ? "n/a" : num(pb, 2), s: pb == null ? null : pb > 1 ? ["Above band", "down", -1] : pb < 0 ? ["Below band", "up", 1] : N },
      { k: "Bollinger band width", v: bw == null ? "n/a" : num(bw, 1) + "%" },
      { k: "ATR 14", v: inr(v(I.atr)) + " (" + num((v(I.atr) / px) * 100, 1) + "%)" },
      { k: "Annualised volatility (60-day)", v: num(volAnn, 1) + "%" }
    ]},
    { title: "Volume", rows: [
      { k: "Last session volume", v: vol(rows[L].v) },
      { k: "20-day average volume", v: vol(avgVol20) },
      { k: "50-day average volume", v: vol(avgVol50) },
      { k: "20-day vs 50-day volume", v: volRatio == null ? "n/a" : num(volRatio, 2) + "x", s: volRatio == null ? null : volRatio > 1.2 ? ["Rising", "up", 0] : volRatio < 0.8 ? ["Fading", "flat", 0] : null }
    ]},
    { title: "Returns", rows: [
      ["1 week", 5], ["1 month", 21], ["3 months", 63], ["6 months", 126], ["1 year", 252]
    ].map(([k, d]) => ({ k, g: "Returns", v: pct(ret(d)), tone: ret(d) == null ? "" : cls(ret(d)) })) }
  ];
}

function verdictOf(groups) {
  let score = 0, n = 0;
  groups.forEach((g) => g.rows.forEach((r) => { if (r.s && r.s[2] !== 0) { score += r.s[2]; n++; } else if (r.s) n++; }));
  const ratio = n ? score / n : 0; // -1..1
  const label = ratio > 0.35 ? "Bullish" : ratio > 0.1 ? "Mildly bullish" : ratio < -0.35 ? "Bearish" : ratio < -0.1 ? "Mildly bearish" : "Neutral";
  const tone = ratio > 0.1 ? "up" : ratio < -0.1 ? "down" : "flat";
  const bull = groups.flatMap((g) => g.rows).filter((r) => r.s && r.s[2] === 1).length;
  const bear = groups.flatMap((g) => g.rows).filter((r) => r.s && r.s[2] === -1).length;
  return { label, tone, pos: ((ratio + 1) / 2) * 100, bull, bear };
}

/* ---------- chart ---------- */
let STATE = null;
function drawChart(hoverIdx) {
  const { rows, I } = STATE, canvas = document.getElementById("chart");
  const dpr = window.devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext("2d"); g.scale(dpr, dpr); g.clearRect(0, 0, W, H);
  const css = getComputedStyle(document.documentElement), col = (n) => css.getPropertyValue(n).trim();
  const n = Math.min(STATE.range, rows.length), s = rows.length - n, m = n;
  const sl = (a) => a.slice(s);
  const padL = 6, padR = 62, plotW = W - padL - padR;
  const X = (i) => padL + ((i + 0.5) / m) * plotW;
  const pTop = 8, pBot = H * 0.60, vTop = H * 0.63, vBot = H * 0.77, rTop = H * 0.81, rBot = H - 22;

  const close = sl(I.c), u = sl(I.bb.up), lo = sl(I.bb.lo), s50 = sl(I.sma50), s200 = sl(I.sma200);
  const all = [...close, ...u.filter((x) => x != null), ...lo.filter((x) => x != null)];
  let mn = Math.min(...all), mx = Math.max(...all); const pad = (mx - mn) * 0.05; mn -= pad; mx += pad;
  const Y = (p) => pBot - ((p - mn) / (mx - mn)) * (pBot - pTop);

  g.font = "11.5px " + getComputedStyle(document.body).fontFamily; g.textBaseline = "middle";
  const grid = col("--line"), muted = col("--muted"), ink = col("--ink");
  // price grid and labels
  for (let k = 0; k <= 4; k++) {
    const p = mn + ((mx - mn) * k) / 4, y = Y(p);
    g.strokeStyle = grid; g.lineWidth = 1; g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
    g.fillStyle = muted; g.textAlign = "left"; g.fillText(num(p, 0), W - padR + 6, y);
  }
  // bollinger band
  g.beginPath(); let started = false;
  for (let i = 0; i < m; i++) if (u[i] != null) { started ? g.lineTo(X(i), Y(u[i])) : g.moveTo(X(i), Y(u[i])); started = true; }
  for (let i = m - 1; i >= 0; i--) if (lo[i] != null) g.lineTo(X(i), Y(lo[i]));
  g.closePath(); g.fillStyle = col("--accent"); g.globalAlpha = 0.12; g.fill(); g.globalAlpha = 1;

  const path = (arr, Yf, color, w) => {
    g.beginPath(); let st = false;
    arr.forEach((val, i) => { if (val == null) { st = false; return; } st ? g.lineTo(X(i), Yf(val)) : g.moveTo(X(i), Yf(val)); st = true; });
    g.strokeStyle = color; g.lineWidth = w; g.lineJoin = "round"; g.stroke();
  };
  path(s200, Y, col("--accent"), 1.6); path(s50, Y, col("--nse"), 1.6); path(close, Y, ink, 1.8);

  // volume
  const vs = sl(rows).map((r) => r.v), vmax = Math.max(...vs) || 1, bw = Math.max(1, plotW / m - 1);
  sl(rows).forEach((r, i) => {
    g.fillStyle = r.c >= r.o ? col("--up") : col("--down"); g.globalAlpha = 0.55;
    const h = (r.v / vmax) * (vBot - vTop); g.fillRect(X(i) - bw / 2, vBot - h, bw, h);
  });
  g.globalAlpha = 1; g.fillStyle = muted; g.textAlign = "left"; g.fillText("Volume", padL + 2, vTop + 6);

  // RSI
  const rs = sl(I.rsi), RY = (v) => rBot - (v / 100) * (rBot - rTop);
  [30, 70].forEach((lv) => {
    g.setLineDash([4, 4]); g.strokeStyle = grid; g.beginPath(); g.moveTo(padL, RY(lv)); g.lineTo(W - padR, RY(lv)); g.stroke(); g.setLineDash([]);
    g.fillStyle = muted; g.textAlign = "left"; g.fillText(String(lv), W - padR + 6, RY(lv));
  });
  path(rs, RY, col("--accent"), 1.5); g.fillStyle = muted; g.textAlign = "left"; g.fillText("RSI 14", padL + 2, rTop + 6);

  // date axis
  g.textAlign = "center"; g.fillStyle = muted;
  for (let k = 0; k < 6; k++) {
    const i = Math.round(((m - 1) * k) / 5), d = new Date(sl(rows)[i].t);
    g.fillText(d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), Math.min(Math.max(X(i), 24), W - padR - 14), H - 8);
  }
  // the day the detective is investigating
  const pin = STATE.caseDay == null ? -1 : STATE.caseDay - s;
  if (pin >= 0) {
    g.strokeStyle = col("--accent"); g.lineWidth = 1.5; g.beginPath(); g.moveTo(X(pin), pTop); g.lineTo(X(pin), rBot); g.stroke();
    g.fillStyle = col("--accent"); g.beginPath(); g.arc(X(pin), Y(close[pin]), 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = col("--panel"); g.lineWidth = 2; g.stroke();
  }
  // crosshair
  if (hoverIdx != null && hoverIdx >= 0 && hoverIdx < m) {
    g.strokeStyle = muted; g.lineWidth = 1; g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(X(hoverIdx), pTop); g.lineTo(X(hoverIdx), rBot); g.stroke(); g.setLineDash([]);
    g.fillStyle = ink; g.beginPath(); g.arc(X(hoverIdx), Y(close[hoverIdx]), 3.5, 0, Math.PI * 2); g.fill();
  }
  STATE.geom = { padL, plotW, m, s };
}

function wireChart() {
  const canvas = document.getElementById("chart"), tip = document.getElementById("tip");
  const dayAt = (e) => { // index within the visible range, or -1
    const { padL, plotW, m } = STATE.geom, i = Math.floor(((e.clientX - canvas.getBoundingClientRect().left - padL) / plotW) * m);
    return i >= 0 && i < m ? i : -1;
  };
  canvas.onclick = (e) => { const i = STATE ? dayAt(e) : -1; if (i >= 0) DetectiveCard.open(STATE.geom.s + i); };
  canvas.onmousemove = (e) => {
    if (!STATE) return;
    const { m, s } = STATE.geom, i = dayAt(e);
    if (i < 0) { tip.hidden = true; return; }
    const r = STATE.rows[s + i], rsi = STATE.I.rsi[s + i], prev = STATE.rows[s + i - 1];
    drawChart(i);
    tip.hidden = false;
    tip.innerHTML = "";
    const lines = [new Date(r.t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
      "Close " + inr(r.c) + (prev ? " (" + pct((r.c / prev.c - 1) * 100) + ")" : ""),
      "High " + inr(r.h) + "  Low " + inr(r.l), "Volume " + vol(r.v), "RSI " + num(rsi, 1)];
    lines.forEach((t) => { const d = document.createElement("div"); d.textContent = t; tip.appendChild(d); });
    const wrap = canvas.parentElement.getBoundingClientRect();
    let x = e.clientX - wrap.left + 14; if (x > wrap.width - 190) x = e.clientX - wrap.left - 190;
    tip.style.left = x + "px"; tip.style.top = Math.max(40, e.clientY - wrap.top - 20) + "px";
  };
  canvas.onmouseleave = () => { tip.hidden = true; if (STATE) drawChart(null); };
  document.getElementById("ranges").onclick = (e) => {
    const b = e.target.closest("button"); if (!b || !STATE) return;
    document.querySelectorAll("#ranges button").forEach((x) => x.classList.toggle("on", x === b));
    STATE.range = +b.dataset.n; drawChart(null); DetectiveCard.suggest();
  };
  window.addEventListener("resize", () => STATE && drawChart(null));
}

/* ---------- render ---------- */
const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text != null) e.textContent = text; return e; };

let CUR = null; // the company currently shown: { group, groups, cache, ex, checked }

function showError(msg) { const e = $("error"); e.textContent = msg; e.hidden = false; $("view").hidden = true; $("alts").hidden = true; $("loading").hidden = true; }

function renderListing(group, ex, data) {
  const { rows, meta } = data, I = compute(rows), L = rows.length - 1;
  STATE = { rows, I, range: STATE ? STATE.range : 252 };
  const px = rows[L].c, prev = L > 0 ? rows[L - 1].c : meta.chartPreviousClose;
  const ch = px - prev, symbol = group.listings[ex];

  $("name").textContent = meta.longName || group.name;
  const badge = $("exbadge"); badge.textContent = ex; badge.className = (ex === "NSE" ? "nse-badge" : "bse-badge") + " sm";
  $("symbol").textContent = baseOf(symbol) + " on " + ex;
  const size = Benchmarks.sizeOf(baseOf(symbol));
  $("capsize").hidden = !size; $("capsize").textContent = size ? Benchmarks.SIZE_LABELS[size] : "";
  $("asof").textContent = "Daily close, " + new Date(rows[L].t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  $("price").textContent = inr(px);
  $("chg").textContent = (ch >= 0 ? "+" : "") + num(ch) + " (" + pct((ch / prev) * 100) + ")";
  $("chg").className = "chg " + cls(ch);
  Ticker.setQuote({ label: baseOf(symbol) + " " + ex, price: inr(px), change: (ch >= 0 ? "▲ " : "▼ ") + pct((ch / prev) * 100), tone: cls(ch) });

  const groups = buildGroups(rows, I), vd = verdictOf(groups);
  const vEl = $("verdict"); vEl.innerHTML = "";
  const vt = el("div", "vt " + vd.tone, vd.label); attachTerm(vt, "Overall signal"); vEl.appendChild(vt);
  const track = el("div", "track"); const mk = document.createElement("i"); mk.style.left = vd.pos + "%"; track.appendChild(mk);
  vEl.appendChild(track);
  const lbl = el("div", "track-lbl"); lbl.append(el("span", null, "Bearish"), el("span", null, "Bullish")); vEl.appendChild(lbl);
  vEl.appendChild(el("div", "vsub", vd.bull + " bullish and " + vd.bear + " bearish signals across the indicators below"));

  const gEl = $("groups"); gEl.innerHTML = "";
  groups.forEach((gr) => {
    const box = el("section", "group"); box.appendChild(el("h2", null, gr.title));
    gr.rows.forEach((r) => {
      const row = el("div", "row");
      const k = el("span", "k", r.k); attachTerm(k, r.g || r.k);
      const pill = el("span", "pill " + (r.s ? r.s[1] : "none"), r.s ? r.s[0] : "-");
      if (r.s) attachTerm(pill, r.s[0]);
      row.appendChild(k);
      row.appendChild(el("span", "v " + (r.tone || ""), r.v));
      row.appendChild(pill);
      box.appendChild(row);
    });
    gEl.appendChild(box);
  });

  document.title = baseOf(symbol) + " on " + ex + " | NSE and BSE Technical Dashboard";
  $("view").hidden = false; drawChart(null);
  DetectiveCard.show(meta.longName || group.name, symbol);
}

/* Tabs appear only when the company is listed on both exchanges. */
function renderTabs(ctx) {
  if (CUR !== ctx) return;
  const l = ctx.group.listings, both = !!(l.NSE && l.BSE), box = $("tabs");
  box.textContent = ""; box.hidden = !both;
  $("note").textContent = !both && ctx.checked ? "Listed on " + (l.NSE ? "NSE" : "BSE") + " only" : "";
  if (!both) return;
  ["NSE", "BSE"].forEach((ex) => {
    const b = el("button", "tab"); b.type = "button"; b.dataset.ex = ex;
    b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(ex === ctx.ex));
    b.append(document.createTextNode(ex), el("small", null, baseOf(l[ex])));
    b.title = ex === "NSE" ? "National Stock Exchange of India" : "BSE (formerly Bombay Stock Exchange)";
    b.onclick = () => { if (ctx.ex !== ex) selectExchange(ctx, ex); };
    box.appendChild(b);
  });
}

const loadCached = (ctx) => async (sym) => ctx.cache[sym] || (ctx.cache[sym] = await loadCandles(sym));

async function selectExchange(ctx, ex) {
  try {
    $("loading").textContent = "Loading " + ex + " data…"; $("loading").hidden = false;
    const data = await loadCached(ctx)(ctx.group.listings[ex]);
    if (CUR !== ctx) return;
    ctx.ex = ex; $("loading").hidden = true;
    renderListing(ctx.group, ex, data); renderTabs(ctx);
    CompareCard.show(ctx.group, ex, ctx.compareCache);
  } catch (e) {
    if (CUR === ctx) showError("Could not load " + ex + " data for this company. (" + (e.message || e) + ")");
  }
}

function renderAlts(group, groups) {
  const a = $("alts"); a.innerHTML = "";
  const others = groups.filter((g) => g !== group).slice(0, 6);
  if (!others.length) { a.hidden = true; return; }
  a.appendChild(el("span", null, "Other matches:"));
  others.forEach((g) => {
    const sym = g.listings.NSE || g.listings.BSE;
    const b = el("button", "chip", baseOf(sym) + " - " + g.name); b.type = "button";
    b.onclick = () => { startLoading(); openCompany(g, groups); };
    a.appendChild(b);
  });
  a.hidden = false;
}

function startLoading() {
  $("error").hidden = true; $("alts").hidden = true; $("view").hidden = true; $("tabs").hidden = true;
  Ticker.reset(); DetectiveCard.close();
  $("loading").textContent = "Looking up NSE and BSE listings…"; $("loading").hidden = false;
}

async function openCompany(group, groups) {
  const ctx = CUR = { group, groups, cache: {}, compareCache: new Map(), ex: null, checked: false };
  try {
    const ex = group.listings.NSE ? "NSE" : "BSE";
    const data = await loadCached(ctx)(group.listings[ex]);
    if (CUR !== ctx) return;
    ctx.ex = ex; $("loading").hidden = true; $("error").hidden = true;
    renderListing(group, ex, data); renderAlts(group, groups); renderTabs(ctx);
    CompareCard.show(group, ex, ctx.compareCache);
    // news banner: real headlines, read by Gemini and streamed in (once per company, not per exchange tab)
    Ticker.load(data.meta.longName || group.name, baseOf(group.listings[ex]), group.listings[ex]);
    try { // remember for the popup
      const symbol = group.listings.NSE || group.listings.BSE;
      chrome.storage.local.get({ recent: [] }, ({ recent }) => {
        const next = [{ symbol, name: group.name }, ...recent.filter((r) => r.symbol !== symbol)].slice(0, 8);
        chrome.storage.local.set({ recent: next });
      });
    } catch (e) { /* storage unavailable */ }
    // look for the same company on the other exchange, then show tabs if it is there
    const sym = await findCounterpart(group, ex, loadCached(ctx));
    const other = ex === "NSE" ? "BSE" : "NSE";
    if (sym) group.listings[other] = sym; else delete group.listings[other];
    ctx.checked = true; renderTabs(ctx);
  } catch (e) {
    if (CUR === ctx) showError("Could not reach the market data service. Check your internet connection and try again. (" + (e.message || e) + ")");
  }
}

async function run(input) {
  startLoading();
  try {
    const groups = await resolveListed(input);
    await openCompany(groups[0], groups);
  } catch (e) {
    if (e instanceof NotListed) {
      showError('"' + input + '" is not listed on NSE or BSE. Check the spelling, or try the company\'s NSE symbol or BSE code.');
    } else {
      showError("Could not reach the market data service. Check your internet connection and try again. (" + (e.message || e) + ")");
    }
  }
}

const setUrl = (query) => { try { history.replaceState(null, "", query); } catch (e) { /* address bar is cosmetic */ } };

$("search").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("q").value.trim(); if (!q) return;
  setUrl("?q=" + encodeURIComponent(q)); run(q);
});
wireChart();
attachTerm($("capsize"), "Company size");
document.querySelectorAll(".legend .lg").forEach((x) => attachTerm(x, x.textContent.trim()));

// type-ahead: choosing a suggestion opens that company directly
attachSuggest($("q"), {
  recent: true,
  onPick: (g, all) => {
    const sym = g.listings.NSE || g.listings.BSE;
    $("q").value = g.name;
    setUrl("?q=" + encodeURIComponent(g.name) + "&sym=" + encodeURIComponent(sym));
    startLoading(); openCompany(g, all);
  }
});

const params = new URLSearchParams(location.search);
const initial = params.get("q"), initialSym = params.get("sym");
if (initialSym && isIndian(initialSym)) {
  const g = groupFromSymbol(initialSym, initial);
  $("q").value = initial || baseOf(initialSym);
  startLoading(); openCompany(g, [g]);
} else if (initial) { $("q").value = initial.replace(/\.(NS|BO)$/i, ""); run(initial); }
else $("q").focus();
