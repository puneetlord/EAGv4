"use strict";

/* Runs the Chart Detective on live prices, news and Gemini, and saves the log.
   Run: node tests/detective.live.js TCS.NS 2026-06-03 "Tata Consultancy Services" */
const fs = require("fs"), path = require("path");
const LLM = require("../nse-dashboard/llm.js"), Agent = require("../nse-dashboard/detectiveAgent.js");
const [symbol, date, company = symbol] = process.argv.slice(2);

(async () => {
  const env = await LLM.loadEnv();
  const onEvent = (e) => {
    if (e.type === "clue") console.log("clue", e.name, JSON.stringify(e.result).slice(0, 500));
    if (e.type === "call") console.log(`\n[${e.round}] ${e.name}`, JSON.stringify(e.args));
    if (e.type === "result") console.log("   ->", JSON.stringify(e.result).slice(0, 700));
    if (e.type === "waiting") console.log(`   waiting ${e.seconds}s for Gemini`);
  };
  const save = (log) => {
    const dir = path.join(__dirname, "..", "logs"), file = path.join(dir, `${symbol.replace(/\W/g, "_")}_${date}.md`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Agent.logToMarkdown(log));
    console.log("\nLog saved to", file);
  };
  const r = await Agent.investigate({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, company, symbol, date, onEvent });
  console.log("\nVERDICT", JSON.stringify(r.verdict, null, 2));
  save(r.log);
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
