"use strict";

/* Step 3 and 4: turn one month's parsed files into a compact per-stock aggregate (data/<YYYY-MM>.json.gz),
   then compare months and write one small JSON file per NSE stock for the extension (nse-dashboard/mf/<SYMBOL>.json). */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { parseFile } = require("./parse");

const ROOT = __dirname;
const DATA = path.join(ROOT, "data");
const OUT = path.join(ROOT, "..", "nse-dashboard", "mf");
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CHANGE = 0.01; // a fund house counts as buying or selling when its shares change by more than 1%

const monthKey = (m) => m.y + "-" + String(m.m).padStart(2, "0");
const addMonths = (m, k) => { const d = new Date(Date.UTC(m.y, m.m - 1 + k, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }; };
const normScheme = (s) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/* raw/<month>/<AMC>/* (and raw/<month>/manual/<AMC>/*) -> aggregate for the month */
function aggregateMonth(m, rawDir, log = console.log) {
  const amcDirs = [];
  for (const d of fs.existsSync(rawDir) ? fs.readdirSync(rawDir) : []) {
    const p = path.join(rawDir, d);
    if (!fs.statSync(p).isDirectory()) continue;
    if (d === "manual") fs.readdirSync(p).forEach((x) => fs.statSync(path.join(p, x)).isDirectory() && amcDirs.push([x, path.join(p, x)]));
    else amcDirs.push([d, p]);
  }
  const holdings = {}; const amcs = {};
  for (const [amc, dir] of amcDirs) {
    const schemes = new Map(); // one entry per scheme: a scheme can appear in more than one file (xls and xlsx copies)
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith(".")) continue;
      let parsed = [];
      try { parsed = parseFile(path.join(dir, f)); } catch (e) { log(`    skipped ${amc}/${f}: ${e.message.split("\n")[0]}`); continue; }
      for (const s of parsed) {
        const k = normScheme(s.scheme) || f;
        const old = schemes.get(k);
        if (!old || s.rows.length > old.rows.length) schemes.set(k, s);
      }
    }
    if (!schemes.size) continue;
    amcs[amc] = { schemes: schemes.size };
    for (const s of schemes.values()) {
      for (const r of s.rows) {
        const h = holdings[r.isin] || (holdings[r.isin] = { n: r.name, a: {}, s: [] });
        const a = h.a[amc] || (h.a[amc] = [0, 0]);
        a[0] += r.qty; a[1] += r.valueRs;
        h.s.push([amc, s.scheme, r.qty, Math.round(r.valueRs), +r.pct.toFixed(3)]);
      }
    }
  }
  const agg = { month: monthKey(m), built: new Date().toISOString(), amcs, holdings };
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, monthKey(m) + ".json.gz"), zlib.gzipSync(JSON.stringify(agg)));
  return agg;
}

function loadMonth(m) {
  const f = path.join(DATA, monthKey(m) + ".json.gz");
  return fs.existsSync(f) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))) : null;
}

/* NSE's list of equities: ISIN -> { symbol, name } */
function loadSymbols(csvPath) {
  const map = {};
  const lines = fs.readFileSync(csvPath, "utf8").split(/\r?\n/);
  const head = lines[0].split(",").map((x) => x.trim().toUpperCase());
  const iS = head.indexOf("SYMBOL"), iN = head.indexOf("NAME OF COMPANY"), iI = head.indexOf("ISIN NUMBER");
  for (const l of lines.slice(1)) {
    const c = l.split(","); if (c.length < head.length) continue;
    map[c[iI].trim()] = { symbol: c[iS].trim(), name: c[iN].trim() };
  }
  return map;
}

/* Net flow from prev to cur for one stock, only over fund houses present in both months. Rs, per fund house. */
function changes(hCur, hPrev, both) {
  const price = hCur ? sumA(hCur, 1) / Math.max(1, sumA(hCur, 0)) : hPrev ? sumA(hPrev, 1) / Math.max(1, sumA(hPrev, 0)) : 0;
  const out = [];
  for (const amc of both) {
    const q1 = hCur && hCur.a[amc] ? hCur.a[amc][0] : 0, q0 = hPrev && hPrev.a[amc] ? hPrev.a[amc][0] : 0;
    if (!q1 && !q0) continue;
    out.push({ amc, dq: q1 - q0, q0, q1, rs: (q1 - q0) * price });
  }
  return out;
}
const sumA = (h, i) => Object.values(h.a).reduce((t, a) => t + a[i], 0);

function buildStock(isin, sym, months, aggs) {
  const cur = aggs[0], prev = aggs[1];
  const h = cur.holdings[isin], hp = prev && prev.holdings[isin];
  const both = prev ? Object.keys(cur.amcs).filter((a) => prev.amcs[a]) : [];
  const ch = prev ? changes(h, hp, both) : [];
  const moved = ch.filter((c) => Math.abs(c.dq) > CHANGE * Math.max(c.q0, 1) || !c.q0 || !c.q1);
  const buyers = moved.filter((c) => c.dq > 0).sort((a, b) => b.dq - a.dq);
  const sellers = moved.filter((c) => c.dq < 0).sort((a, b) => a.dq - b.dq);

  // net flow per month for as many consecutive months as are stored (oldest first)
  const flows = [];
  for (let i = aggs.length - 2; i >= 0; i--) {
    const a = aggs[i], b = aggs[i + 1];
    if (!a || !b) continue;
    const common = Object.keys(a.amcs).filter((x) => b.amcs[x]);
    const c = changes(a.holdings[isin], b.holdings[isin], common);
    flows.push({ month: a.month, cr: +(c.reduce((t, x) => t + x.rs, 0) / 1e7).toFixed(2), houses: common.length });
  }

  // scheme-level entries and exits, among fund houses present in both months
  const key = (s) => s[0] + "|" + normScheme(s[1]);
  const nowS = new Map((h ? h.s : []).map((s) => [key(s), s]));
  const prevS = new Map((hp ? hp.s : []).filter((s) => both.includes(s[0])).map((s) => [key(s), s]));
  const entries = prev ? [...nowS.values()].filter((s) => both.includes(s[0]) && !prevS.has(key(s))).sort((a, b) => b[3] - a[3]) : null;
  const exits = prev ? [...prevS.values()].filter((s) => !nowS.has(key(s))).sort((a, b) => b[3] - a[3]) : null;

  const houses = h ? Object.entries(h.a).map(([name, a]) => ({ name, shares: a[0], cr: +(a[1] / 1e7).toFixed(2) })).sort((a, b) => b.cr - a.cr) : [];
  const totalCr = houses.reduce((t, x) => t + x.cr, 0);
  const next = addMonths(months[0], 2);
  return {
    status: "live",
    symbol: sym.symbol, isin, company: sym.name,
    asOf: cur.month,
    nextUpdate: "around 10 " + FULL[next.m - 1] + " " + next.y,
    coverage: { fundHouses: Object.keys(cur.amcs).length, compared: both.length },
    ownershipPct: null, ownershipQtr: null, ownershipPrevPct: null,
    holdingCr: +totalCr.toFixed(2),
    sharesHeld: houses.reduce((t, x) => t + x.shares, 0),
    flows,
    housesBuying: prev ? buyers.length : null, housesSelling: prev ? sellers.length : null,
    schemes: h ? nowS.size : 0, fundHouses: houses.length,
    topBuyer: buyers[0] ? { name: buyers[0].amc, lakh: +(buyers[0].dq / 1e5).toFixed(2) } : null,
    topSeller: sellers[0] ? { name: sellers[0].amc, lakh: +(sellers[0].dq / 1e5).toFixed(2) } : null,
    newEntries: entries ? entries.length : null, exits: exits ? exits.length : null,
    entryNames: entries ? entries.slice(0, 5).map((s) => s[1]) : [], exitNames: exits ? exits.slice(0, 5).map((s) => s[1]) : [],
    conviction: h ? [...nowS.values()].filter((s) => s[4] > 0 && s[4] <= 100).sort((a, b) => b[4] - a[4]).slice(0, 3).map((s) => ({ scheme: s[1], pct: s[4] })) : [],
    topHouses: houses.slice(0, 5).map((x) => ({ name: x.name, cr: x.cr, share: totalCr ? +((x.cr / totalCr) * 100).toFixed(1) : 0 })),
    source: `Built from ${Object.keys(cur.amcs).length} fund houses' monthly portfolio disclosures for ${FULL[months[0].m - 1]} ${months[0].y}`
  };
}

/* Write nse-dashboard/mf/<SYMBOL>.json for every NSE stock any covered fund holds, plus mf/index.json. */
function buildOutputs(m, symbolsCsv, keep = 12) {
  const months = Array.from({ length: keep }, (_, k) => addMonths(m, -k));
  const aggs = months.map(loadMonth);
  while (aggs.length && !aggs[aggs.length - 1]) { aggs.pop(); months.pop(); }
  if (!aggs[0]) throw new Error("No aggregate for " + monthKey(m));
  for (let i = 1; i < aggs.length; i++) if (!aggs[i]) { aggs.length = i; months.length = i; break; } // stop at the first gap
  const syms = loadSymbols(symbolsCsv);
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const isins = new Set([...Object.keys(aggs[0].holdings), ...(aggs[1] ? Object.keys(aggs[1].holdings) : [])]);
  let n = 0;
  for (const isin of isins) {
    const sym = syms[isin]; if (!sym) continue;
    fs.writeFileSync(path.join(OUT, sym.symbol.replace(/[^A-Za-z0-9&_-]/g, "_") + ".json"), JSON.stringify(buildStock(isin, sym, months, aggs)));
    n++;
  }
  const index = { asOf: monthKey(m), months: aggs.map((a) => a.month), fundHouses: Object.keys(aggs[0].amcs).sort(), stocks: n, built: new Date().toISOString() };
  fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 1));
  return index;
}

module.exports = { aggregateMonth, buildOutputs, loadMonth, monthKey, addMonths };
