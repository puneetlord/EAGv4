"use strict";

/* Offline checks with made-up prices. Run: node --test tests/compareTool.test.js */
const test = require("node:test"), assert = require("node:assert/strict");
const Tool = require("../nse-dashboard/compareTool.js");
const Bench = require("../nse-dashboard/benchmarks.js");

const DAY = 86400, END = Date.UTC(2026, 11, 24, 3, 45) / 1000;
/* `days` daily closes ending 2026-12-24 (minus `lag`), rising in a straight line from `from` to `to` */
function chart(days, from, to, lag = 0) {
  const timestamp = [], close = [];
  for (let i = 0; i < days; i++) { timestamp.push(END - (days - 1 - i + lag) * DAY); close.push(from + ((to - from) * i) / (days - 1)); }
  return { chart: { result: [{ meta: { gmtoffset: 19800, longName: "Test Co" }, timestamp, indicators: { quote: [{ close }] } }] } };
}
function fake(charts, quotes = []) {
  const calls = [];
  const f = async (path) => {
    calls.push(path);
    if (path.includes("/search")) return { quotes };
    const c = charts[decodeURIComponent(path.match(/chart\/([^?]+)/)[1])];
    if (!c) throw new Error("HTTP 404");
    if (c instanceof Error) throw c;
    return c;
  };
  f.calls = calls;
  return f;
}

test("returns and differences are worked out over the same dates", async () => {
  // 8 days, so 1wk runs from the first close to the last
  const r = await Tool.run({ symbol: "tcs.ns", period: "1wk" }, fake({ "TCS.NS": chart(8, 100, 110), "^NSEI": chart(8, 200, 204), "^CNXIT": chart(8, 50, 54) }));
  assert.equal(r.ok, true);
  assert.deepEqual([r.from, r.to], ["2026-12-17", "2026-12-24"]);
  assert.equal(r.stock.return_pct, 10);
  assert.deepEqual([r.market.name, r.market.return_pct, r.market.difference_pp], ["Nifty 50", 2, 8]);
  assert.deepEqual([r.sector.name, r.sector.return_pct, r.sector.difference_pp], ["Nifty IT", 8, 2]);
});

test("a date missing from one series is skipped for all of them", async () => {
  const sector = chart(12, 100, 111);
  sector.chart.result[0].indicators.quote[0].close[11] = null; // no sector close on the last day
  const r = await Tool.run({ symbol: "TCS.NS", period: "1wk" }, fake({ "TCS.NS": chart(12, 100, 111), "^NSEI": chart(12, 100, 111), "^CNXIT": sector }));
  assert.equal(r.to, "2026-12-23");
  assert.equal(r.market.difference_pp, 0);
  assert.equal(r.sector.difference_pp, 0);
});

test("a BSE listing uses Sensex and the same Nifty sector index", async () => {
  const f = fake({ "TCS.BO": chart(40, 1, 2), "^BSESN": chart(40, 1, 2), "^CNXIT": chart(40, 1, 2) });
  const r = await Tool.run({ symbol: "TCS.BO", period: "1mo" }, f);
  assert.deepEqual([r.exchange, r.market.name, r.sector.name], ["BSE", "Sensex", "Nifty IT"]);
  assert.ok(!f.calls.some((c) => c.includes("NSEI")));
});

test("a stock outside every list is matched by industry, and says so", async () => {
  const f = fake({ "NEWBANK.NS": chart(40, 1, 2), "^CRSLDX": chart(40, 1, 2), "^NSEBANK": chart(40, 1, 2) }, [{ symbol: "NEWBANK.NS", industry: "Banks—Regional" }]);
  const r = await Tool.run({ symbol: "NEWBANK.NS", period: "1mo" }, f);
  assert.equal(r.sector.name, "Nifty Bank");
  assert.match(r.sector.basis, /not a member/);
});

test("no matching sector gives null and a reason, not a guess", async () => {
  const f = fake({ "PAYTM.NS": chart(40, 1, 2), "NIFTYMIDCAP150.NS": chart(40, 1, 2), "^NSEI": chart(40, 1, 2) }, [{ symbol: "PAYTM.NS", industry: "Software—Infrastructure" }]);
  const r = await Tool.run({ symbol: "PAYTM.NS", period: "1mo" }, f);
  assert.equal(r.ok, true);
  assert.equal(r.sector, null);
  assert.match(r.sector_note, /Software—Infrastructure/);
});

test("a failed or one-day sector index doesn't spoil the market comparison", async () => {
  for (const bad of [new Error("HTTP 500"), chart(1, 5, 5)]) {
    if (!(bad instanceof Error)) bad.chart.result[0].indicators.quote[0].close = [5];
    const r = await Tool.run({ symbol: "TCS.NS", period: "1mo" }, fake({ "TCS.NS": chart(40, 1, 2), "^NSEI": chart(40, 1, 2), "^CNXIT": bad }));
    assert.equal(r.ok, true);
    assert.equal(r.sector, null);
    assert.match(r.sector_note, /Nifty IT/);
  }
});

test("short history names the periods that do work and the other listing", async () => {
  const r = await Tool.run({ symbol: "RELIANCE.BO", period: "3mo" }, fake({ "RELIANCE.BO": chart(42, 1, 2), "^BSESN": chart(400, 1, 2), "^CNXENERGY": chart(400, 1, 2) }));
  assert.equal(r.error.code, "NOT_ENOUGH_HISTORY");
  assert.match(r.error.try_next, /\(1wk, 1mo\).*RELIANCE\.NS/);
});

test("a stock that stopped trading carries a warning", async () => {
  const r = await Tool.run({ symbol: "TCS.NS", period: "1wk" }, fake({ "TCS.NS": chart(40, 1, 2, 30), "^NSEI": chart(90, 1, 2), "^CNXIT": chart(90, 1, 2) }));
  assert.match(r.warning, /2026-11-24/);
});

test("bad input returns an error with a next step", async () => {
  const cases = [[undefined, "MISSING_SYMBOL"], [{ symbol: "TCS" }, "BAD_SYMBOL"], [{ symbol: "Tata Motors" }, "BAD_SYMBOL"], [{ symbol: "500325" }, "NUMERIC_CODE"],
    [{ symbol: "500325.BO" }, "NUMERIC_CODE"], [{ symbol: "TCS.NS", period: "5y" }, "BAD_PERIOD"], [{ symbol: "TCS.NS", period: "toString" }, "BAD_PERIOD"], [{ symbol: "NOPE.NS" }, "UNKNOWN_SYMBOL"]];
  for (const [args, code] of cases) {
    const r = await Tool.run(args, fake({ "^NSEI": chart(40, 1, 2) }));
    assert.equal(r.ok, false);
    assert.equal(r.error.code, code);
    assert.ok(r.error.message && r.error.try_next);
  }
});

test("a Yahoo outage is reported, not estimated", async () => {
  const r = await Tool.run({ symbol: "TCS.NS" }, async () => { throw new Error("HTTP 503"); });
  assert.equal(r.error.code, "DATA_UNAVAILABLE");
});

test("going back a month clamps to the end of a shorter month", () => {
  assert.equal(Tool.startTarget("2026-03-31", "1mo"), "2026-02-28");
  assert.equal(Tool.startTarget("2028-02-29", "1y"), "2027-02-28");
});

test("sector lists have no stray entries", () => {
  for (const s of Bench.SECTORS) for (const m of s.members.split(" ")) assert.match(m, /^[A-Z0-9&-]+$/);
});

test("the market index follows company size, on both exchanges", async () => {
  const idx = Object.fromEntries(["^NSEI", "^BSESN", "NIFTYMIDCAP150.NS", "NIFTYSMLCAP250.NS", "^CRSLDX", "^CNXPHARMA", "^CNXIT"].map((s) => [s, chart(40, 1, 2)]));
  const cases = [["TCS.NS", "Large cap", "Nifty 50"], ["TCS.BO", "Large cap", "Sensex"], ["DRREDDY.NS", "Mid cap", "Nifty Midcap 150"], ["DRREDDY.BO", "Mid cap", "Nifty Midcap 150"],
    ["DELHIVERY.NS", "Small cap", "Nifty Smallcap 250"], ["DELHIVERY.BO", "Small cap", "Nifty Smallcap 250"], ["JUSTLISTED.NS", null, "Nifty 500"]];
  for (const [symbol, size, name] of cases) {
    const r = await Tool.run({ symbol, period: "1mo" }, fake({ ...idx, [symbol]: chart(40, 1, 2) }));
    assert.deepEqual([r.size, r.market.name], [size, name], symbol);
  }
});

test("Nifty 500 steps in when the size index fails or is too short", async () => {
  for (const bad of [undefined, chart(5, 1, 2)]) {
    const r = await Tool.run({ symbol: "DELHIVERY.NS", period: "1mo" }, fake({ "DELHIVERY.NS": chart(40, 1, 2), "^CRSLDX": chart(40, 1, 2), ...(bad && { "NIFTYSMLCAP250.NS": bad }) }));
    assert.equal(r.market.name, "Nifty 500");
    assert.match(r.market.basis, /Nifty Smallcap 250/);
  }
});

test("wording stays clear when returns are negative", () => {
  const d = Tool.describe;
  assert.equal(d(-2.82, -3.45, "X"), "Fell 0.63 points less than X");
  assert.equal(d(-2.82, -0.27, "X"), "Fell 2.55 points more than X");
  assert.equal(d(3, 1.8, "X"), "Rose 1.20 points more than X");
  assert.equal(d(1, 3, "X"), "Rose 2.00 points less than X");
  assert.equal(d(1, -3, "X"), "Stock rose while X fell");
  assert.equal(d(0, -3, "X"), "Stock was flat while X fell");
  assert.equal(d(2, 2, "X"), "Moved the same as X");
});

test("company sizes come from AMFI's list, including tickers it gives for one exchange only", () => {
  const sizes = ["RELIANCE", "GAIL", "BOSCHLTD", "MCX", "NAVINFLUOR", "NOSUCHCO"].map(Bench.sizeOf);
  assert.deepEqual(sizes, ["large", "large", "mid", "mid", "small", null]);
});
