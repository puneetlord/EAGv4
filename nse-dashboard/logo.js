"use strict";

/* Company logo for the price card. Shows initials at once, then swaps in a real logo when one is found:
   1. the logo file on the company's Wikidata entry (served by Wikimedia Commons),
   2. else the favicon of the company's official website (from Wikidata), via Google's favicon service,
   3. else the initials stay. Results are cached in chrome.storage for 30 days. */
const Logo = (() => {
  const WD = "https://www.wikidata.org/w/api.php";
  const TTL = 30 * 24 * 3600 * 1000;
  const BUSINESS = /(company|bank|manufacturer|maker|conglomerate|business|enterprise|corporation|firm|automaker|insurer|lender|producer|provider|services|holding|group|financ|pharma|refin|airline|retailer|developer|cement|steel|power|energy|telecom|software|consult)/i;
  const STOP = new Set(["the", "of", "and", "limited", "ltd", "india", "indian"]);
  let token = 0;

  const words = (name) => (name || "").replace(/&/g, " ").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const cleanName = (name) => (name || "").replace(/\b(limited|ltd)\b\.?/gi, "").replace(/\s+/g, " ").trim();

  function initials(name) {
    const w = words(name).filter((x) => !STOP.has(x.toLowerCase()));
    const src = w.length ? w : words(name);
    return (src.length > 1 ? src[0][0] + src[1][0] : (src[0] || "?").slice(0, 2)).toUpperCase();
  }

  /* A stable colour per company, so the same stock always gets the same tile. */
  function hue(name) { let h = 0; for (const ch of name || "") h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }

  function setInitials(box, name) {
    box.textContent = initials(name);
    box.className = "logo initials";
    box.style.setProperty("--logo-h", hue(name));
  }

  async function wd(params) {
    const qs = new URLSearchParams(Object.assign({ format: "json", origin: "*" }, params));
    const r = await fetch(WD + "?" + qs, { headers: { "Api-User-Agent": "NSE-BSE-Dashboard/2.1 (browser extension)" } }); // Wikimedia asks scripts to name themselves
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  /* Wikidata entity for an Indian listed company, by name. */
  async function findEntity(name) {
    const clean = cleanName(name);
    const j = await wd({ action: "wbsearchentities", search: clean, language: "en", type: "item", limit: "7" });
    const first = (words(clean)[0] || "").toLowerCase();
    const hits = (j.search || []).filter((x) => (x.label || "").toLowerCase().startsWith(first) && BUSINESS.test(x.description || ""));
    hits.sort((a, b) => /india/i.test(b.description || "") - /india/i.test(a.description || ""));
    return hits[0] ? hits[0].id : null;
  }

  async function lookup(name) {
    const id = await findEntity(name);
    if (!id) return null;
    const j = await wd({ action: "wbgetentities", ids: id, props: "claims" });
    const claims = (j.entities && j.entities[id] && j.entities[id].claims) || {};
    const val = (p) => { const c = (claims[p] || [])[0]; return c && c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value; };
    const file = val("P154"), site = val("P856");
    const out = [];
    if (file) out.push("https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(file) + "?width=128");
    if (site) { try { out.push("https://www.google.com/s2/favicons?sz=128&domain=" + encodeURIComponent(new URL(site).hostname)); } catch (e) { /* bad url */ } }
    return out;
  }

  const cacheGet = (key) => new Promise((res) => {
    try { chrome.storage.local.get({ logos: {} }, ({ logos }) => { const v = logos[key]; res(v && Date.now() - v.at < TTL ? v : null); }); }
    catch (e) { res(null); }
  });
  const cachePut = (key, src) => {
    try { chrome.storage.local.get({ logos: {} }, ({ logos }) => { logos[key] = { src, at: Date.now() }; chrome.storage.local.set({ logos }); }); }
    catch (e) { /* storage unavailable */ }
  };

  /* Resolves with true if the picture loaded and is big enough to be a real logo (not a 16 px default icon). */
  const tryImage = (src) => new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img.naturalWidth >= 32 ? img : null);
    img.onerror = () => res(null);
    img.referrerPolicy = "no-referrer";
    img.src = src;
  });

  async function show(box, name, key) {
    const mine = ++token;
    setInitials(box, name);
    box.title = name;
    try {
      const cached = await cacheGet(key);
      let srcs = cached ? (cached.src ? [cached.src] : []) : await lookup(name);
      if (mine !== token) return;
      let used = null;
      for (const s of srcs || []) {
        const img = await tryImage(s);
        if (mine !== token) return;
        if (img) { used = s; img.alt = ""; box.textContent = ""; box.className = "logo pic"; box.appendChild(img); break; }
      }
      if (!cached) cachePut(key, used);
    } catch (e) { /* no network: initials stay */ }
  }

  return { show, initials };
})();
