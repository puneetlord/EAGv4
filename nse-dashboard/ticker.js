"use strict";

/* The news-channel style banner above the chart. Items are added one by one while Gemini streams.
   Needs news.js, newsSchema.js and llm.js. */
const Ticker = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text != null) e.textContent = text; return e; };
  const SPEED = 70; // pixels per second
  const ARROW = { Positive: "▲", Negative: "▼", Neutral: "●" };
  const TONE = { Positive: "s-up", Negative: "s-down", Neutral: "s-flat" }; // not .up/.down: those colour all text

  let state = { quote: null, items: [], raw: false, headlines: [], ctl: null };

  const shortDate = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" });

  function status(text, tone) {
    const s = $("news-status"); s.textContent = text || ""; s.className = "news-status" + (tone ? " " + tone : "");
  }

  function itemNode(it) {
    const a = el("a", "nt-item " + (it.raw ? "raw" : TONE[it.sentiment] + " imp-" + it.impact.toLowerCase()));
    if (it.url) { a.href = it.url; a.target = "_blank"; a.rel = "noopener noreferrer"; }
    if (!it.raw) {
      a.appendChild(el("span", "nt-imp", it.impact.toUpperCase()));
      a.appendChild(el("span", "nt-arrow", ARROW[it.sentiment]));
    }
    a.appendChild(el("span", "nt-date", shortDate(it.date)));
    a.appendChild(el("span", "nt-head", it.headline));
    if (it.summary) a.appendChild(el("span", "nt-sum", it.summary));
    if (it.source) a.appendChild(el("span", "nt-src", it.source));
    a.title = it.raw ? it.headline : it.sentiment + " sentiment, " + it.impact.toLowerCase() + " impact.\n" + it.summary + "\nWhy it matters: " + it.why_it_matters;
    return a;
  }

  function quoteNode(q) {
    const s = el("span", "nt-quote " + q.tone);
    s.append(el("b", null, q.label), el("span", null, q.price), el("span", "nt-chg", q.change));
    return s;
  }

  function fill(track, copy) {
    const frag = document.createDocumentFragment();
    if (state.quote) frag.appendChild(quoteNode(state.quote));
    for (const it of state.items) { frag.appendChild(el("span", "nt-sep", "◆")); frag.appendChild(itemNode(it)); }
    const box = el("span", "nt-copy"); box.appendChild(frag);
    if (copy) { box.setAttribute("aria-hidden", "true"); box.querySelectorAll("a").forEach((a) => (a.tabIndex = -1)); }
    track.appendChild(box);
  }

  function render() {
    const track = $("news-track"); if (!track) return;
    track.textContent = "";
    fill(track, false);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduce && state.items.length) {
      fill(track, true); // second copy makes the loop seamless
      const w = track.firstChild.getBoundingClientRect().width;
      track.style.animationDuration = Math.max(12, w / SPEED) + "s";
      track.classList.add("run");
    } else track.classList.remove("run");
    renderList();
  }

  function renderList() {
    const list = $("news-list"), ul = $("news-items");
    const shown = state.items.filter((x) => !x.raw);
    list.hidden = !shown.length;
    $("news-count").textContent = shown.length === 1 ? "Read the story" : "Read all " + shown.length + " stories";
    ul.textContent = "";
    for (const it of shown) {
      const li = el("li", "nl-item " + TONE[it.sentiment]);
      const top = el("div", "nl-top");
      top.append(el("span", "nl-badge imp-" + it.impact.toLowerCase(), it.impact + " impact"), el("span", "nl-sent", ARROW[it.sentiment] + " " + it.sentiment), el("span", "muted", shortDate(it.date) + (it.source ? " · " + it.source : "")));
      const h = it.url ? el("a", "nl-head", it.headline) : el("span", "nl-head", it.headline);
      if (it.url) { h.href = it.url; h.target = "_blank"; h.rel = "noopener noreferrer"; }
      li.append(top, h, el("p", null, it.summary), el("p", "nl-why", "Why it matters: " + it.why_it_matters));
      ul.appendChild(li);
    }
  }

  function reset() {
    if (state.ctl) state.ctl.abort();
    state = { quote: null, items: [], raw: false, headlines: [], ctl: null };
    const box = $("news"); if (box) box.hidden = true;
    const t = $("news-track"); if (t) { t.textContent = ""; t.classList.remove("run"); }
    status("");
  }

  function setQuote(q) { state.quote = q; $("news").hidden = false; render(); }

  /* Show plain headlines when the AI step is not available, so the banner is still useful. */
  function showRaw() {
    state.items = state.headlines.slice(0, 10).map((h) => ({ raw: true, date: h.date, headline: h.title, source: h.source, url: h.url }));
    render();
  }

  function withSource(it) {
    const h = state.headlines.find((x) => x.id === it.id) || {};
    return Object.assign({}, it, { url: h.url, source: h.source });
  }

  /* company: display name, symbol: base symbol (RELIANCE), yahooSymbol: RELIANCE.NS */
  async function load(company, symbol, yahooSymbol) {
    if (state.ctl) state.ctl.abort();
    const ctl = state.ctl = new AbortController(), live = () => state.ctl === ctl;
    state.items = []; $("news").hidden = false; render();
    status("Finding the latest headlines…");
    try {
      const { headlines, from } = await News.fetchHeadlines(company, yahooSymbol, ctl.signal);
      if (!live()) return;
      state.headlines = headlines;
      if (!headlines.length) { status("No news in the last two weeks", "muted"); return; }

      let env = {};
      try { env = await LLM.loadEnv(); } catch (e) { /* no .env file */ }
      if (!live()) return;
      if (!env.GEMINI_API_KEY) { showRaw(); status("Headlines only: add GEMINI_API_KEY to .env for AI sentiment", "warn"); return; }
      const model = env.GEMINI_MODEL || LLM.DEFAULT_MODEL;

      status(model + " is reading " + headlines.length + " headlines from " + from + "…", "busy");
      const res = await LLM.analyseNews({
        apiKey: env.GEMINI_API_KEY, model, company, symbol, headlines, signal: ctl.signal,
        onAttempt: (n, errs) => {
          if (!live() || n === 1) return;
          state.items = []; render();
          status("Reply failed checks (" + errs[0] + "). Retrying once…", "warn");
        },
        onItem: (it) => {
          if (!live()) return;
          state.items.push(withSource(it)); render();
          status("Streaming from " + model + ": " + state.items.length + " so far…", "busy");
        }
      });
      if (!live()) return;
      const last = res.attempts[res.attempts.length - 1], secs = (res.attempts.reduce((s, a) => s + a.ms, 0) / 1000).toFixed(1);
      if (res.ok) {
        state.items = res.items.map(withSource); render();
        const retried = res.attempts.length > 1 ? ", fixed on retry" : "";
        status(res.items.length ? res.items.length + " stories · " + model + " · " + secs + " s" + retried : "No price-moving news found · " + model, "ok");
      } else {
        showRaw();
        status("AI reply failed checks twice (" + (last.errors[0] || "unknown") + "). Showing plain headlines.", "warn");
      }
    } catch (e) {
      if (!live() || (e && e.name === "AbortError")) return;
      if (state.headlines.length) showRaw();
      status("News unavailable: " + (e.message || e), "warn");
    }
  }

  return { reset, setQuote, load };
})();
