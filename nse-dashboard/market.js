"use strict";

/* Shared by the dashboard and the popup: Yahoo Finance access, NSE/BSE symbol helpers, search suggestions.
   NSE symbols end with .NS and BSE symbols with .BO. */
const HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

async function yf(path, signal) {
  let last;
  for (const h of HOSTS) {
    try {
      const r = await fetch(h + path, signal ? { signal } : undefined);
      if (r.ok) return await r.json();
      last = new Error("HTTP " + r.status);
    } catch (e) {
      if (e && e.name === "AbortError") throw e; // a newer keystroke replaced this request
      last = e;
    }
  }
  throw last;
}

class NotListed extends Error {}

const exOf = (sym) => (/\.BO$/i.test(sym) ? "BSE" : "NSE");
const baseOf = (sym) => sym.replace(/\.(NS|BO)$/i, "");
const isIndian = (sym) => /\.(NS|BO)$/i.test(sym || "");
const normName = (n) => (n || "").toLowerCase().replace(/&/g, "and").replace(/\b(limited|ltd)\b\.?/g, "").replace(/[^a-z0-9]/g, "");

/* Merge NSE and BSE symbols of the same company into one entry: { name, key, bases, listings: { NSE, BSE } } */
function groupCompanies(cands) {
  const groups = [];
  for (const c of cands) {
    const ex = exOf(c.symbol), key = normName(c.name), base = baseOf(c.symbol);
    const g = groups.find((x) => !x.listings[ex] && (x.key === key || (!/^\d+$/.test(base) && x.bases.has(base))));
    if (g) { g.listings[ex] = c.symbol; g.bases.add(base); }
    else groups.push({ name: c.name, key, bases: new Set([base]), listings: { [ex]: c.symbol } });
  }
  return groups;
}

function groupFromSymbol(sym, name) {
  const nm = name || baseOf(sym);
  return { name: nm, key: normName(nm), bases: new Set([baseOf(sym)]), listings: { [exOf(sym)]: sym } };
}

/* Re-rank Yahoo's order: exact ticker, ticker prefix, name prefix, word prefix, then everything else. */
function rankGroups(groups, q) {
  const lq = q.toLowerCase().trim(), nq = normName(q);
  return groups
    .map((g, i) => {
      const sym = baseOf(g.listings.NSE || g.listings.BSE).toLowerCase(), nm = (g.name || "").toLowerCase();
      let s = 40 - i;
      if (sym === lq) s = 100;
      else if (sym.startsWith(lq)) s = 80;
      else if (nq && normName(nm).startsWith(nq)) s = 70;
      else if (nm.split(/[^a-z0-9]+/).some((w) => w && w.startsWith(lq))) s = 60;
      return { g, s };
    })
    .sort((a, b) => b.s - a.s)
    .map((x) => x.g);
}

/* Suggestions while typing. If nothing matches (a typo, say), retry with the first part of the text
   and report that shorter text in `note`. */
async function suggestCompanies(q, signal) {
  const query = q.trim().replace(/^(NSE|BSE)\s*:\s*/i, "");
  const fetchGroups = async (term) => {
    const j = await yf(`/v1/finance/search?q=${encodeURIComponent(term)}&quotesCount=20&newsCount=0&lang=en-IN&region=IN`, signal);
    const cands = [];
    for (const x of j.quotes || []) {
      if (isIndian(x.symbol) && (!x.quoteType || x.quoteType === "EQUITY")) cands.push({ symbol: x.symbol, name: x.longname || x.shortname || x.symbol });
    }
    return groupCompanies(cands);
  };
  let groups = await fetchGroups(query), note = null;
  if (!groups.length && query.length >= 5) {
    const t = query.slice(0, Math.max(3, Math.ceil(query.length * 0.6)));
    groups = await fetchGroups(t);
    if (groups.length) note = t;
  }
  return { groups: rankGroups(groups, query).slice(0, 7), note };
}

/* Node only: lets the tools and tests outside the browser reuse these helpers. */
if (typeof module !== "undefined" && module.exports) module.exports = { yf, exOf, baseOf, isIndian };
