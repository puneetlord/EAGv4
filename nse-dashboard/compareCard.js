"use strict";

/* The "Compared with the market and its sector" card. It shows what the compare_with_benchmarks tool returns
   for the listing on screen: a market index chosen by company size (see benchmarks.js) and the sector index. */
const CompareCard = (() => {
  const $id = (id) => document.getElementById(id);
  const box = $id("compare"), body = $id("cmp-body"), note = $id("cmp-note"), buttons = $id("cmp-periods");
  const WORDS = { "1wk": "1 week", "1mo": "1 month", "3mo": "3 months", "6mo": "6 months", "1y": "1 year" };
  let period = "1mo", current = null, turn = 0;

  const make = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text != null) e.textContent = text; return e; };
  const tone = (x) => (x > 0 ? "up" : x < 0 ? "down" : "flat");
  const signed = (x) => (x > 0 ? "+" : "") + x.toFixed(2) + "%";
  const day = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  /* The tool downloads the same prices for every period, so keep them while one company is open. */
  function cachedFetch(cache) {
    return (path) => {
      if (!cache.has(path)) {
        const p = yf(path);
        cache.set(path, p);
        p.catch(() => cache.delete(path));
      }
      return cache.get(path);
    };
  }

  function cell(label, returnPct, term) {
    const c = make("div", "cmp-cell"), l = make("span", "cmp-label", label);
    if (term) attachTerm(l, term);
    c.append(l, make("span", "cmp-ret " + tone(returnPct), signed(returnPct)));
    return c;
  }
  /* Green only when the stock gained and beat the index, red only when it lost and did worse; amber for the mixed cases. */
  function indexCell(index, stockRet, term) {
    const c = cell(index.name, index.return_pct, term), d = index.difference_pp;
    c.append(make("span", "pill " + (stockRet > 0 && d > 0 ? "up" : stockRet < 0 && d < 0 ? "down" : "flat"), index.comparison));
    return c;
  }

  function errorText(error, group, ex) {
    if (error.code !== "NOT_ENOUGH_HISTORY") return "The comparison isn't available right now. Pick a period to try again.";
    const nse = ex === "BSE" && group.listings.NSE ? ", or use the NSE tab" : "";
    return `Yahoo Finance doesn't have enough ${ex} price history for ${WORDS[period]}. Pick a shorter period${nse}.`;
  }

  async function load() {
    const { group, ex, symbol, fetchJson } = current, mine = ++turn;
    buttons.querySelectorAll("button").forEach((b) => { const on = b.dataset.p === period; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    box.hidden = false; body.textContent = ""; note.textContent = "Comparing…";
    const r = await CompareTool.run({ symbol, period }, fetchJson);
    if (mine !== turn) return; // another period, tab or company was opened meanwhile
    if (!r.ok) { note.textContent = errorText(r.error, group, ex); return; }
    body.append(cell(baseOf(symbol) + " on " + ex, r.stock.return_pct), indexCell(r.market, r.stock.return_pct, "Market index"));
    if (r.sector) body.append(indexCell(r.sector, r.stock.return_pct, "Sector index"));
    const parts = [`Closing prices from ${day(r.from)} to ${day(r.to)}, without dividends.`, `Why ${r.market.name}: ${r.market.basis}.`];
    if (!r.sector) parts.push(r.sector_note);
    else if (!r.sector.basis.startsWith("official")) parts.push(`${r.sector.name} was matched by industry; the stock isn't in the index.`);
    if (r.warning) parts.push(r.warning);
    note.textContent = parts.join(" ");
  }

  /* cache: a Map kept with the open company */
  function show(group, ex, cache) {
    current = { group, ex, symbol: group.listings[ex], fetchJson: cachedFetch(cache) };
    load();
  }

  buttons.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b && current) { period = b.dataset.p; load(); }
  });

  return { show };
})();
