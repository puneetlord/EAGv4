"use strict";

/* The JSON contract between the dashboard and the LLM, and the code that checks every reply against it.
   Loaded by the dashboard page (as a plain script) and by bench/run_bench.js (as a CommonJS module). */
(function (root) {
  const SENTIMENTS = ["Positive", "Negative", "Neutral"];
  const IMPACTS = ["High", "Medium", "Low"];
  const MAX_ITEMS = 8;
  const MAX_SUMMARY_WORDS = 40;
  const MAX_WHY_WORDS = 30;

  /* Sent to Gemini as generationConfig.responseSchema (Gemini's OpenAPI-style subset). */
  const RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
      items: {
        type: "ARRAY",
        description: "Most market-relevant headlines for the company, newest first. Empty if none are relevant.",
        items: {
          type: "OBJECT",
          properties: {
            id: { type: "INTEGER", description: "The number of the headline in the input list." },
            date: { type: "STRING", description: "Publication date of that headline, YYYY-MM-DD, copied from the input." },
            headline: { type: "STRING", description: "Short headline, at most 12 words." },
            sentiment: { type: "STRING", enum: SENTIMENTS, description: "Likely effect on the share price." },
            impact: { type: "STRING", enum: IMPACTS, description: "How much the news could move the share price." },
            summary: { type: "STRING", description: "One sentence, at most 40 words." },
            why_it_matters: { type: "STRING", description: "One sentence for an investor, at most 30 words." }
          },
          required: ["id", "date", "headline", "sentiment", "impact", "summary", "why_it_matters"],
          propertyOrdering: ["id", "date", "headline", "sentiment", "impact", "summary", "why_it_matters"]
        }
      }
    },
    required: ["items"]
  };

  const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
  const dayDiff = (a, b) => Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000;

  /* Check one item. headlines is the list sent to the model ({ id, date, ... }).
     Returns a list of error strings; empty means the item is valid. */
  function validateItem(it, headlines, where) {
    const at = where || "item";
    const errs = [];
    if (!it || typeof it !== "object" || Array.isArray(it)) return [at + " must be an object"];
    for (const k of RESPONSE_SCHEMA.properties.items.items.required) if (!(k in it)) errs.push(at + " is missing \"" + k + "\"");
    if (errs.length) return errs;
    const src = headlines.find((h) => h.id === it.id);
    if (!Number.isInteger(it.id)) errs.push(at + ".id must be an integer");
    else if (!src) errs.push(at + ".id " + it.id + " is not one of the input headline numbers");
    if (typeof it.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(it.date) || isNaN(Date.parse(it.date))) errs.push(at + ".date must be a date in YYYY-MM-DD form");
    else if (src && src.date && dayDiff(it.date, src.date) > 1) errs.push(at + ".date " + it.date + " does not match headline " + it.id + " (" + src.date + ")");
    for (const k of ["headline", "summary", "why_it_matters"]) {
      if (typeof it[k] !== "string" || !it[k].trim()) errs.push(at + "." + k + " must be a non-empty string");
    }
    if (!SENTIMENTS.includes(it.sentiment)) errs.push(at + ".sentiment must be one of " + SENTIMENTS.join(", "));
    if (!IMPACTS.includes(it.impact)) errs.push(at + ".impact must be one of " + IMPACTS.join(", "));
    if (typeof it.summary === "string" && words(it.summary) > MAX_SUMMARY_WORDS) errs.push(at + ".summary has " + words(it.summary) + " words, limit " + MAX_SUMMARY_WORDS);
    if (typeof it.why_it_matters === "string" && words(it.why_it_matters) > MAX_WHY_WORDS) errs.push(at + ".why_it_matters has " + words(it.why_it_matters) + " words, limit " + MAX_WHY_WORDS);
    return errs;
  }

  /* Check a whole reply (the raw text). Returns { ok, value, errors, jsonOk }. */
  function validateReply(text, headlines) {
    let value;
    try { value = JSON.parse(text); }
    catch (e) { return { ok: false, jsonOk: false, value: null, errors: ["Reply is not valid JSON: " + e.message] }; }
    const errors = [];
    if (!value || typeof value !== "object" || Array.isArray(value)) errors.push("Top level must be an object with an \"items\" array");
    else if (!Array.isArray(value.items)) errors.push("\"items\" must be an array");
    else {
      if (value.items.length > MAX_ITEMS) errors.push("\"items\" has " + value.items.length + " entries, limit " + MAX_ITEMS);
      const seen = new Set();
      value.items.forEach((it, i) => {
        errors.push(...validateItem(it, headlines, "items[" + i + "]"));
        if (it && seen.has(it.id)) errors.push("items[" + i + "].id " + it.id + " is repeated");
        if (it) seen.add(it.id);
      });
    }
    return { ok: errors.length === 0, jsonOk: true, value, errors };
  }

  /* Pull complete objects out of a partial `{"items":[{...},{...` stream so the banner can show each one as it lands. */
  function completeItems(text) {
    const start = text.indexOf("[");
    if (start < 0) return [];
    const out = [];
    let depth = 0, inStr = false, esc = false, objStart = -1;
    for (let i = start + 1; i < text.length; i++) {
      const ch = text[i];
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === "\"") inStr = false; continue; }
      if (ch === "\"") inStr = true;
      else if (ch === "{") { if (depth === 0) objStart = i; depth++; }
      else if (ch === "}") {
        depth--;
        if (depth === 0 && objStart >= 0) { try { out.push(JSON.parse(text.slice(objStart, i + 1))); } catch (e) { /* not finished */ } objStart = -1; }
      } else if (ch === "]" && depth === 0) break;
    }
    return out;
  }

  function buildPrompt(company, symbol, headlines) {
    const list = headlines.map((h) => h.id + ". [" + h.date + "] " + h.title + (h.source ? " (" + h.source + ")" : "")).join("\n");
    return [
      "You are a financial news desk editor for Indian equities.",
      "Company: " + company + " (" + symbol + ", listed on NSE/BSE).",
      "",
      "Below are recent headlines found by a news search. Some may be about other companies or be noise.",
      "Pick only factual news about this company itself (at most " + MAX_ITEMS + "), newest first: results, orders and deals,",
      "acquisitions and stake changes, products and launches, management changes, regulatory or legal actions, dividends and other corporate actions.",
      "Leave out opinions about the share: analyst or broker ratings, buy/sell/hold calls, target prices, upside or downside estimates,",
      "'stocks to buy/watch' lists, technical trading tips and general market round-ups. Do not mention analysts or recommendations in any field.",
      "For each, give the headline number as id, copy its date, and judge sentiment and impact on the share price.",
      "Use only the information in the headlines. Do not invent figures. If none are relevant, return an empty items list.",
      "",
      "Headlines:",
      list
    ].join("\n");
  }

  function buildRetryPrompt(prompt, badReply, errors) {
    return prompt + "\n\n" + [
      "Your previous reply failed validation with these errors:",
      ...errors.slice(0, 12).map((e) => "- " + e),
      "",
      "Previous reply:",
      badReply.slice(0, 4000),
      "",
      "Return a corrected reply that fixes every error and follows the schema exactly."
    ].join("\n");
  }

  const api = { RESPONSE_SCHEMA, SENTIMENTS, IMPACTS, MAX_ITEMS, validateItem, validateReply, completeItems, buildPrompt, buildRetryPrompt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NewsSchema = api;
})(typeof self !== "undefined" ? self : this);
