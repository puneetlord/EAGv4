"use strict";

/* Monthly MF holdings job. Run it once a month, after the 10th, when fund houses have published the previous
   month's portfolios:

     node run.js                    latest month that should be published (last month after the 10th)
     node run.js 2026-11            a given month
     node run.js 2026-11 --no-download     rebuild from files already in raw/
     node run.js 2026-11 --only "HDFC|SBI" only these fund houses (download step)

   What it does:
     1. Downloads each fund house's monthly portfolio file(s) into raw/<YYYY-MM>/<fund house>/ (download.js).
        Fund houses the downloader cannot reach can be added by hand under raw/<YYYY-MM>/manual/<fund house>/.
        If the month before has no stored data yet, it is downloaded too, so buying and selling can be worked out.
     2. Reads every file and keeps Indian equity holdings by ISIN (parse.js).
     3. Adds them up per stock, per fund house and per scheme, and stores data/<YYYY-MM>.json.gz (build.js).
     4. Compares with earlier months and writes nse-dashboard/mf/<SYMBOL>.json for the MF Holdings tab.
   No LLM is involved: it is fixed-rule data processing. */
const fs = require("fs");
const path = require("path");
const { downloadMonth } = require("./download");
const { aggregateMonth, buildOutputs, loadMonth, monthKey, addMonths } = require("./build");

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };

function defaultMonth() {
  const now = new Date();
  return addMonths({ y: now.getFullYear(), m: now.getMonth() + 1 }, now.getDate() >= 10 ? -1 : -2);
}

async function nseList() {
  const f = path.join(__dirname, "data", "EQUITY_L.csv");
  const fresh = fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 20 * 864e5;
  if (fresh) return f;
  try {
    const r = await fetch("https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv", { headers: { "user-agent": "Mozilla/5.0" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, await r.text());
  } catch (e) {
    if (!fs.existsSync(f)) throw new Error("Could not download NSE's equity list (ISIN to symbol): " + e.message);
    console.log("  using the stored NSE equity list (download failed)");
  }
  return f;
}

async function month(m, download, only) {
  const raw = path.join(__dirname, "raw", monthKey(m));
  if (download) {
    console.log(`Downloading ${monthKey(m)} portfolios…`);
    const rep = await downloadMonth(m, raw, only);
    const got = rep.filter((r) => r.files);
    console.log(`  files from ${got.length} of ${rep.length} fund houses`);
    for (const r of rep.filter((x) => !x.files)) console.log(`    none: ${r.amc} (${r.note})`);
  }
  console.log(`Reading ${monthKey(m)} files…`);
  const agg = aggregateMonth(m, raw);
  console.log(`  ${Object.keys(agg.amcs).length} fund houses, ${Object.keys(agg.holdings).length} stocks held`);
  return agg;
}

(async () => {
  const m = args[0] && /^\d{4}-\d{2}$/.test(args[0]) ? { y: +args[0].slice(0, 4), m: +args[0].slice(5) } : defaultMonth();
  const download = !flag("--no-download"), only = opt("--only") ? new RegExp(opt("--only"), "i") : null;
  const csv = await nseList();
  await month(m, download, only);
  const p = addMonths(m, -1);
  if (!loadMonth(p)) await month(p, download, only);
  const idx = buildOutputs(m, csv);
  console.log(`Wrote ${idx.stocks} stock files to nse-dashboard/mf/ (months: ${idx.months.join(", ")})`);
})().catch((e) => { console.error("Failed:", e.message); process.exit(1); });
