"use strict";

/* Baseline task set for Assignment 2: run the news-banner job on two models and write a results table.
   Uses the same code as the extension (news.js, newsSchema.js, llm.js) and the key in nse-dashboard/.env.

   node bench/run_bench.js                      # both default models, reuses bench/tasks.json if present
   node bench/run_bench.js --refresh            # fetch fresh headlines first
   node bench/run_bench.js --report             # rebuild results.md and results.csv from results.json
   node bench/run_bench.js gemini-3.5-flash-lite gemini-3.1-flash-lite

   Every model sees the same saved headlines, so the comparison is fair. */
const fs = require("fs"), path = require("path");
const News = require("../nse-dashboard/news.js");
const LLM = require("../nse-dashboard/llm.js");

const COMPANIES = [
  ["Reliance Industries", "RELIANCE.NS"],
  ["Tata Consultancy Services", "TCS.NS"],
  ["HDFC Bank", "HDFCBANK.NS"],
  ["Infosys", "INFY.NS"],
  ["ICICI Bank", "ICICIBANK.NS"],
  ["Tata Motors", "TMPV.NS"],
  ["Adani Enterprises", "ADANIENT.NS"],
  ["Eternal (Zomato)", "ETERNAL.NS"],
  ["ITC", "ITC.NS"],
  ["One 97 Communications (Paytm)", "PAYTM.NS"]
];
const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const TASKS = path.join(__dirname, "tasks.json");
const PAUSE_MS = 4000; // stay under free-tier requests-per-minute limits
const TIMEOUT_MS = 90000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pctOf = (n, d) => (d ? Math.round((n / d) * 100) + "%" : "n/a");

async function loadTasks(refresh) {
  if (!refresh && fs.existsSync(TASKS)) return JSON.parse(fs.readFileSync(TASKS, "utf8"));
  const tasks = [];
  for (const [company, symbol] of COMPANIES) {
    const { headlines, from } = await News.fetchHeadlines(company, symbol);
    console.log("headlines", company, headlines.length, "from", from);
    tasks.push({ company, symbol: symbol.replace(/\.NS$/, ""), from, fetched: new Date().toISOString(), headlines });
  }
  fs.writeFileSync(TASKS, JSON.stringify(tasks, null, 2));
  return tasks;
}

async function runOne(apiKey, model, task) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const t0 = Date.now();
  let firstItemMs = null, streamed = 0;
  try {
    const res = await LLM.analyseNews({
      apiKey, model, company: task.company, symbol: task.symbol, headlines: task.headlines, signal: ctl.signal,
      onItem: () => { streamed++; if (firstItemMs == null) firstItemMs = Date.now() - t0; }
    });
    const a1 = res.attempts[0];
    return {
      company: task.company, ok: res.ok, firstJson: a1.jsonOk, firstValid: a1.ok, retried: res.attempts.length > 1,
      errors: res.ok ? [] : res.attempts[res.attempts.length - 1].errors.slice(0, 3), firstErrors: a1.errors.slice(0, 3),
      items: res.items.length, streamed, firstItemMs, totalMs: Date.now() - t0, firstTokenMs: a1.firstTokenMs,
      inTok: res.attempts.reduce((s, a) => s + ((a.usage && a.usage.promptTokenCount) || 0), 0),
      outTok: res.attempts.reduce((s, a) => s + ((a.usage && ((a.usage.candidatesTokenCount || 0) + (a.usage.thoughtsTokenCount || 0))) || 0), 0),
      cost: res.attempts.reduce((s, a) => s + (a.cost || 0), 0),
      sample: res.ok ? res.items[0] || null : null
    };
  } catch (e) {
    return { company: task.company, ok: false, error: e.name === "AbortError" ? "timed out after " + TIMEOUT_MS / 1000 + " s" : e.message, totalMs: Date.now() - t0 };
  } finally { clearTimeout(timer); }
}

function summarise(model, rows) {
  const n = rows.length, done = rows.filter((r) => !r.error);
  return {
    model, tasks: n,
    success: rows.filter((r) => r.ok).length,
    firstJson: rows.filter((r) => r.firstJson).length,
    firstValid: rows.filter((r) => r.firstValid).length,
    retries: rows.filter((r) => r.retried).length,
    apiErrors: rows.filter((r) => r.error).length,
    firstItemMs: avg(done.map((r) => r.firstItemMs).filter((x) => x != null)),
    totalMs: avg(done.map((r) => r.totalMs)),
    inTok: done.reduce((s, r) => s + r.inTok, 0), outTok: done.reduce((s, r) => s + r.outTok, 0),
    cost: done.reduce((s, r) => s + r.cost, 0),
    retryReasons: rows.filter((r) => r.retried).map((r) => r.company + ": " + (r.firstErrors[0] || "unknown")),
    price: LLM.PRICES[model] || null
  };
}

function table(sums, tasks) {
  const sec = (ms) => (ms == null ? "n/a" : (ms / 1000).toFixed(2) + " s");
  const lines = [
    "# Assignment 2 results: AI news banner",
    "",
    "Run on " + new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC with `node bench/run_bench.js`.",
    "Task set: " + tasks.length + " NSE companies (" + tasks.map((t) => t.symbol).join(", ") + "). Each task sends the company's latest real headlines " +
      "(saved in `bench/tasks.json`, so both models see the same input) and asks for a JSON list that must pass `newsSchema.js`. " +
      "A failed reply is retried once with the validation errors.",
    "",
    "| Model | Success (valid after at most 1 retry) | Valid JSON, first try | Schema-valid, first try | Retries used | Avg time to first item | Avg total latency | Tokens in / out | Cost on free tier | Cost at paid list price |",
    "|---|---|---|---|---|---|---|---|---|---|"
  ];
  for (const s of sums) {
    lines.push("| " + [
      s.model, s.success + "/" + s.tasks + " (" + pctOf(s.success, s.tasks) + ")", pctOf(s.firstJson, s.tasks), pctOf(s.firstValid, s.tasks), s.retries,
      sec(s.firstItemMs), sec(s.totalMs), s.inTok + " / " + s.outTok, "$0.00",
      s.price ? "$" + s.cost.toFixed(5) + " total ($" + (s.cost / s.tasks).toFixed(6) + " per task)" : "price unknown"
    ].join(" | ") + " |");
  }
  lines.push("",
    "Notes",
    "",
    "- Success means the final reply parsed as JSON and passed every check: required fields, sentiment and impact enums, `id` pointing at a real input headline, `date` matching that headline (within a day), word limits, no repeated ids, at most 8 items.",
    "- Valid JSON, first try counts replies that `JSON.parse` accepted before any retry. Gemini's `responseSchema` makes this close to 100%, so the schema check is what catches real mistakes.",
    "- Latency is wall-clock time from sending the request; time to first item is when the first complete, valid item could be shown in the banner while streaming.",
    "- Paid list prices used (USD per 1M tokens, input / output): " + sums.filter((s) => s.price).map((s) => s.model + " $" + s.price.in + " / $" + s.price.out).join("; ") + ". Check https://ai.google.dev/gemini-api/docs/pricing before quoting them.",
    ...sums.filter((s) => s.retryReasons.length).map((s) => "- Retries on " + s.model + " (all fixed by the one retry: " + s.success + "/" + s.tasks + " succeeded): " + s.retryReasons.join("; ") + "."),
    "- API errors (rate limits, timeouts) count as failures: " + sums.map((s) => s.model + " " + s.apiErrors).join(", ") + ".",
    "");
  return lines.join("\n");
}

/* Same numbers as the table, one row per model, for spreadsheets. */
function csv(sums) {
  const q = (v) => (/[",\n]/.test(String(v)) ? "\"" + String(v).replace(/"/g, "\"\"") + "\"" : String(v));
  const rows = [["model", "tasks", "success", "success_rate_pct", "valid_json_first_try_pct", "schema_valid_first_try_pct", "retries_used", "api_errors",
    "avg_time_to_first_item_s", "avg_total_latency_s", "tokens_in", "tokens_out", "cost_free_tier_usd", "cost_paid_list_price_total_usd", "cost_paid_list_price_per_task_usd"]];
  for (const s of sums) {
    const p = (n) => Math.round((n / s.tasks) * 100);
    rows.push([s.model, s.tasks, s.success, p(s.success), p(s.firstJson), p(s.firstValid), s.retries, s.apiErrors,
      s.firstItemMs == null ? "" : (s.firstItemMs / 1000).toFixed(2), (s.totalMs / 1000).toFixed(2), s.inTok, s.outTok, "0",
      s.price ? s.cost.toFixed(5) : "", s.price ? (s.cost / s.tasks).toFixed(6) : ""]);
  }
  return rows.map((r) => r.map(q).join(",")).join("\n") + "\n";
}

if (require.main !== module) { module.exports = { summarise, table, csv }; return; }

(async () => {
  const args = process.argv.slice(2);
  const refresh = args.includes("--refresh");
  if (args.includes("--report")) { // rebuild results.md from results.json without calling the API
    const saved = JSON.parse(fs.readFileSync(path.join(__dirname, "results.json"), "utf8"));
    const sums = Object.entries(saved.runs).map(([m, rows]) => summarise(m, rows));
    fs.writeFileSync(path.join(__dirname, "results.md"), table(sums, await loadTasks(false)));
    fs.writeFileSync(path.join(__dirname, "results.csv"), csv(sums));
    return console.log("results.md and results.csv rebuilt");
  }
  const models = args.filter((a) => !a.startsWith("--"));
  const env = await LLM.loadEnv();
  if (!env.GEMINI_API_KEY) throw new Error("Put GEMINI_API_KEY in nse-dashboard/.env first");
  const tasks = await loadTasks(refresh);
  const all = {}, sums = [];
  for (const model of models.length ? models : DEFAULT_MODELS) {
    const rows = [];
    for (const task of tasks) {
      const r = await runOne(env.GEMINI_API_KEY, model, task);
      console.log(model.padEnd(24), task.company.padEnd(32), r.ok ? "ok " : "BAD", r.error || (r.retried ? "retried" : ""), (r.totalMs / 1000).toFixed(1) + " s");
      rows.push(r);
      await sleep(PAUSE_MS);
    }
    all[model] = rows; sums.push(summarise(model, rows));
  }
  fs.writeFileSync(path.join(__dirname, "results.json"), JSON.stringify({ summary: sums, runs: all }, null, 2));
  fs.writeFileSync(path.join(__dirname, "results.md"), table(sums, tasks));
  fs.writeFileSync(path.join(__dirname, "results.csv"), csv(sums));
  console.log("\n" + table(sums, tasks));
})().catch((e) => { console.error(e.message); process.exit(1); });
