"use strict";

/* Agent tool: compare_with_benchmarks. Compares a stock's return with its market index and its sector index.
   DECLARATION is the schema given to the LLM. run(args) never throws: it returns { ok: true, ... } or
   { ok: false, error: { code, message, try_next } }, so the agent can read the error and correct itself.
   Loaded by the dashboard page (after market.js and benchmarks.js) and by the tests (Node 18+). */
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const Market = isNode ? require("./market.js") : { yf, exOf, baseOf, isIndian };
  const Bench = isNode ? require("./benchmarks.js") : root.Benchmarks;

  const PERIODS = { "1wk": { days: 7 }, "1mo": { months: 1 }, "3mo": { months: 3 }, "6mo": { months: 6 }, "1y": { months: 12 } };
  const DEFAULT_PERIOD = "3mo";
  const STALE_DAYS = 7;

  const DECLARATION = {
    name: "compare_with_benchmarks",
    description:
      "Compares one Indian stock's price return with a market index and with its Nifty sector index, over the same dates. The market index " +
      "follows company size: Nifty 50 (NSE) or Sensex (BSE) for large caps, Nifty Midcap 150 for mid caps, Nifty Smallcap 250 for small " +
      "caps, and Nifty 500 when the size is unknown. Use it to tell whether a move was specific to the stock or shared by its sector or " +
      "the whole market. Returns are price only, without dividends. The sector is null, with a reason, when no sector index fits.",
    parameters: {
      type: "object",
      properties: {
        symbol: { type: "string", description: "Yahoo Finance symbol: the NSE ticker plus .NS, or the BSE ticker plus .BO. Examples: TCS.NS, TCS.BO. Not a company name or a numeric BSE code." },
        period: { type: "string", enum: Object.keys(PERIODS), description: `How far back to compare, ending at the latest close. Defaults to ${DEFAULT_PERIOD}.` }
      },
      required: ["symbol"]
    }
  };

  class ToolError extends Error {
    constructor(code, message, tryNext) { super(message); this.code = code; this.tryNext = tryNext; }
  }

  const round = (x) => Math.round(x * 100) / 100;
  const signed = (x) => (x > 0 ? "+" : "") + x.toFixed(2);
  const dayGap = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

  /* The calendar date one period before `date` (YYYY-MM-DD). 31 March minus 1 month is 28 or 29 February. */
  function startTarget(date, period) {
    const p = PERIODS[period], d = new Date(date + "T00:00:00Z");
    if (p.days) d.setUTCDate(d.getUTCDate() - p.days);
    else {
      const day = d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - p.months);
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      d.setUTCDate(Math.min(day, last));
    }
    return d.toISOString().slice(0, 10);
  }

  /* Daily closes as a Map of exchange-local date to close, plus the name. */
  async function loadCloses(symbol, fetchJson) {
    const j = await fetchJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`);
    const r = j.chart && j.chart.result && j.chart.result[0];
    const closes = new Map();
    if (r && r.timestamp) {
      const c = r.indicators.quote[0].close || [];
      r.timestamp.forEach((t, i) => {
        if (c[i] != null) closes.set(new Date((t + (r.meta.gmtoffset || 0)) * 1000).toISOString().slice(0, 10), c[i]);
      });
    }
    return { closes, name: (r && (r.meta.longName || r.meta.shortName)) || symbol };
  }

  /* Dates present in every series, oldest first, so all returns cover exactly the same days. */
  const commonDates = (series) => [...series[0].closes.keys()].filter((d) => series.every((s) => s.closes.has(d))).sort();

  /* Start and end date for a period, or null when the shared history doesn't reach back far enough. */
  function windowFor(dates, period) {
    if (dates.length < 2) return null;
    const end = dates[dates.length - 1], target = startTarget(end, period);
    const start = dates.filter((d) => d <= target).pop();
    return start ? { start, end } : null;
  }

  const returnPct = (s, w) => (s.closes.get(w.end) / s.closes.get(w.start) - 1) * 100;

  async function findSector(symbol, fetchJson) {
    const member = Bench.sectorByMembership(Market.baseOf(symbol));
    if (member) return { sector: member };
    let industry = null;
    try {
      const j = await fetchJson(`/v1/finance/search?q=${encodeURIComponent(symbol)}&quotesCount=5&newsCount=0&lang=en-IN&region=IN`);
      const hit = (j.quotes || []).find((x) => x.symbol === symbol);
      industry = hit && hit.industry;
    } catch (e) {
      return { sector: null, reason: "The stock is in none of the tracked sector indices, and its industry lookup failed." };
    }
    const sector = Bench.sectorByIndustry(industry);
    if (sector) return { sector };
    return { sector: null, reason: industry ? `No tracked sector index fits its industry, "${industry}".` : "Yahoo Finance gives no industry for this stock." };
  }

  function checkArgs(args) {
    const symbol = String((args && args.symbol) || "").trim().toUpperCase();
    const period = (args && args.period) || DEFAULT_PERIOD;
    if (!symbol) throw new ToolError("MISSING_SYMBOL", "No symbol was given.", "Call again with a symbol such as TCS.NS.");
    if (/^\d+(\.BO)?$/.test(symbol)) throw new ToolError("NUMERIC_CODE", `${symbol} is a numeric BSE code, which the price source doesn't accept.`, "Use the company's letter ticker with .BO, for example RELIANCE.BO instead of 500325.");
    if (!Market.isIndian(symbol)) {
      const next = /^[A-Z0-9&-]+$/.test(symbol) ? `If ${symbol} is the ticker, use ${symbol}.NS for NSE or ${symbol}.BO for BSE.` : "Find the company's ticker first, then add .NS for NSE or .BO for BSE.";
      throw new ToolError("BAD_SYMBOL", `"${symbol}" doesn't end in .NS or .BO.`, next);
    }
    if (!Object.hasOwn(PERIODS, period)) throw new ToolError("BAD_PERIOD", `"${period}" is not a supported period.`, `Use one of: ${Object.keys(PERIODS).join(", ")}.`);
    return { symbol, period };
  }

  /* Says who did better in words that stay clear when both returns are negative: "Fell 0.63 points less than Nifty Metal". */
  function describe(stockRet, indexRet, name) {
    const move = (x) => (x > 0 ? "rose" : x < 0 ? "fell" : "was flat");
    const gap = round(Math.abs(stockRet) - Math.abs(indexRet));
    if (stockRet === indexRet) return `Moved the same as ${name}`;
    if (Math.sign(stockRet) !== Math.sign(indexRet)) return `Stock ${move(stockRet)} while ${name} ${move(indexRet)}`;
    return `${stockRet > 0 ? "Rose" : "Fell"} ${Math.abs(gap).toFixed(2)} points ${gap > 0 ? "more" : "less"} than ${name}`;
  }

  function summarise(name, period, stockRet, market, sector) {
    const versus = (b) => `${b.comparison} (${signed(b.return_pct)}%).`;
    return `${name} returned ${signed(stockRet)}% over ${period}. ${versus(market)} ` + (sector ? versus(sector) : "No sector comparison.");
  }

  async function compare(args, fetchJson) {
    const { symbol, period } = checkArgs(args);
    const exchange = Market.exOf(symbol);
    const size = Bench.sizeOf(Market.baseOf(symbol));
    let marketIndex = size ? Bench.MARKET[exchange][size] : Bench.BROAD;
    let marketBasis = size ? `${Bench.SIZE_LABELS[size].toLowerCase()} in AMFI's list` : "size unknown: the stock isn't in AMFI's list";

    const [stockR, marketR, sectorR] = await Promise.allSettled([
      loadCloses(symbol, fetchJson),
      loadCloses(marketIndex.symbol, fetchJson),
      findSector(symbol, fetchJson).then(async (f) => {
        if (!f.sector) return f;
        try { return { ...f, data: await loadCloses(f.sector.symbol, fetchJson) }; }
        catch (e) { return { sector: null, reason: `${f.sector.name} is its sector index, but its prices couldn't be loaded.` }; }
      })
    ]);
    if (stockR.status === "rejected") {
      if (/\b404\b/.test(String(stockR.reason && stockR.reason.message))) {
        throw new ToolError("UNKNOWN_SYMBOL", `No stock found with the symbol ${symbol}.`, "Check the ticker's spelling, or look the company up by name to get its symbol.");
      }
      throw stockR.reason;
    }
    const stock = stockR.value;
    let marketData = marketR.status === "fulfilled" ? marketR.value : null;
    // the size index failed or is too short, although the stock itself has the history: use the broad index
    const stockCovers = windowFor(commonDates([stock]), period);
    if (marketIndex !== Bench.BROAD && stockCovers && !(marketData && windowFor(commonDates([stock, marketData]), period))) {
      const wanted = marketIndex.name;
      marketIndex = Bench.BROAD;
      marketData = await loadCloses(marketIndex.symbol, fetchJson);
      marketBasis = `${wanted} prices weren't available for this period`;
    }
    if (!marketData) throw marketR.reason;
    let { sector, reason, data: sectorData } = sectorR.value;

    const base = commonDates([stock, marketData]);
    if (!windowFor(base, period)) {
      const usable = Object.keys(PERIODS).filter((p) => windowFor(base, p));
      const other = Market.baseOf(symbol) + (exchange === "BSE" ? ".NS" : ".BO");
      throw new ToolError(
        "NOT_ENOUGH_HISTORY",
        `${symbol} has only ${base.length} days of price history here${base.length ? `, starting ${base[0]}` : ""}, which is too short for ${period}.`,
        (usable.length ? `Use a shorter period (${usable.join(", ")}), or try` : "Try") + ` the other listing, ${other}, if it exists.`
      );
    }

    // the sector must cover the same window; otherwise drop it instead of comparing different dates
    let dates = base;
    if (sector) {
      const shared = commonDates([stock, marketData, sectorData]);
      const w = windowFor(shared, period);
      if (w && dayGap(w.end, base[base.length - 1]) <= STALE_DAYS) dates = shared;
      else { reason = `${sector.name} is its sector index, but it has too little price history for ${period}.`; sector = null; }
    }

    const w = windowFor(dates, period);
    const stockRet = round(returnPct(stock, w)); // rounded first, so the differences add up as shown
    const against = (index, series) => {
      const ret = round(returnPct(series, w));
      return { name: index.name, symbol: index.symbol, return_pct: ret, difference_pp: round(stockRet - ret), comparison: describe(stockRet, ret, index.name) };
    };
    const market = { ...against(marketIndex, marketData), basis: marketBasis };
    const sectorOut = sector ? { ...against(sector, sectorData), basis: sector.basis } : null;

    const out = {
      ok: true, symbol, company: stock.name, exchange, size: size ? Bench.SIZE_LABELS[size] : null, period, from: w.start, to: w.end,
      stock: { return_pct: stockRet, start_close: round(stock.closes.get(w.start)), end_close: round(stock.closes.get(w.end)) },
      market, sector: sectorOut
    };
    if (!sectorOut) out.sector_note = reason;
    const latest = [...marketData.closes.keys()].sort().pop();
    if (dayGap(w.end, latest) > STALE_DAYS) out.warning = `The latest usable price is from ${w.end}, but the market has traded until ${latest}. The stock may be suspended.`;
    out.summary = summarise(stock.name, period, stockRet, market, sectorOut);
    return out;
  }

  async function run(args, fetchJson = Market.yf) {
    try {
      return await compare(args, fetchJson);
    } catch (e) {
      const known = e instanceof ToolError;
      return {
        ok: false,
        error: {
          code: known ? e.code : "DATA_UNAVAILABLE",
          message: known ? e.message : `Yahoo Finance didn't return the prices (${(e && e.message) || e}).`,
          try_next: known ? e.tryNext : "Try the same call once more. If it fails again, tell the user the price data is unavailable and don't estimate it."
        }
      };
    }
  }

  const api = { DECLARATION, run, startTarget, describe, loadCloses, findSector, ToolError, round };
  if (isNode) module.exports = api;
  else root.CompareTool = api;
})(typeof self !== "undefined" ? self : this);
