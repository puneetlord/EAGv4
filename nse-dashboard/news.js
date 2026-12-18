"use strict";

/* Real, recent headlines for a company. Google News RSS first, then Bing News RSS, then Yahoo Finance news.
   Works in the dashboard page and in Node 18+ (bench/run_bench.js), so it parses RSS with plain string code. */
(function (root) {
  const MAX_HEADLINES = 15;
  const MAX_AGE_DAYS = 14;

  const decode = (s) => s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&").trim();
  const tag = (xml, name) => { const m = xml.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">")); return m ? decode(m[1]) : ""; };

  /* The date in India (UTC+5:30), as YYYY-MM-DD, since that is the market these headlines are about. */
  const istDate = (ms) => new Date(ms + 330 * 60000).toISOString().slice(0, 10);

  /* Analyst and broker calls, target prices and stock-tip lists are opinions about the share, not news about the
     company, and could mislead an investor, so they are dropped before the AI step. The prompt also tells the model
     to skip any that slip through. */
  const OPINION = new RegExp([
    "\\b(buy|sell|hold|accumulate|reduce|add|neutral|overweight|underweight|outperform|underperform|equal[- ]weight)\\b[^.]{0,40}\\b(rating|call|recommendation|stance)",
    "\\b(rating|call)s?\\b[^.]{0,30}\\b(buy|sell|hold|accumulate|outperform|underperform)\\b",
    "\\b(target price|price target|\\btarget of|tp of|upgrades?|downgrades?|upgraded|downgraded|initiates coverage)\\b",
    "\\b(analysts?|brokerages?|broking|research house|street)\\b",
    "\\b(upside|downside) (of|potential|risk|seen|to)\\b|\\bsees? (upside|downside)\\b",
    "\\bstocks? (to|you should) (buy|sell|watch|pick|bet on|add)\\b|\\b(top|stock) picks?\\b|\\bshould you (buy|sell|hold)\\b|\\bbuy or sell\\b|\\b(buy|sell)\\?",
    "\\b(CLSA|Jefferies|Nomura|Macquarie|Bernstein|Motilal Oswal|Morgan Stanley|Goldman Sachs|JPMorgan|Citi|UBS|HSBC|Kotak Institutional|JM Financial|Nuvama|ICICI Securities|HDFC Securities|Emkay|Axis Securities|Prabhudas Lilladher|Anand Rathi|Sharekhan|InCred|Elara)\\b[^.]{0,40}\\b(says|sees|expects|rates|values|maintains|retains|initiates|upgrades|downgrades|bullish|bearish|target|buy|sell)\\b"
  ].join("|"), "i");
  const isOpinion = (title) => OPINION.test(title);

  /* "Reliance Industries Limited" -> "Reliance Industries" so the news search is not too narrow. */
  const cleanName = (n) => (n || "").replace(/\b(limited|ltd)\b\.?/gi, "").replace(/[.,]+$/g, "").replace(/\s+/g, " ").trim();

  async function googleNews(company, signal) {
    const q = "\"" + cleanName(company) + "\" when:" + MAX_AGE_DAYS + "d";
    const url = "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl=en-IN&gl=IN&ceid=IN:en";
    const r = await fetch(url, signal ? { signal } : undefined);
    if (!r.ok) throw new Error("Google News HTTP " + r.status);
    const xml = await r.text();
    const out = [];
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const it = m[1], source = tag(it, "source");
      let title = tag(it, "title");
      if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
      const t = Date.parse(tag(it, "pubDate"));
      if (title && !isNaN(t)) out.push({ title, source, url: tag(it, "link"), time: t });
    }
    return out;
  }

  async function bingNews(company, signal) {
    const url = "https://www.bing.com/news/search?q=" + encodeURIComponent("\"" + cleanName(company) + "\"") + "&format=rss&mkt=en-IN";
    const r = await fetch(url, signal ? { signal } : undefined);
    if (!r.ok) throw new Error("Bing News HTTP " + r.status);
    const xml = await r.text(), out = [];
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const it = m[1], t = Date.parse(tag(it, "pubDate"));
      let link = tag(it, "link");
      try { link = new URL(link).searchParams.get("url") || link; } catch (e) { /* keep Bing's link */ }
      const title = tag(it, "title");
      if (title && !isNaN(t)) out.push({ title, source: tag(it, "News:Source"), url: link, time: t });
    }
    return out;
  }

  async function yahooNews(symbol, signal) {
    const path = "/v1/finance/search?q=" + encodeURIComponent(symbol) + "&quotesCount=0&newsCount=15&lang=en-IN&region=IN";
    let last;
    for (const h of ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"]) {
      try {
        const r = await fetch(h + path, signal ? { signal } : undefined);
        if (!r.ok) { last = new Error("Yahoo HTTP " + r.status); continue; }
        const j = await r.json();
        return (j.news || []).map((n) => ({ title: n.title, source: n.publisher || "", url: n.link, time: (n.providerPublishTime || 0) * 1000 }));
      } catch (e) { if (e && e.name === "AbortError") throw e; last = e; }
    }
    throw last;
  }

  /* Returns { headlines: [{ id, date, title, source, url }], from } newest first, ids from 1. */
  async function fetchHeadlines(company, symbol, signal) {
    let list = [], from = "";
    const sources = [["Google News", () => googleNews(company, signal)], ["Bing News", () => bingNews(company, signal)]];
    if (symbol) sources.push(["Yahoo Finance", () => yahooNews(symbol, signal)]);
    for (const [name, get] of sources) {
      try { const got = await get(); if (got.length > list.length) { list = got; from = name; } }
      catch (e) { if (e && e.name === "AbortError") throw e; }
      if (list.length >= 5) break; // enough to work with
    }
    const cutoff = Date.now() - MAX_AGE_DAYS * 86400000, seen = new Set();
    const headlines = list
      .filter((h) => h.time >= cutoff && !isOpinion(h.title))
      .sort((a, b) => b.time - a.time)
      .filter((h) => { const k = h.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, MAX_HEADLINES)
      .map((h, i) => ({ id: i + 1, date: istDate(h.time), title: h.title, source: h.source, url: h.url }));
    return { headlines, from };
  }

  const api = { fetchHeadlines, cleanName, istDate, isOpinion };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.News = api;
})(typeof self !== "undefined" ? self : this);
