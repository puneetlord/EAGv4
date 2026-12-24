"use strict";

/* Offline checks with made-up prices, news and model replies. Run: node --test tests/detective.test.js */
const test = require("node:test"), assert = require("node:assert/strict");
const Tools = require("../nse-dashboard/detectiveTools.js"), Agent = require("../nse-dashboard/detectiveAgent.js");

const DAY = 86400, END = Date.UTC(2026, 11, 24, 3, 45) / 1000, DATE = "2026-12-24";
/* 40 daily closes ending 2026-12-24 that swing by 1%, with a last-day move of `last` percent */
function chart(last, events) {
  const timestamp = [], close = [];
  for (let i = 0; i < 40; i++) { timestamp.push(END - (39 - i) * DAY); close.push(i % 2 ? 101 : 100); }
  close[39] = close[38] * (1 + last / 100);
  const volume = close.map((_, i) => (i === 39 ? 3000 : 1000));
  return { chart: { result: [{ meta: { gmtoffset: 19800, longName: "Tata Consultancy Services Limited" }, timestamp, events, indicators: { quote: [{ close, open: close, volume }] } }] } };
}
const news = (...titles) => async () => ({ headlines: titles.map((title, i) => ({ date: DATE, title, source: "Paper", url: "https://example.com/" + title + i })), opinions: 0 });
function makeCase({ stock = -8, market = -0.3, sector = -0.5, events, searchNews = news("TCS loses big contract") } = {}) {
  const charts = { "TCS.NS": chart(stock, events), "^NSEI": chart(market), "^CNXIT": chart(sector) };
  const fetchJson = async (p) => { const c = charts[decodeURIComponent(p.match(/chart\/([^?]+)/)[1])]; if (!c) throw new Error("HTTP 404"); return c; };
  return Tools.createCase({ fetchJson, searchNews, now: () => Date.UTC(2026, 11, 25) });
}
const args = { symbol: "TCS.NS", date: DATE };
const ready = async (c) => { await c.run("get_day_facts", args); await c.run("compare_day_with_benchmarks", args); await c.run("search_news_near_day", { ...args, scope: "company" }); return c; };
const verdict = (over) => ({ cause: "company_news", confidence: "High", verdict: "The 8% fall coincided with a lost contract.", evidence: [{ fact: "It fell 8%.", sources: ["E1"] }, { fact: "A contract was lost.", sources: ["N1"] }], ...over });
const code = (r) => r.error && r.error.code;

test("facts: change, typical move, volume and previous session", async () => {
  const r = await makeCase().run("get_day_facts", args);
  assert.deepEqual([r.change_pct, r.previous_session, r.volume_vs_average, r.evidence_id], [-8, "2026-12-23", 3, "E1"]);
  assert.ok(r.typical_daily_move_pct > 0.9 && r.typical_daily_move_pct < 1.1);
  assert.equal(r.corporate_action, null);
});

test("facts: an ex-dividend day is reported", async () => {
  const r = await makeCase({ events: { dividends: { x: { amount: 11, date: END } } } }).run("get_day_facts", args);
  assert.match(r.corporate_action, /ex-dividend: ₹11/);
});

test("errors say what to try next", async () => {
  const c = makeCase();
  const closed = await c.run("get_day_facts", { ...args, date: "2026-12-26" });
  assert.equal(code(closed), "NOT_A_TRADING_DAY"); assert.match(closed.error.try_next, /2026-12-24/);
  assert.equal(code(await c.run("get_day_facts", { ...args, date: "2026-02-30" })), "BAD_DATE");
  assert.equal(code(await c.run("get_day_facts", { ...args, symbol: "TCS" })), "BAD_SYMBOL");
  assert.equal(code(await c.run("get_day_facts", { ...args, symbol: "NOPE.NS" })), "UNKNOWN_SYMBOL");
  assert.equal(code(await c.run("guess", {})), "UNKNOWN_TOOL");
  const none = await makeCase({ searchNews: news() }).run("search_news_near_day", { ...args, scope: "company" });
  assert.equal(code(none), "NO_NEWS_FOUND"); assert.match(none.error.try_next, /Widen/);
});

test("the pattern tells company, sector and market moves apart", async () => {
  assert.equal(Tools.patternOf(-8, -0.3, -0.5), "company_specific");
  assert.equal(Tools.patternOf(-8, -0.3, -5), "sector_wide");
  assert.equal(Tools.patternOf(-4, -3, -3.5), "market_wide");
  assert.equal(Tools.patternOf(-4, 3, 3), "company_specific");
  const r = await makeCase({ sector: -5 }).run("compare_day_with_benchmarks", args);
  assert.deepEqual([r.pattern, r.market.name, r.sector.name, r.sector.change_pct], ["sector_wide", "Nifty 50", "Nifty IT", -5]);
});

test("a supported verdict closes the case", async () => {
  const r = await (await ready(makeCase())).run("close_case", verdict());
  assert.equal(r.closed, true);
});

test("an unsupported verdict is sent back", async () => {
  assert.equal(code(await makeCase().run("close_case", verdict())), "CASE_NOT_READY");
  const c = await ready(makeCase()), close = (over) => c.run("close_case", verdict(over)).then(code);
  assert.equal(await close({ verdict: "It fell 9.7%." }), "UNSUPPORTED_NUMBER");
  assert.equal(await close({ evidence: [{ fact: "It fell.", sources: ["N9"] }] }), "UNKNOWN_SOURCE");
  assert.equal(await close({ evidence: [{ fact: "It fell.", sources: [] }] }), "NO_SOURCE");
  assert.equal(await close({ evidence: [{ fact: "It fell.", sources: ["E1"] }] }), "NO_HEADLINE");
  assert.equal(await close({ verdict: "It fell because of a lost contract." }), "CAUSE_CLAIMED");
  assert.equal(await close({ cause: "ordinary_day" }), "NOT_ORDINARY");
  assert.equal(await close({ cause: "corporate_action" }), "NO_CORPORATE_ACTION");
  assert.equal(await close({ cause: "no_clear_reason" }), "CONFIDENCE_TOO_HIGH");
});

test("a small move is filed as an ordinary day, whatever the headlines say", async () => {
  const c = await ready(makeCase({ stock: 0.3 })), quiet = { verdict: "It rose 0.3%, a normal day." , evidence: [{ fact: "It rose 0.3%.", sources: ["E1", "N1"] }] };
  assert.equal(code(await c.run("close_case", verdict(quiet))), "ORDINARY_DAY");
  assert.equal((await c.run("close_case", verdict({ ...quiet, cause: "ordinary_day" }))).closed, true);
});

/* A stand-in for Gemini that plays back fixed tool calls and records what it was sent. */
function script(...calls) {
  const sent = [];
  const generate = async ({ contents, allowed }) => {
    sent.push({ messages: contents.length, allowed });
    const [name, a] = calls[Math.min(sent.length, calls.length) - 1];
    return { content: { role: "model", parts: [{ functionCall: { id: "c" + sent.length, name, args: a }, thoughtSignature: "sig" }] }, usage: {} };
  };
  return { generate, sent };
}
const opts = { apiKey: "secret-key", company: "TCS", symbol: "TCS.NS", date: DATE };

test("the loop sends the whole history each time and stops at the verdict", async () => {
  const s = script(["get_day_facts", args], ["compare_day_with_benchmarks", args], ["search_news_near_day", { ...args, scope: "company" }], ["close_case", verdict({ verdict: "It fell 9.7%." })], ["close_case", verdict()]);
  const events = [], r = await Agent.investigate({ ...opts, generate: s.generate, caseFile: makeCase(), onEvent: (e) => events.push(e.type) });
  assert.equal(r.ok, true);
  assert.deepEqual(s.sent.map((x) => x.messages), [1, 3, 5, 7, 9]);
  assert.equal(events.filter((e) => e === "result").length, 5);
  const md = Agent.logToMarkdown(r.log);
  assert.match(md, /UNSUPPORTED_NUMBER/); assert.match(md, /Final result/); assert.ok(!md.includes("secret-key"));
});

test("the loop gives up after the last round, which only allows close_case", async () => {
  const s = script(["get_day_facts", args]);
  const r = await Agent.investigate({ ...opts, generate: s.generate, caseFile: makeCase() });
  assert.equal(r.ok, false); assert.equal(s.sent.length, Agent.MAX_ROUNDS);
  assert.deepEqual(s.sent.at(-1).allowed, ["close_case"]);
});
