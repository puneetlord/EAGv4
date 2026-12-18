# Assignment 2 results: first run (with retries)

Run on 2026-12-18 07:13 UTC with `node bench/run_bench.js`, before the company-news-only filter was added. Kept because it shows the validate-and-retry step fixing two broken replies.
Task set: 10 NSE companies (RELIANCE, TCS, HDFCBANK, INFY, ICICIBANK, TMPV, ADANIENT, ETERNAL, ITC, PAYTM). Each task sends the company's latest real headlines (the same headlines for both models) and asks for a JSON list that must pass `newsSchema.js`. A failed reply is retried once with the validation errors.

| Model | Success (valid after at most 1 retry) | Valid JSON, first try | Schema-valid, first try | Retries used | Avg time to first item | Avg total latency | Tokens in / out | Cost on free tier | Cost at paid list price |
|---|---|---|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 10/10 (100%) | 80% | 80% | 2 | 2.55 s | 3.79 s | 8645 / 5836 | $0.00 | $0.01718 total ($0.001718 per task) |
| gemini-3.1-flash-lite | 10/10 (100%) | 100% | 100% | 0 | 2.62 s | 4.22 s | 6896 / 8083 | $0.00 | $0.01385 total ($0.001385 per task) |

Notes

- Success means the final reply parsed as JSON and passed every check: required fields, sentiment and impact enums, `id` pointing at a real input headline, `date` matching that headline (within a day), word limits, no repeated ids, at most 8 items.
- Valid JSON, first try counts replies that `JSON.parse` accepted before any retry. Gemini's `responseSchema` makes this close to 100%, so the schema check is what catches real mistakes.
- Latency is wall-clock time from sending the request; time to first item is when the first complete, valid item could be shown in the banner while streaming.
- Paid list prices used (USD per 1M tokens, input / output): gemini-3.5-flash-lite $0.3 / $2.5; gemini-3.1-flash-lite $0.25 / $1.5. Check https://ai.google.dev/gemini-api/docs/pricing before quoting them.
- Retries on gemini-3.5-flash-lite (all fixed by the one retry: 10/10 succeeded): Tata Motors: Reply is not valid JSON: Unterminated string in JSON at position 220 (line 1 column 221); Adani Enterprises: Reply is not valid JSON: Expected double-quoted property name in JSON at position 151 (line 6 column 88).
- API errors (rate limits, timeouts) count as failures: gemini-3.5-flash-lite 0, gemini-3.1-flash-lite 0.
