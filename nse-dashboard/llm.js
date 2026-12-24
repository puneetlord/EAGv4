"use strict";

/* Gemini access for the news banner: reads the key from .env, streams a reply that must follow
   NewsSchema.RESPONSE_SCHEMA, validates it, and retries once with the validation errors.
   Loaded by the dashboard page and by bench/run_bench.js (Node 18+). */
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports && typeof window === "undefined";
  const Schema = isNode ? require("./newsSchema.js") : root.NewsSchema;

  const DEFAULT_MODEL = "gemini-3.5-flash-lite"; // override with GEMINI_MODEL in .env
  const API = "https://generativelanguage.googleapis.com/v1beta/models/";

  /* USD per 1M tokens on the paid tier (input, output; output includes thinking tokens).
     The free tier costs nothing; these give the "if you paid" figure. Check https://ai.google.dev/gemini-api/docs/pricing */
  const PRICES = {
    // list prices found 2026-12-18; check before relying on them
    "gemini-3.5-flash-lite": { in: 0.30, out: 2.50 },
    "gemini-3.1-flash-lite": { in: 0.25, out: 1.50 }
  };

  /* Parse KEY=value lines. Quotes and Windows line endings are tolerated. */
  function parseEnv(text) {
    const env = {};
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
    }
    return env;
  }

  /* The .env file next to manifest.json (git-ignored). In the extension it is read as a packaged file. */
  async function loadEnv() {
    if (isNode) {
      const fs = require("fs"), path = require("path");
      return parseEnv(fs.readFileSync(path.join(__dirname, ".env"), "utf8"));
    }
    const r = await fetch(chrome.runtime.getURL(".env"));
    if (!r.ok) throw new Error("No .env file in the extension folder");
    return parseEnv(await r.text());
  }

  function thinkingFor(model) {
    // short extraction task: keep thinking off or low so the first item shows quickly
    if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
    if (/^gemini-3/.test(model)) return { thinkingLevel: "low" };
    return null;
  }

  /* One streamed call. onText(fullTextSoFar) runs on every chunk.
     Returns { text, usage, firstTokenMs, ms }. */
  async function streamGemini({ apiKey, model, prompt, schema, onText, signal, thinking = true }) {
    const t0 = Date.now();
    const generationConfig = { responseMimeType: "application/json", responseSchema: schema, temperature: 0.2 };
    const tc = thinking ? thinkingFor(model) : null;
    if (tc) generationConfig.thinkingConfig = tc;
    const r = await fetch(API + encodeURIComponent(model) + ":streamGenerateContent?alt=sse", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig }),
      signal
    });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      // some models reject a thinking setting: try once without it
      if (r.status === 400 && tc && /thinking/i.test(body)) return streamGemini({ apiKey, model, prompt, schema, onText, signal, thinking: false });
      let msg = "Gemini HTTP " + r.status;
      try { msg += ": " + JSON.parse(body).error.message; } catch (e) { /* not JSON */ }
      const err = new Error(msg); err.status = r.status; throw err;
    }
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = "", text = "", usage = null, firstTokenMs = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        let ev; try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
        if (ev.usageMetadata) usage = ev.usageMetadata;
        const parts = (ev.candidates && ev.candidates[0] && ev.candidates[0].content && ev.candidates[0].content.parts) || [];
        const chunk = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
        if (chunk) {
          if (firstTokenMs == null) firstTokenMs = Date.now() - t0;
          text += chunk;
          if (onText) onText(text);
        }
      }
    }
    return { text, usage, firstTokenMs, ms: Date.now() - t0 };
  }

  const pause = (ms, signal) => new Promise((ok, no) => {
    const stop = () => { clearTimeout(t); no(new DOMException("Stopped", "AbortError")); };
    const t = setTimeout(() => { if (signal) signal.removeEventListener("abort", stop); ok(); }, ms);
    if (signal) { if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true }); }
  });

  /* One agent turn: the model must answer with a tool call. Waits and retries twice when Gemini is busy or the
     free tier's per-minute limit is reached. onWait(seconds) runs before each wait. Returns { content, usage }. */
  async function generateWithTools({ apiKey, model, system, contents, tools, allowed, signal, onWait, thinkingLevel }) {
    const functionCallingConfig = { mode: "ANY" };
    if (allowed) functionCallingConfig.allowedFunctionNames = allowed;
    const generationConfig = { temperature: 0.2 }, tc = thinkingFor(model);
    if (tc && tc.thinkingLevel && thinkingLevel) tc.thinkingLevel = thinkingLevel;
    if (tc) generationConfig.thinkingConfig = tc;
    const body = JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, tools: [{ functionDeclarations: tools }], toolConfig: { functionCallingConfig }, generationConfig });
    for (let attempt = 1; ; attempt++) {
      const r = await fetch(API + encodeURIComponent(model) + ":generateContent", { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": apiKey }, body, signal });
      const text = await r.text();
      let j = null; try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
      const cand = j && j.candidates && j.candidates[0], ok = r.ok && cand && cand.content && cand.content.parts;
      if (ok) return { content: cand.content, usage: j.usageMetadata };
      const message = (j && j.error && j.error.message) || (cand && cand.finishReason) || "empty reply";
      const daily = r.status === 429 && /per ?day/i.test(text);
      if (attempt < 3 && !daily && (r.ok || [429, 500, 503].includes(r.status))) {
        const hint = text.match(/"retryDelay":\s*"(\d+)/);
        const seconds = Math.min(60, hint ? +hint[1] + 1 : 4 * attempt);
        if (onWait) onWait(seconds);
        await pause(seconds * 1000, signal);
        continue;
      }
      const err = new Error((r.ok ? "Gemini: " : "Gemini HTTP " + r.status + ": ") + message); err.status = r.status; err.daily = daily; throw err;
    }
  }

  function costOf(model, usage) {
    const p = PRICES[model];
    if (!p || !usage) return null;
    const inTok = usage.promptTokenCount || 0;
    const outTok = (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
    return (inTok * p.in + outTok * p.out) / 1e6;
  }

  /* The full job: stream, show valid items as they arrive, validate the whole reply, retry once.
     opts: { apiKey, model, company, symbol, headlines, onItem(item, attempt), onAttempt(attempt, errors),
             onChunk({ attempt, n, ms, text }), onAttemptDone(record), signal }
     Returns { ok, items, attempts: [{ jsonOk, ok, errors, ms, firstTokenMs, usage, cost }], model } */
  async function analyseNews(opts) {
    const { apiKey, company, symbol, headlines, onItem, onAttempt, onChunk, onAttemptDone, signal } = opts;
    const model = opts.model || DEFAULT_MODEL;
    const base = Schema.buildPrompt(company, symbol, headlines);
    const attempts = [];
    let prompt = base;
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (onAttempt) onAttempt(attempt, attempt > 1 ? attempts[0].errors : null);
      let shown = 0, chunks = 0;
      const t0 = Date.now();
      const res = await streamGemini({
        apiKey, model, prompt, schema: Schema.RESPONSE_SCHEMA, signal,
        onText: (t) => {
          if (onChunk) onChunk({ attempt, n: ++chunks, ms: Date.now() - t0, text: t });
          const done = Schema.completeItems(t);
          for (; shown < done.length; shown++) {
            const it = done[shown];
            if (onItem && Schema.validateItem(it, headlines).length === 0) onItem(it, attempt);
          }
        }
      });
      const v = Schema.validateReply(res.text, headlines);
      attempts.push({ attempt, jsonOk: v.jsonOk, ok: v.ok, errors: v.errors, ms: res.ms, firstTokenMs: res.firstTokenMs, chunks, usage: res.usage, cost: costOf(model, res.usage), raw: res.text });
      if (onAttemptDone) onAttemptDone(attempts[attempts.length - 1]);
      if (v.ok) return { ok: true, items: v.value.items, attempts, model };
      prompt = Schema.buildRetryPrompt(base, res.text, v.errors);
    }
    return { ok: false, items: [], attempts, model };
  }

  const api = { DEFAULT_MODEL, PRICES, parseEnv, loadEnv, streamGemini, generateWithTools, analyseNews, costOf };
  if (isNode) module.exports = api;
  else root.LLM = api;
})(typeof self !== "undefined" ? self : this);
