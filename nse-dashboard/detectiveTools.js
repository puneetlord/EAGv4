"use strict";

/* The Chart Detective's tools. DECLARATIONS are the schemas given to the LLM. createCase() returns run(name, args),
   which never throws: it returns { ok: true, ... } or { ok: false, error: { code, message, try_next } }, so the agent
   can read the error and correct itself. Each case remembers its evidence, so close_case can check the verdict against it.
   Loaded by the dashboard page (after compareTool.js and news.js) and by the tests (Node 18+). */
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const Market = isNode ? require("./market.js") : { yf, exOf, baseOf, isIndian };
  const Bench = isNode ? require("./benchmarks.js") : root.Benchmarks;
  const Compare = isNode ? require("./compareTool.js") : root.CompareTool;
  const News = isNode ? require("./news.js") : root.News;
  const { ToolError, round } = Compare;

  const MAX_HEADLINES = 12;
  const CAUSES = ["company_news", "sector_move", "market_move", "corporate_action", "ordinary_day", "no_clear_reason"];
  const LEVELS = ["High", "Medium", "Low"];

  const reason = { type: "string", description: "One short sentence for the user: what you want to find out with this call, and why now." };
  const symbol = { type: "string", description: "Yahoo Finance symbol ending in .NS (NSE) or .BO (BSE), for example TCS.NS." };
  const date = { type: "string", description: "The trading day under investigation, as YYYY-MM-DD." };

  const DECLARATIONS = [
    {
      name: "get_day_facts",
      description: "Measures what one stock did on one trading day: the price change from the previous close, how unusual that is for this stock " +
        "(against its typical daily move over the 60 sessions before), the opening gap, volume against its 20-session average, and any dividend or " +
        "split that took effect that day. Also gives the previous trading session, which shows if a weekend or holiday came in between.",
      parameters: { type: "object", properties: { reason, symbol, date }, required: ["reason", "symbol", "date"] }
    },
    {
      name: "compare_day_with_benchmarks",
      description: "Compares the stock's move on one trading day with its market index and its Nifty sector index on the same day. The pattern field says " +
        "whether the move was market_wide, sector_wide or company_specific. Use it to decide whose news to look for.",
      parameters: { type: "object", properties: { reason, symbol, date }, required: ["reason", "symbol", "date"] }
    },
    {
      name: "search_news_near_day",
      description: "Finds real news headlines published around one trading day about the company, its sector or the whole market. Each headline has an id " +
        "(N1, N2...) to cite as evidence. It returns headlines only, not articles. Analyst ratings and price targets are left out.",
      parameters: {
        type: "object",
        properties: {
          reason, symbol, date,
          scope: { type: "string", enum: ["company", "sector", "market"], description: "Whose news to search for." },
          keywords: { type: "string", description: "Optional: one to three extra words to narrow the search, for example \"results\" or \"RBI\". Leave out for the first search." },
          days_before: { type: "integer", description: "Optional: calendar days before the date to include, 0 to 10. By default it reaches back to the previous trading session." },
          days_after: { type: "integer", description: "Optional: calendar days after the date to include, 0 to 3. Defaults to 1, because some reports come out the next day." }
        },
        required: ["reason", "symbol", "date", "scope"]
      }
    },
    {
      name: "close_case",
      description: "Files the final verdict and ends the investigation. The verdict is checked against the evidence collected, and is sent back with an error if it isn't supported.",
      parameters: {
        type: "object",
        properties: {
          reason,
          cause: { type: "string", enum: CAUSES, description: "company_news: a cited headline about the company fits the move. sector_move or market_move: the stock moved with its sector or the market. corporate_action: a dividend or split changed the price. ordinary_day: the move was within the stock's typical daily range. no_clear_reason: nothing found explains it." },
          verdict: { type: "string", description: "One or two plain sentences, at most 45 words, for someone new to investing. Say the news coincided with the move, not that it caused it." },
          confidence: { type: "string", enum: LEVELS, description: "High: price pattern and same-day headlines agree. Medium: they partly agree. Low: weak or no evidence." },
          evidence: {
            type: "array", description: "Two to four facts that support the verdict.",
            items: {
              type: "object",
              properties: {
                fact: { type: "string", description: "One short sentence. Use only numbers that appear in the tool results." },
                sources: { type: "array", items: { type: "string" }, description: "Evidence ids behind the fact, such as E1 or N3." }
              },
              required: ["fact", "sources"]
            }
          }
        },
        required: ["reason", "cause", "verdict", "confidence", "evidence"]
      }
    }
  ];

  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z")) && addDays(s, 0) === s;

  function checkArgs(args) {
    const sym = String((args && args.symbol) || "").trim().toUpperCase(), day = String((args && args.date) || "").trim();
    if (!Market.isIndian(sym)) throw new ToolError("BAD_SYMBOL", `"${sym}" doesn't end in .NS or .BO.`, "Use the symbol given in the case, for example TCS.NS.");
    if (!isDate(day)) throw new ToolError("BAD_DATE", `"${day}" is not a valid date.`, "Use the YYYY-MM-DD format, for example 2026-11-13.");
    return { symbol: sym, date: day };
  }

  /* Daily candles by exchange-local date, oldest first, with dividends and splits. */
  async function loadDays(sym, fetchJson) {
    let j;
    try { j = await fetchJson(`/v8/finance/chart/${encodeURIComponent(sym)}?range=2y&interval=1d&events=div%7Csplit`); }
    catch (e) {
      if (/\b404\b/.test(String(e && e.message))) throw new ToolError("UNKNOWN_SYMBOL", `No stock found with the symbol ${sym}.`, "Use the exact symbol given in the case.");
      throw e;
    }
    const r = j.chart && j.chart.result && j.chart.result[0], byDate = new Map();
    if (!r || !r.timestamp) throw new Error("no price history for " + sym);
    const local = (t) => new Date((t + (r.meta.gmtoffset || 0)) * 1000).toISOString().slice(0, 10), q = r.indicators.quote[0];
    r.timestamp.forEach((t, i) => { if (q.close[i] != null) byDate.set(local(t), { date: local(t), open: q.open[i], close: q.close[i], volume: q.volume[i] || 0 }); });
    const ev = r.events || {}, actions = new Map();
    for (const d of Object.values(ev.dividends || {})) actions.set(local(d.date), `The stock went ex-dividend: ₹${d.amount} per share.`);
    for (const s of Object.values(ev.splits || {})) actions.set(local(s.date), `A ${s.splitRatio} split or bonus took effect. Prices here are already adjusted for it.`);
    return { days: [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), actions, name: r.meta.longName || r.meta.shortName || sym };
  }

  function findDay(data, sym, day) {
    const i = data.days.findIndex((d) => d.date === day);
    if (i > 0) return i;
    if (i === 0) throw new ToolError("NO_PREVIOUS_DAY", `${day} is the first day of price history for ${sym}, so there is no change to measure.`, "Close the case as no_clear_reason and say there is no earlier price.");
    const before = data.days.filter((d) => d.date < day).pop(), after = data.days.find((d) => d.date > day);
    throw new ToolError("NOT_A_TRADING_DAY", `${sym} has no price for ${day}.`,
      "The market was probably closed. Nearest trading days: " + [before, after].filter(Boolean).map((d) => d.date).join(" and ") + ".");
  }

  /* Rule of thumb, not a statistical test: did the index move the same way by at least half as much? */
  function patternOf(stock, market, sector) {
    const follows = (x) => x != null && Math.sign(x) === Math.sign(stock) && Math.abs(x) >= Math.abs(stock) / 2;
    return follows(market) ? "market_wide" : follows(sector) ? "sector_wide" : "company_specific";
  }
  const PATTERN_TEXT = {
    market_wide: "The whole market moved the same way by at least half as much.",
    sector_wide: "The sector moved the same way by at least half as much, but the market didn't.",
    company_specific: "Neither the market nor the sector explains most of the move."
  };

  /* Percentages, multiples and point gaps quoted in a text, without signs. */
  const claims = (text) => [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|per ?cent|x\b|times\b|(?:percentage )?points?\b)/gi)].map((m) => m[1]);

  /* opts: { fetchJson, searchNews, now } replace the network and the clock in tests. */
  function createCase(opts = {}) {
    const source = opts.fetchJson || Market.yf, pages = new Map(); // the tools share prices, so download each page once
    const fetchJson = (p) => {
      if (!pages.has(p)) { const got = source(p); pages.set(p, got); got.catch(() => pages.delete(p)); }
      return pages.get(p);
    };
    const searchNews = opts.searchNews || News.searchHeadlines, now = opts.now || Date.now;
    const headlines = [], evidence = new Map(); // N1.. and E1..
    const seen = { facts: null, comparison: null, compareTried: false, newsTried: false };
    const file = (result) => { const id = "E" + (evidence.size + 1); const out = { ok: true, evidence_id: id, ...result }; evidence.set(id, out); return out; };

    async function get_day_facts(args) {
      const a = checkArgs(args), data = await loadDays(a.symbol, fetchJson), i = findDay(data, a.symbol, a.date);
      const d = data.days[i], prev = data.days[i - 1], change = (d.close / prev.close - 1) * 100;
      const past = data.days.slice(Math.max(0, i - 61), i), rets = past.slice(1).map((x, k) => (x.close / past[k].close - 1) * 100);
      const typical = rets.length >= 20 ? mean(rets.map(Math.abs)) : null;
      const vols = data.days.slice(Math.max(0, i - 20), i).map((x) => x.volume).filter(Boolean), ratio = vols.length >= 10 && d.volume ? d.volume / mean(vols) : null;
      const out = {
        symbol: a.symbol, company: data.name, date: a.date, previous_session: prev.date,
        change_pct: round(change), previous_close: round(prev.close), close: round(d.close),
        opening_gap_pct: d.open ? round((d.open / prev.close - 1) * 100) : null,
        typical_daily_move_pct: typical && round(typical), times_typical: typical && round(Math.abs(change) / typical),
        volume_vs_average: ratio && round(ratio), corporate_action: data.actions.get(a.date) || null
      };
      if (!typical) out.note = "Too little earlier history to say what a typical move is.";
      const ist = new Date(now() + 330 * 60000).toISOString();
      if (a.date === ist.slice(0, 10) && ist.slice(11, 16) < "15:30") out.warning = "The market is still open, so the price and volume are not final.";
      return (seen.facts = file(out));
    }

    async function compare_day_with_benchmarks(args) {
      seen.compareTried = true;
      const a = checkArgs(args), data = await loadDays(a.symbol, fetchJson), i = findDay(data, a.symbol, a.date);
      const from = data.days[i - 1].date, stock = round((data.days[i].close / data.days[i - 1].close - 1) * 100);
      // same two dates for the index as for the stock, or no comparison
      const against = async (index) => {
        const { closes } = await Compare.loadCloses(index.symbol, fetchJson);
        if (!closes.has(a.date) || !closes.has(from)) return null;
        const pct = round((closes.get(a.date) / closes.get(from) - 1) * 100);
        return { name: index.name, change_pct: pct, difference_points: round(stock - pct), comparison: Compare.describe(stock, pct, index.name) };
      };
      const size = Bench.sizeOf(Market.baseOf(a.symbol)), first = size ? Bench.MARKET[Market.exOf(a.symbol)][size] : Bench.BROAD;
      const [market, found] = await Promise.all([
        against(first).catch(() => null).then((m) => m || (first === Bench.BROAD ? null : against(Bench.BROAD))),
        Compare.findSector(a.symbol, fetchJson)
      ]);
      if (!market) throw new ToolError("NO_INDEX_PRICE", `The market index has no price for ${a.date}.`, "Go on without the comparison: search the company news, and give at most Medium confidence.");
      const sector = found.sector ? await against(found.sector).catch(() => null) : null;
      const pattern = patternOf(stock, market.change_pct, sector && sector.change_pct);
      const out = { symbol: a.symbol, date: a.date, stock_change_pct: stock, market, sector, pattern, pattern_meaning: PATTERN_TEXT[pattern] };
      if (!sector) out.sector_note = found.reason || `${found.sector.name} has no price for that day.`;
      return (seen.comparison = file(out));
    }

    async function search_news_near_day(args) {
      const a = checkArgs(args), scope = args.scope;
      if (!["company", "sector", "market"].includes(scope)) throw new ToolError("BAD_SCOPE", `"${scope}" is not a scope.`, "Use company, sector or market.");
      const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(x))));
      const data = await loadDays(a.symbol, fetchJson), i = findDay(data, a.symbol, a.date);
      const from = args.days_before == null ? data.days[i - 1].date : addDays(a.date, -clamp(args.days_before, 0, 10) || 0);
      const to = addDays(a.date, args.days_after == null ? 1 : clamp(args.days_after, 0, 3) || 0);
      const extra = String(args.keywords || "").replace(/["():]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
      let topic;
      if (scope === "company") topic = `"${News.cleanName(data.name)}"`;
      else if (scope === "market") topic = "(Nifty OR Sensex)";
      else {
        const { sector, reason: why } = await Compare.findSector(a.symbol, fetchJson);
        if (!sector) throw new ToolError("NO_SECTOR", why, "Search with scope company or market instead.");
        topic = `("${sector.name}" OR "${sector.name.replace(/^Nifty /, "")} stocks")`;
      }
      let got;
      try { got = await searchNews(`${topic}${extra ? " " + extra : ""}`, from, to); }
      catch (e) { throw new ToolError("NEWS_UNAVAILABLE", `Google News didn't answer (${(e && e.message) || e}).`, "Try the same search once more. If it fails again, close the case with Low confidence and say the news could not be checked."); }
      seen.newsTried = true;
      const near = (h) => Math.abs(Date.parse(h.date) - Date.parse(a.date)) / 864e5 + (h.date > a.date ? 0.5 : 0); // the day itself, then before, then after
      const list = got.headlines.sort((x, y) => near(x) - near(y)).slice(0, MAX_HEADLINES).map((h) => {
        let known = headlines.find((x) => x.url === h.url);
        if (!known) { known = { id: "N" + (headlines.length + 1), scope, ...h }; headlines.push(known); }
        return { id: known.id, date: known.date, title: known.title, source: known.source };
      });
      if (!list.length) {
        const dropped = got.opinions ? ` ${got.opinions} analyst-opinion headlines were left out.` : "";
        throw new ToolError("NO_NEWS_FOUND", `No ${scope} headlines between ${from} and ${to}${extra ? ` with "${extra}"` : ""}.${dropped}`,
          extra ? "Search again without keywords." : scope === "company" ? "Widen the search once with days_before 5, or try scope sector or market. If that finds nothing, close the case as no_clear_reason." : "Try another scope, or close the case as no_clear_reason.");
      }
      return { ok: true, scope, from, to, left_out_analyst_opinions: got.opinions, headlines: list };
    }

    function close_case(args) {
      const a = args || {}, fail = (code, msg, next) => { throw new ToolError(code, msg, next); };
      if (!seen.facts || !seen.compareTried) fail("CASE_NOT_READY", "The day's facts and the benchmark comparison are both needed before a verdict.", `Call ${seen.facts ? "compare_day_with_benchmarks" : "get_day_facts"} first.`);
      if (!CAUSES.includes(a.cause)) fail("BAD_CAUSE", `"${a.cause}" is not a cause.`, "Use one of: " + CAUSES.join(", ") + ".");
      if (!LEVELS.includes(a.confidence)) fail("BAD_CONFIDENCE", `"${a.confidence}" is not a confidence level.`, "Use High, Medium or Low.");
      const items = Array.isArray(a.evidence) ? a.evidence.filter((e) => e && e.fact) : [];
      if (!String(a.verdict || "").trim() || !items.length) fail("INCOMPLETE", "The verdict text or the evidence is missing.", "Give a verdict and two to four evidence facts with their source ids.");
      const cited = new Set();
      for (const e of items) {
        if (!Array.isArray(e.sources) || !e.sources.length) fail("NO_SOURCE", `This fact has no source: "${e.fact}"`, "Add the ids of the tool results or headlines behind it.");
        for (const id of e.sources) {
          if (!evidence.has(id) && !headlines.some((h) => h.id === id)) fail("UNKNOWN_SOURCE", `${id} is not in the case file.`, "Cite only these ids: " + [...evidence.keys(), ...headlines.map((h) => h.id)].join(", ") + ".");
          cited.add(id);
        }
      }
      // every percentage, multiple or point gap must come from a tool result
      const known = (JSON.stringify([...evidence.values()]) + headlines.map((h) => h.title).join(" ")).replace(/\d{4}-\d{2}-\d{2}/g, " ").replace(/(\d),(?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) || [];
      const supported = (c) => { const p = (c.split(".")[1] || "").length; return known.some((k) => Math.abs(k - c) <= 0.5 * 10 ** -p + 1e-9); };
      const invented = claims([a.verdict, ...items.map((e) => e.fact)].join(" ")).filter((c) => !supported(c));
      if (invented.length) fail("UNSUPPORTED_NUMBER", `These numbers are in no tool result: ${invented.join(", ")}.`, "Use the exact numbers from the tool results, or leave them out.");

      const f = seen.facts, c = seen.comparison, cites = (scope) => headlines.some((h) => cited.has(h.id) && (!scope || h.scope === scope));
      const same = (x) => x && Math.sign(x.change_pct) === Math.sign(f.change_pct);
      if (/\b(caused|driven|triggered|due to|because|led to|resulted)\b/i.test(a.verdict)) fail("CAUSE_CLAIMED", "The verdict says the news caused the move, which headlines can't prove.", "Reword it with 'coincided with', 'came on the day of' or 'alongside'.");
      if (["company_news", "sector_move", "market_move"].includes(a.cause) && f.times_typical != null && f.times_typical < 1) fail("ORDINARY_DAY", `The move was only ${f.times_typical} times the stock's typical daily move, so it needs no special reason.`, "Use the cause ordinary_day.");
      if (a.cause === "company_news" && !cites("company")) fail("NO_HEADLINE", "company_news needs a cited company headline.", "Search the company news and cite a headline that fits, or use another cause.");
      if (a.cause === "sector_move" && !same(c && c.sector)) fail("NOT_A_SECTOR_MOVE", "The sector index didn't move the same way as the stock, or has no price.", "Use another cause.");
      if (a.cause === "market_move" && !same(c && c.market)) fail("NOT_A_MARKET_MOVE", "The market index didn't move the same way as the stock, or has no price.", "Use another cause.");
      if (a.cause === "corporate_action" && !f.corporate_action) fail("NO_CORPORATE_ACTION", "No dividend or split took effect that day.", "Use another cause.");
      if (a.cause === "ordinary_day" && !(f.times_typical != null && f.times_typical <= 1.5)) fail("NOT_ORDINARY", `The move was ${f.times_typical == null ? "of unknown size against" : f.times_typical + " times"} the stock's typical daily move.`, "Look for a reason, or use no_clear_reason.");
      if (a.cause === "no_clear_reason" && !seen.newsTried) fail("NEWS_NOT_CHECKED", "No news search has been made yet.", "Search the company news before saying there is no clear reason.");
      if (a.cause === "no_clear_reason" && a.confidence !== "Low") fail("CONFIDENCE_TOO_HIGH", "Without a clear reason, confidence must be Low.", "Set confidence to Low.");
      if (a.confidence === "High" && !["ordinary_day", "corporate_action"].includes(a.cause) && !(c && cites())) fail("CONFIDENCE_TOO_HIGH", "High confidence needs the benchmark comparison and a cited headline.", "Cite a headline that fits, or lower the confidence.");
      return { ok: true, closed: true, verdict: { cause: a.cause, verdict: String(a.verdict).trim(), confidence: a.confidence, evidence: items.map((e) => ({ fact: e.fact, sources: e.sources })) } };
    }

    const tools = { get_day_facts, compare_day_with_benchmarks, search_news_near_day, close_case };
    async function run(name, args) {
      try {
        if (!Object.hasOwn(tools, name)) throw new ToolError("UNKNOWN_TOOL", `There is no tool called ${name}.`, "Use one of: " + Object.keys(tools).join(", ") + ".");
        return await tools[name](args || {});
      } catch (e) {
        const known = e instanceof ToolError;
        return { ok: false, error: {
          code: known ? e.code : "DATA_UNAVAILABLE",
          message: known ? e.message : `Yahoo Finance didn't return the prices (${(e && e.message) || e}).`,
          try_next: known ? e.tryNext : "Try the same call once more. If it fails again, go on without it and lower the confidence. Never estimate a price."
        } };
      }
    }
    return { run, headlines, evidence };
  }

  const api = { DECLARATIONS, createCase, patternOf };
  if (isNode) module.exports = api;
  else root.DetectiveTools = api;
})(typeof self !== "undefined" ? self : this);
