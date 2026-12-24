"use strict";

/* The "case file" under the chart. Clicking a day starts the agent (detectiveAgent.js) and each step appears here live:
   in plain words by default, and at the end the verdict with its evidence. The "Show agent steps" switch (off by default)
   also shows why the agent took each step, the tool calls, the results and any errors. Those parts carry the class
   dev-only; dashboard.css hides them until the switch adds show-steps to the box. */
const DetectiveCard = (() => {
  const $id = (id) => document.getElementById(id);
  const box = $id("detective"), steps = $id("det-steps"), verdictBox = $id("det-verdict"), status = $id("det-status");
  const make = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text != null) e.textContent = text; return e; };
  const signed = (x) => (x > 0 ? "+" : "") + x.toFixed(2) + "%";
  const tone = (x) => (x > 0 ? "up" : x < 0 ? "down" : "flat");
  const longDay = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

  const plainDates = (text) => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => (isNaN(Date.parse(d)) ? d : longDay(d)));

  const TITLES = { day_facts: "Measure the day", benchmark_comparison: "Check the market and sector", search_news_near_day: "Search the news", check_peers: "Compare with rivals", find_similar_days: "Look at similar days in the past", close_case: "File the verdict" };
  const DOING = { check_peers: "Comparing with rivals…", find_similar_days: "Looking at similar days in the past…", search_news_near_day: "Looking through the news…", close_case: "Checking the evidence…" };
  const CAUSES = {
    company_news: "Company news that day", sector_move: "Moved with its sector", market_move: "Moved with the market",
    corporate_action: "Dividend or split", ordinary_day: "An ordinary day", no_clear_reason: "No clear reason found"
  };

  let listing = null; // { company, symbol, done: Map of date to { run, log } }
  let active = null;  // { date, index, ctl, log }

  /* One line that says what a tool result means. */
  function summary(name, r) {
    if (!r.ok) return `${r.error.message} Next: ${r.error.try_next}`;
    if (name === "day_facts") {
      const bits = [`${signed(r.change_pct)} in a day`];
      if (r.times_typical != null) bits.push(`${r.times_typical} times its usual daily move`);
      if (r.volume_vs_average != null) bits.push(`${r.volume_vs_average} times its normal trading volume`);
      return bits.join(", ") + "." + (r.corporate_action ? " " + r.corporate_action : "") + (r.warning ? " " + r.warning : "");
    }
    if (name === "benchmark_comparison") return [r.market, r.sector].filter(Boolean).map((x) => `${x.name} ${signed(x.change_pct)}`).join(", ") + ". " + r.pattern_meaning;
    if (name === "search_news_near_day") return `${r.headlines.length} ${r.scope} headlines from ${longDay(r.from)} to ${longDay(r.to)}.` + (r.left_out_analyst_opinions ? ` ${r.left_out_analyst_opinions} analyst opinions left out.` : "");
    if (name === "check_peers") return r.peers.map((p) => `${p.name.replace(/ (Limited|Ltd\.?)$/i, "")} ${signed(p.change_pct)}`).join(", ") + ". " +
      { rivals_moved_too: "Most rivals moved the same way.", mixed: "Some rivals moved the same way, but not most.", moved_alone: "None of these rivals had a similar move." }[r.pattern];
    if (name === "find_similar_days") return `${r.count} earlier ${r.looked_for} since ${longDay(r.since)}.` +
      (r.days_with_5_sessions_after ? ` In ${r.rose_over_next_5_sessions} of ${r.days_with_5_sessions_after}, the price was higher 5 trading days later. This is the past, not a prediction.` : "");
    return "Accepted: its sources and percentages are all in the case file.";
  }

  function raw(label, value) {
    const d = make("details", "det-raw dev-only"); d.append(make("summary", null, label), make("pre", null, JSON.stringify(value, null, 2)));
    return d;
  }

  function addCall({ name, args }) {
    const li = make("li", "det-step busy" + (name === "close_case" ? " dev-only" : "")), head = make("div", "det-step-head");
    head.append(make("strong", null, TITLES[name] || name), make("code", "dev-only", name));
    li.append(head);
    if (args.reason) li.append(make("p", "det-why dev-only", args.reason));
    const { reason, ...rest } = args;
    li.append(raw("Tool call", rest));
    steps.append(li);
  }

  /* A clue the plugin measured itself, before the agent starts. */
  function addClue({ name, result }) {
    const li = make("li", "det-step"), head = make("div", "det-step-head");
    head.append(make("strong", null, TITLES[name]), make("span", "muted dev-only", "Collected by the plugin, not chosen by the agent"));
    li.append(head); steps.append(li);
    addResult({ name, result }, []);
  }

  function addResult({ name, result }, headlines) {
    const li = steps.lastElementChild;
    li.classList.remove("busy"); li.classList.add(...(result.ok ? ["ok"] : ["bad", "dev-only"])); // customers don't need the agent's retries
    li.append(make("p", "det-found", summary(name, result)));
    if (result.ok && result.headlines) {
      const ul = make("ul", "det-news");
      result.headlines.slice(0, 4).forEach((h) => { const x = make("li"); x.append(make("span", "det-src dev-only", h.id), " ", articleLink(h.id, headlines, h.title), make("span", "muted", ` ${h.source}, ${longDay(h.date)}`)); ul.append(x); });
      li.append(ul);
    }
    li.append(raw(!result.ok ? "Error returned to the agent" : TITLES[name] && !li.querySelector("code") ? "Data" : "Tool result", result));
  }

  function articleLink(id, headlines, text, className) {
    const h = headlines.find((x) => x.id === id);
    if (!h || !/^https?:/.test(h.url)) return make("span", className, text);
    const a = make("a", className, text); a.href = h.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = `${h.title} (${h.source}, ${longDay(h.date)})`;
    return a;
  }

  /* Where a fact comes from: the newspaper's name with a link, plus the evidence id when the agent's steps are shown. */
  function source(id, headlines) {
    const h = headlines.find((x) => x.id === id);
    if (!h) { const s = make("span", "det-src dev-only", id); s.title = "From the tool result " + id + " in the steps below"; return s; }
    const a = articleLink(id, headlines, h.source || "Source", "det-src"); a.append(make("span", "dev-only", " " + id));
    return a;
  }

  function showVerdict(v, headlines) {
    verdictBox.textContent = "";
    const top = make("div", "det-stamp");
    top.append(make("strong", null, CAUSES[v.cause]), make("span", "det-conf c-" + v.confidence.toLowerCase(), v.confidence + " confidence"));
    const ul = make("ul", "det-evidence");
    v.evidence.forEach((e) => { const li = make("li", null, plainDates(e.fact) + " "); e.sources.forEach((id) => li.append(source(id, headlines), " ")); ul.append(li); });
    verdictBox.append(top, make("p", "det-text", plainDates(v.verdict)), ul,
      make("p", "det-caveat", "Headlines show what happened around the same time. They don't prove why the price moved. An AI wrote this verdict, and it is not investment advice."));
    verdictBox.hidden = false;
  }

  function setBusy(on) { $id("det-stop").hidden = !on; $id("det-again").hidden = on; $id("det-log").hidden = on || !active || !active.log; status.classList.toggle("busy", on); }

  function errorText(e) {
    if (e.status === 429) return e.daily ? "Gemini's free daily limit is used up. Try again tomorrow, or use another key." : "Gemini's per-minute limit was reached. Wait a minute, then press Investigate again.";
    if (e.status === 400 || e.status === 403) return "Gemini refused the request. Check the key and model in the .env file. (" + e.message + ")";
    return "The investigation stopped: " + (e.message || e);
  }

  /* index: position of the day in the loaded price rows */
  async function open(index, again) {
    if (!listing || !STATE || !STATE.rows[index]) return;
    const row = STATE.rows[index], prev = STATE.rows[index - 1], date = News.istDate(row.t);
    if (active && active.date === date && !again) { box.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
    if (active && active.ctl) active.ctl.abort();
    const mine = active = { date, index, ctl: new AbortController(), log: null }, { company, symbol, done } = listing;
    const live = () => active === mine;
    STATE.caseDay = index; drawChart(null);

    const change = prev ? (row.c / prev.c - 1) * 100 : null, title = $id("det-title");
    title.textContent = `${company}, ${longDay(date)} `;
    if (change != null) title.append(make("span", tone(change), signed(change)));
    steps.textContent = ""; verdictBox.hidden = true; status.textContent = ""; box.hidden = false;
    box.scrollIntoView({ behavior: "smooth", block: "start" });

    const saved = done.get(date);
    if (saved && !again) {
      mine.log = saved.log; mine.ctl = null;
      Object.entries(saved.log.clues).forEach(([name, result]) => addClue({ name, result }));
      saved.log.steps.forEach((s) => s.calls.forEach((c) => { addCall(c); addResult(c, saved.headlines); }));
      showVerdict(saved.verdict, saved.headlines); setBusy(false);
      return;
    }

    setBusy(true); status.textContent = "Measuring the day and checking the market…";
    let env = {};
    try { env = await LLM.loadEnv(); } catch (e) { /* handled below */ }
    if (!live()) return;
    if (!env.GEMINI_API_KEY) { status.textContent = "The detective needs a Gemini key. Add GEMINI_API_KEY to nse-dashboard/.env, then reload the extension."; mine.ctl = null; setBusy(false); return; }

    const caseFile = DetectiveTools.createCase({ symbol, date });
    try {
      const r = await DetectiveAgent.investigate({
        apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL, company, symbol, date, signal: mine.ctl.signal, caseFile,
        onEvent: (e) => {
          if (!live()) return;
          if (e.type === "thinking") status.textContent = "Thinking about what to check next…";
          if (e.type === "waiting") status.textContent = `Gemini is busy. Trying again in ${e.seconds} seconds…`;
          if (e.type === "clue") addClue(e);
          if (e.type === "call") { status.textContent = DOING[e.name] || "Working…"; addCall(e); }
          if (e.type === "result") addResult(e, caseFile.headlines);
        }
      });
      if (!live()) return;
      mine.log = r.log;
      if (r.ok) { done.set(date, r); showVerdict(r.verdict, r.headlines); status.textContent = ""; box.scrollIntoView({ behavior: "smooth", block: "start" }); }
      else status.textContent = "No verdict this time: the evidence didn't support a clear one. What was found is shown above.";
    } catch (e) {
      if (!live()) return;
      if (e.log) mine.log = e.log;
      const busy = steps.querySelector(".busy"); if (busy) busy.classList.remove("busy");
      status.textContent = e.name === "AbortError" ? "Stopped." : errorText(e);
    }
    mine.ctl = null; setBusy(false);
  }

  function close() {
    if (active && active.ctl) active.ctl.abort();
    active = null; box.hidden = true;
    if (STATE && STATE.caseDay != null) { STATE.caseDay = null; drawChart(null); }
  }

  /* Buttons for the biggest moves in the visible range, which also make the feature usable without a mouse. */
  function suggest() {
    const days = $id("det-days"), { rows, range } = STATE;
    days.textContent = "";
    rows.map((r, i) => ({ i, t: r.t, pct: i ? (r.c / rows[i - 1].c - 1) * 100 : 0 })).slice(-range)
      .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct)).slice(0, 4).sort((a, b) => a.i - b.i)
      .forEach((d) => {
        const b = make("button", "chip", longDay(News.istDate(d.t)) + " "); b.type = "button";
        b.append(make("span", tone(d.pct), signed(d.pct))); b.onclick = () => open(d.i); days.append(b);
      });
  }

  /* Called when a company or an exchange tab opens. */
  function show(company, symbol) { close(); listing = { company, symbol, done: new Map() }; suggest(); }

  const dev = $id("det-dev"), applyDev = () => box.classList.toggle("show-steps", dev.checked);
  dev.onchange = () => { applyDev(); try { chrome.storage.local.set({ showAgentSteps: dev.checked }); } catch (e) { /* storage unavailable */ } };
  try { chrome.storage.local.get({ showAgentSteps: false }, (v) => { dev.checked = v.showAgentSteps; applyDev(); }); } catch (e) { /* storage unavailable */ }

  $id("det-stop").onclick = () => active && active.ctl && active.ctl.abort();
  $id("det-again").onclick = () => active && open(active.index, true);
  $id("det-close").onclick = close;
  $id("det-log").onclick = () => {
    const url = URL.createObjectURL(new Blob([DetectiveAgent.logToMarkdown(active.log)], { type: "text/markdown" })), a = make("a");
    a.href = url; a.download = `${listing.symbol.replace(/\W/g, "_")}_${active.date}.md`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return { open, close, show, suggest };
})();
