# Assignment 2 results: AI news banner

Run on 2026-12-18 07:30 UTC with `node bench/run_bench.js`.
Task set: 10 NSE companies (RELIANCE, TCS, HDFCBANK, INFY, ICICIBANK, TMPV, ADANIENT, ETERNAL, ITC, PAYTM). Each task sends the company's latest real headlines (saved in `bench/tasks.json`, so both models see the same input) and asks for a JSON list that must pass `newsSchema.js`. A failed reply is retried once with the validation errors.

| Model | Success (valid after at most 1 retry) | Valid JSON, first try | Schema-valid, first try | Retries used | Avg time to first item | Avg total latency | Tokens in / out | Cost on free tier | Cost at paid list price |
|---|---|---|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 10/10 (100%) | 100% | 100% | 0 | 1.15 s | 1.60 s | 7454 / 2940 | $0.00 | $0.00959 total ($0.000959 per task) |
| gemini-3.1-flash-lite | 10/10 (100%) | 100% | 100% | 0 | 1.17 s | 1.89 s | 7454 / 5388 | $0.00 | $0.00995 total ($0.000995 per task) |

Notes

- Success means the final reply parsed as JSON and passed every check: required fields, sentiment and impact enums, `id` pointing at a real input headline, `date` matching that headline (within a day), word limits, no repeated ids, at most 8 items.
- Valid JSON, first try counts replies that `JSON.parse` accepted before any retry. Gemini's `responseSchema` makes this close to 100%, so the schema check is what catches real mistakes.
- Latency is wall-clock time from sending the request; time to first item is when the first complete, valid item could be shown in the banner while streaming.
- Paid list prices used (USD per 1M tokens, input / output): gemini-3.5-flash-lite $0.3 / $2.5; gemini-3.1-flash-lite $0.25 / $1.5. Check https://ai.google.dev/gemini-api/docs/pricing before quoting them.
- API errors (rate limits, timeouts) count as failures: gemini-3.5-flash-lite 0, gemini-3.1-flash-lite 0.
