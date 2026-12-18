"use strict";

/* Step 1: find and download every fund house's monthly portfolio file(s) for one month into raw/<YYYY-MM>/<AMC>/.
   Uses the Chrome installed on this computer (through playwright-core), because most AMC sites render their
   file lists with JavaScript and refuse plain scripted requests. Set CHROME_PATH if Chrome is somewhere else. */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");
const { SOURCES, matchesMonth } = require("./sources");

const FILE_RE = /\.(xlsx?|zip)(\?|$)/i;
const CHROME = process.env.CHROME_PATH || [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome"
].find((p) => fs.existsSync(p));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36";

const safe = (s) => s.replace(/[^A-Za-z0-9 ._-]/g, "_").trim();
const fileName = (url) => { let n = url.split("?")[0].split("/").pop(); try { n = decodeURIComponent(n); } catch (e) { /* keep */ } return safe(n).slice(-120); };

/* Render the page and collect file links from anchors, network traffic and JSON replies. */
async function discover(ctx, src, m) {
  const page = await ctx.newPage();
  const seen = new Set();
  const add = (u, base) => { try { const abs = new URL(u.replace(/\\\//g, "/").trim(), base || src.page).href; if (FILE_RE.test(abs)) seen.add(abs); } catch (e) { /* not a url */ } };
  page.on("response", async (r) => {
    const u = r.url(); if (FILE_RE.test(u)) add(u);
    const ct = r.headers()["content-type"] || "";
    if (/json/.test(ct)) { try { const t = await r.text(); (t.match(/[^"\s\\]+?\.(?:xlsx?|zip)(?:\?[^"\s\\]*)?/gi) || []).forEach((x) => add(x, u)); } catch (e) { /* body gone */ } }
  });
  try {
    await page.goto(src.page, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(7000);
    for (const h of await page.$$eval("a[href]", (as) => as.map((a) => a.href))) add(h);
    const html = await page.content();
    (html.match(/[^"'\s<>()\\]+\.(?:xlsx?|zip)(?:\?[^"'\s<>\\]*)?/gi) || []).forEach((x) => add(x, page.url()));
    if (src.custom) (await src.custom(page, m)).forEach((x) => add(x));
  } finally { /* keep the page open for downloads */ }
  return { page, urls: [...seen].filter((u) => matchesMonth(u, m, src.loose)) };
}

/* Fetch through the browser context (same cookies and fingerprint as the page); fall back to a real browser download. */
async function fetchFile(ctx, page, url, dest) {
  try {
    const r = await ctx.request.get(url, { headers: { referer: page.url(), "user-agent": UA }, timeout: 120000 });
    const body = await r.body();
    if (r.ok() && body.length > 500 && !/^\s*</.test(body.slice(0, 20).toString())) { fs.writeFileSync(dest, body); return true; }
  } catch (e) { /* try the browser */ }
  try {
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.evaluate((u) => { const a = document.createElement("a"); a.href = u; a.download = ""; document.body.appendChild(a); a.click(); }, url)
    ]);
    await dl.saveAs(dest); return true;
  } catch (e) { return false; }
}

const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);

async function downloadMonth(m, rawDir, only) {
  if (!CHROME) throw new Error("Google Chrome not found. Set CHROME_PATH to chrome.exe.");
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ userAgent: UA, acceptDownloads: true });
  const report = [];
  const list = SOURCES.filter((s) => !only || only.test(s.amc));
  let next = 0;
  const bar = (src) => { // one line per fund house: [██████░░░░] 12/45 fund houses, 140 files
    const last = report[report.length - 1], done = report.length, n = list.length, w = 20, f = Math.round((done / n) * w);
      const files = report.reduce((t, r) => t + (r.files || 0), 0);
      process.stdout.write(`  [${"█".repeat(f)}${"░".repeat(w - f)}] ${String(done).padStart(2)}/${n} fund houses, ${files} files  ${last.files ? "✓" : "·"} ${src.amc}${last.files ? "" : " (" + last.note + ")"}\n`);
  };
  async function worker() {
    while (next < list.length) {
      const src = list[next++], dir = path.join(rawDir, safe(src.amc));
      if (fs.existsSync(path.join(dir, ".done"))) { report.push({ amc: src.amc, files: fs.readdirSync(dir).length - 1, note: "already downloaded" }); bar(src); continue; }
      let page;
      try {
        const d = await withTimeout(discover(ctx, src, m), 120000, "page took too long"); page = d.page;
        if (!d.urls.length) { report.push({ amc: src.amc, files: 0, note: "no file for this month found on the page" }); continue; }
        fs.mkdirSync(dir, { recursive: true });
        let ok = 0;
        for (const u of d.urls) {
          const dest = path.join(dir, fileName(u));
          if (fs.existsSync(dest) || await withTimeout(fetchFile(ctx, page, u, dest), 180000, "download took too long").catch(() => false)) ok++;
        }
        if (ok === d.urls.length) fs.writeFileSync(path.join(dir, ".done"), new Date().toISOString());
        report.push({ amc: src.amc, files: ok, note: ok < d.urls.length ? `${d.urls.length - ok} of ${d.urls.length} downloads failed` : "" });
      } catch (e) {
        report.push({ amc: src.amc, files: 0, note: "page failed: " + e.message.split("\n")[0] });
      } finally { if (page) await page.close().catch(() => {}); }
      bar(src);
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  await browser.close();
  return report;
}

module.exports = { downloadMonth };
