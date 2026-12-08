"use strict";

/* Type-ahead for a search box. Needs market.js. Works with the mouse, the keyboard (Up, Down, Enter, Esc) and touch.
   opts.onPick(group, allGroups) runs when a suggestion is chosen.
   opts.recent shows recent searches when the box is focused and empty. opts.inline puts the list in the page flow (popup). */
function attachSuggest(input, opts) {
  const { onPick, inline = false, recent = false } = opts;
  const wrap = document.createElement("div");
  wrap.className = "suggest-wrap" + (inline ? " inline" : "");
  input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
  const list = document.createElement("ul");
  list.className = "suggest"; list.id = "suggest-" + Math.random().toString(36).slice(2, 8); list.setAttribute("role", "listbox"); list.hidden = true;
  wrap.appendChild(list);
  input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false"); input.setAttribute("aria-controls", list.id); input.setAttribute("autocomplete", "off");

  let items = [], active = -1, seq = 0, timer = null, ctl = null;
  const cache = new Map();

  function close() {
    seq++; clearTimeout(timer); if (ctl) ctl.abort();
    list.hidden = true; items = []; active = -1;
    input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
  }
  function setActive(i) {
    const opts2 = [...list.querySelectorAll('[role="option"]')];
    opts2.forEach((o, k) => o.setAttribute("aria-selected", String(k === i)));
    active = i;
    if (i >= 0) { input.setAttribute("aria-activedescendant", opts2[i].id); opts2[i].scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  }
  function pick(i) {
    const g = items[i]; if (!g) return;
    const all = items.slice(); close(); onPick(g, all);
  }

  function highlight(text, q) {
    const span = document.createElement("span");
    const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (at < 0) { span.textContent = text; return span; }
    span.append(document.createTextNode(text.slice(0, at)));
    const m = document.createElement("mark"); m.textContent = text.slice(at, at + q.length);
    span.append(m, document.createTextNode(text.slice(at + q.length)));
    return span;
  }
  function row(cls, text) { const li = document.createElement("li"); li.className = cls; li.setAttribute("role", "presentation"); li.textContent = text; return li; }

  function show(groups, o) {
    list.textContent = ""; items = groups; active = -1;
    if (o.head) list.appendChild(row("sg-head", o.head));
    if (o.note) list.appendChild(row("sg-note", "No exact match. Showing closest matches for \u201c" + o.note + "\u201d."));
    if (!groups.length) list.appendChild(row("sg-note", "No NSE or BSE company matches \u201c" + (o.q || "") + "\u201d yet."));
    groups.forEach((g, i) => {
      const li = document.createElement("li");
      li.id = list.id + "-" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", "false");
      const main = document.createElement("span"); main.className = "sg-main";
      const nm = document.createElement("span"); nm.className = "sg-name"; nm.appendChild(highlight(g.name, o.q || ""));
      const sym = document.createElement("span"); sym.className = "sg-sym"; sym.appendChild(highlight(baseOf(g.listings.NSE || g.listings.BSE), o.q || ""));
      main.append(nm, sym);
      const ex = document.createElement("span"); ex.className = "sg-ex";
      ["NSE", "BSE"].forEach((e) => { if (g.listings[e]) { const b = document.createElement("span"); b.className = (e === "NSE" ? "nse-badge" : "bse-badge") + " sm"; b.textContent = e; ex.appendChild(b); } });
      li.append(main, ex);
      li.addEventListener("click", () => pick(i));
      li.addEventListener("mousemove", () => { if (active !== i) setActive(i); });
      list.appendChild(li);
    });
    list.hidden = false; input.setAttribute("aria-expanded", "true");
  }

  async function query(q) {
    const my = ++seq; if (ctl) ctl.abort();
    const key = q.toLowerCase();
    let res = cache.get(key);
    if (!res) {
      ctl = new AbortController();
      try { res = await suggestCompanies(q, ctl.signal); cache.set(key, res); }
      catch (e) { if (my === seq && !(e && e.name === "AbortError")) close(); return; }
    }
    if (my !== seq) return;
    show(res.groups, { q, note: res.note });
  }

  function showRecent() {
    try {
      chrome.storage.local.get({ recent: [] }, ({ recent: r }) => {
        if (input.value.trim() || !r.length || document.activeElement !== input) return;
        show(r.slice(0, 5).map((x) => groupFromSymbol(x.symbol, x.name)), { head: "Recent searches" });
      });
    } catch (e) { /* storage unavailable */ }
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { if (!q && recent) showRecent(); else close(); return; }
    timer = setTimeout(() => query(q), 180);
  });
  input.addEventListener("focus", () => {
    const q = input.value.trim();
    if (!q && recent) showRecent(); else if (q.length >= 2) query(q);
  });
  input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("keydown", (e) => {
    if (list.hidden) { if (e.key === "ArrowDown" && input.value.trim().length >= 2) query(input.value.trim()); return; }
    if (e.key === "ArrowDown" && items.length) { e.preventDefault(); setActive((active + 1) % items.length); }
    else if (e.key === "ArrowUp" && items.length) { e.preventDefault(); setActive((active - 1 + items.length) % items.length); }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { close(); }
    else if (e.key === "Tab") { close(); }
  });
  list.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the box while clicking a suggestion
  if (input.form) input.form.addEventListener("submit", close);
}
