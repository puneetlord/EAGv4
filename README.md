# ShareLens AI

**The 'Why' behind every market move.**

ShareLens AI is a Chrome extension (Manifest V3, version 2.0.0) for Indian stocks. Type a company name, NSE symbol or BSE code and it opens a dashboard of key technical indicators for that company, on the NSE (National Stock Exchange of India), the BSE (formerly Bombay Stock Exchange), or both. Click any day on the price chart and an AI agent, the Chart Detective, investigates why the price moved.

## Features

### NSE and BSE support
- Works for companies listed on NSE, on BSE, or on both.
- When a company is listed on both exchanges, **NSE and BSE tabs** let you switch between them. Each tab shows that exchange's own prices and indicators.
- The extension checks that the other listing really is the same company (the last closes must be close to each other) before it shows the tabs.
- A company listed on only one exchange is labelled "Listed on NSE only" or "Listed on BSE only".

### Search
- Search by **company name** (Infosys, Reliance), **NSE symbol** (TCS, M&M) or **BSE code** (500325). An `NSE:` or `BSE:` prefix also works.
- **Type-ahead suggestions** appear as you type, in both the popup and the dashboard. Each suggestion shows the company name, its symbol and NSE/BSE badges, with the matching text highlighted.
- **Typo fallback**: if nothing matches, the search retries with the first part of what you typed and says "No exact match. Showing closest matches for ...".
- **Keyboard controls**: Up and Down to move through suggestions, Enter to open one, Esc or Tab to close the list. Mouse and touch work too.
- **Recent searches**: the last 8 companies you opened appear as chips in the popup, and in the dashboard's search box when it is focused and empty.
- If a search matches several companies, the others appear as "Other matches" chips above the dashboard.
- A clear error message if the company is not listed on NSE or BSE.

### AI news banner (Assignment 2)
- A news-channel style strip above the chart scrolls the stock's price and day change, then its latest news.
- Real headlines from the last 14 days come from Google News RSS, with Bing News and Yahoo Finance as fallbacks.
- **Company news only**: analyst and broker calls, target prices, upside or downside estimates and 'stocks to buy/watch' lists are dropped before the AI step (`isOpinion` in `news.js`), and the prompt tells the model to skip any that slip through. These are opinions about the share and could mislead an investor.
- To check the streaming yourself: Chrome DevTools, Network tab, the `streamGenerateContent?alt=sse` request, EventStream tab.
- Gemini reads the headlines and returns JSON that must follow a schema (`newsSchema.js`), one entry per story: `id`, `date`, `headline`, `sentiment` (Positive, Negative, Neutral), `impact` (High, Medium, Low), `summary` and `why_it_matters`.
- The reply **streams**: each story joins the banner as soon as it is complete, before the rest has arrived.
- **Every reply is validated**: JSON parse, required fields, enums, word limits, `id` must point at a real input headline and `date` must match it. A reply that fails is **retried once** with the error list. If the retry fails too, the banner falls back to the plain headlines.
- Stories are coloured by sentiment (green, red, amber) and badged by impact (HIGH is solid). Hover pauses the strip; click a story to open the article. "Read all stories" lists them with the why-it-matters line.
- No API key: the banner still shows the plain headlines and says how to turn on the AI part.

### Chart Detective, the AI agent (Assignment 3)
Click any day on the price chart, or one of the "big move" buttons under it. A case file opens below the chart and an agent works out why the price moved that day.

- **Clues first, in plain code**: every case needs the day's price facts and the market and sector comparison, so the plugin measures those itself and hands them to the agent. No LLM is needed for that.
- **Then the agent decides** (`detectiveAgent.js`): each query sends Gemini the whole conversation so far. Gemini chooses the next tool, or closes the case. The plugin runs the tool and the result joins the conversation. It ends when a verdict is accepted, or after 10 rounds. The instructions give no fixed order.
- **Plain view by default**: customers see short progress lines, the headlines found and the verdict, with no tool names or raw data.
- **The full reasoning chain**: turn on **Show agent steps** in the case file. Every step then also shows why the agent took it, the tool it called, the result, and any error it had to recover from, and "Download log" saves the full conversation. The switch remembers its setting.
- **The verdict** has a cause, a confidence level and evidence, with links to the headlines behind it.

| Tool the agent can choose | What it does |
| --- | --- |
| `search_news_near_day` | Real headlines around that date about the company, its sector or the market, with optional extra keywords and a wider window |
| `check_peers` | The same day's move for rivals the agent names, to see whether they moved too |
| `find_similar_days` | Earlier days when the stock made a similar move, and what the price did over the next 5 sessions |
| `close_case` | Checks the verdict against the evidence, then ends the case |

**Why an LLM can't do this alone**: it would invent the prices, dates and headlines. `close_case` sends a verdict back if it quotes a percentage or multiple that is in no tool result, cites a source that doesn't exist, claims that news *caused* the move, explains a fall with good news, or is more confident than its evidence allows.

**Errors say what to try next**, for example "No company headlines between 2026-11-13 and 2026-11-17. Widen the search once with days_before 5, or try scope sector or market."

#### Examples and the tools used
Full logs, with every query, tool call and result, are in [`logs/`](logs/).

| Case | Move | Tools the agent chose, in order | Verdict |
| --- | --- | --- | --- |
| [TCS, 8 Dec 2026 (BSE)](logs/TCS_BO_2026-12-08.md) | +0.25% | `close_case` | An ordinary day, high confidence |
| [Tata Steel, 23 Nov 2026](logs/TATASTEEL_NS_2026-11-23.md) | -8.43% | `search_news_near_day` (company), `close_case` sent back: NO_HEADLINE, `close_case` | Company news, high confidence |
| [Reliance, 2 Nov 2026](logs/RELIANCE_NS_2026-11-02.md) | +11.60% | `search_news_near_day` (company), `close_case` | Company news, high confidence |
| [TCS, 3 Jun 2026](logs/TCS_NS_2026-06-03.md) | -8.39% | `search_news_near_day` (sector), `close_case` | Moved with its sector, high confidence |
| [Eicher Motors, 8 Apr 2026](logs/EICHERMOT_NS_2026-04-08.md) | +7.96% | `search_news_near_day` (company), `search_news_near_day` (sector), `close_case` | Moved with its sector, high confidence |
| [UltraTech Cement, 9 Mar 2026](logs/ULTRACEMCO_NS_2026-03-09.md) | -5.08% | `search_news_near_day` (company), `search_news_near_day` (sector) sent back: NO_SECTOR, `search_news_near_day` (market), `close_case` sent back: NO_HEADLINE, `close_case` sent back: SHARED_MOVE_NOT_RULED_OUT, `check_peers`, `close_case` | Moved with its sector, high confidence |
| [Hindustan Aeronautics, 28 Jan 2026](logs/HAL_NS_2026-01-28.md) | +6.34% | `search_news_near_day` (company), `close_case` sent back: SHARED_MOVE_NOT_RULED_OUT, `check_peers`, `search_news_near_day` (sector) sent back: NO_SECTOR, `close_case` sent back: SHARED_MOVE_NOT_RULED_OUT, `close_case` | Moved with its sector, high confidence |
| [ZF Commercial Vehicle, 16 Nov 2026](logs/ZFCVINDIA_NS_2026-11-16.md) | -5.35% | `search_news_near_day` (company), `search_news_near_day` (sector), `search_news_near_day` (company) sent back: NO_NEWS_FOUND, `find_similar_days`, `close_case` | No clear reason found, low confidence |
| [Honeywell Automation, 16 Apr 2026](logs/HONAUT_NS_2026-04-16.md) | +4.39% | `search_news_near_day` (company), `check_peers`, `search_news_near_day` (sector) sent back: NO_SECTOR, `search_news_near_day` (market) sent back: NO_NEWS_FOUND, `find_similar_days`, `close_case` | No clear reason found, low confidence |

The paths differ because the evidence does: an ordinary day needs no search, a clear news day needs one, and an unclear day needs several checks. Most cases still begin with company news, and `check_peers` is sometimes used only after `close_case` asks for stronger evidence.

**Limits**: headlines show what happened around the same time, not proof of cause. The checks cover numbers, sources and wording, not whether the news really fits, so read the headlines yourself. The agent is an LLM, so a second run of the same case can take a different path. Analyst ratings and price targets are left out, as in the news banner. The company, sector or market split is a rule of thumb: an index "explains" a move if it went the same way by at least half as much. Prices go back two years. On Gemini's free tier, several investigations in a row can hit the per-minute limit; the agent then waits and carries on.

To run a case without the browser: `node tests/detective.live.js TCS.NS 2026-06-03 "Tata Consultancy Services"`. It also saves the log. Offline tests: `node --test tests/detective.test.js`.

### Comparison with the market and sector (Assignment 3)
A card above the chart shows how the stock did against its market index and its sector index, for the NSE or BSE tab on screen.
- **Period buttons**: 1 week, 1 month (shown first), 3 months, 6 months and 1 year.
- **Plain wording**, so it stays clear when prices fell: "Fell 0.63 points less than Nifty Metal", "Stock rose while Nifty Auto fell".
- **Colours**: green when the stock rose and beat the index, red when it fell and did worse, amber for the cases in between.

The card is filled by `compare_with_benchmarks`, which works on periods ending today. It is not one of the agent's tools: the Chart Detective uses the same index choices and price loading for a single past day.
- **Market index**: chosen by company size. Large caps use Nifty 50 on NSE and Sensex on BSE. Mid caps use Nifty Midcap 150 and small caps use Nifty Smallcap 250, on both exchanges. Nifty 500 is used when the size is unknown or the size index has too little history.
- **Company size**: from AMFI's official list (six months to 30 June 2026), saved in `capList.js` and shown as a tag next to the symbol. AMFI updates it twice a year; `tools/build_cap_list.py` rebuilds the file from the new Excel.
- **Sector index**: the same Nifty sector index for both listings. Yahoo Finance has no usable history for the BSE sector indices.
- **How the sector is picked**: the official NSE index member lists (as of 24 December 2026), then the stock's industry. If neither fits, the result says so and compares with the market only.
- **Tool input**: `symbol` (such as `TCS.NS`) and an optional `period`: `1wk`, `1mo`, `3mo` (default), `6mo` or `1y`. Returns are price only, without dividends.
- **Errors** say what to try next. For example, Yahoo has only a few weeks of history for some BSE listings, so the error names the periods that work and the NSE symbol.

To change a benchmark, edit `nse-dashboard/benchmarks.js`. To try the tool on live prices, run `node tests/compareTool.live.js TCS.NS 1mo`. To run the tests, use `node --test tests/compareTool.test.js`.

### Indicators
- **Price and range**: last close, 52-week high and low, position in the 52-week range, support (60-day low) and resistance (60-day high).
- **Trend**: SMA 20, 50 and 200, EMA 12 vs EMA 26, golden or death cross (50-day vs 200-day), ADX 14.
- **Momentum**: RSI 14, MACD (12, 26, 9) and histogram, Stochastic %K 14, 10-day rate of change.
- **Volatility**: Bollinger %B and band width, ATR 14, 60-day annualised volatility.
- **Volume**: last session, 20-day and 50-day averages, and the 20-day vs 50-day trend.
- **Returns**: 1 week, 1 month, 3 months, 6 months and 1 year.
- An **overall signal** that tallies the bullish and bearish tags across the indicators.

### Chart
- Price chart with the close, 50-day and 200-day averages and Bollinger bands, plus volume and RSI panels.
- Range buttons for 3 months, 6 months, 1 year and 2 years.
- Hover over the chart to see the open, high, low, close, volume and RSI for any day.
- Click a day to start the Chart Detective.

### Hover glossary
- Every indicator, tag and chart legend item with a dotted underline explains itself in plain language: what it is and how to read it.
- The explanation appears when you hover over the term, Tab to it, or tap it.

### Right-click context menu
- Select a company name on any web page, right-click and choose **Open "..." in ShareLens AI** to open its dashboard in a new tab.

## Install
1. Open `chrome://extensions`.
2. Turn on Developer mode.
3. Click "Load unpacked" and select the `nse-dashboard` folder in this repository.

### Gemini key
Put your key in `nse-dashboard/.env` (this file is git-ignored):

```
GEMINI_API_KEY=your-key
# optional, defaults to gemini-3.5-flash-lite
GEMINI_MODEL=gemini-3.5-flash-lite
```

The Chart Detective needs this key. Reload the extension in `chrome://extensions` after changing it.

## How to use
- Click the extension icon, type a company and pick a suggestion or press Open.
- Or right-click selected text on any page.
- The dashboard opens in a new tab, where you can search again.
- Click a day on the chart, or a "big move" button under it, to start the Chart Detective.

## Files
| File | Purpose |
| --- | --- |
| `manifest.json` | Extension settings, permissions and version |
| `popup.html`, `popup.js` | Toolbar popup with search and recent searches |
| `dashboard.html`, `dashboard.js`, `dashboard.css` | The dashboard page, indicator calculations and chart |
| `market.js` | Yahoo Finance access, NSE/BSE symbol helpers and search suggestions |
| `benchmarks.js` | Which market and sector index each stock is compared with |
| `capList.js` | Large, mid and small cap tickers from AMFI, generated by `tools/build_cap_list.py` |
| `compareTool.js` | `compare_with_benchmarks`, which fills the comparison card, and the price and sector lookups the Chart Detective shares |
| `compareCard.js` | The dashboard card that shows the comparison |
| `detectiveTools.js` | The Chart Detective's opening clues and four tools: schemas, calculations, checks and errors |
| `detectiveAgent.js` | The agent loop, its instructions and the log |
| `detectiveCard.js` | The case file on the dashboard |
| `suggest.js` | Type-ahead suggestion list with keyboard support |
| `glossary.js` | Plain-language explanations for the hover glossary |
| `background.js` | Right-click context menu |
| `icons/` | The ShareLens AI emblem: `logo.png` for the pages, PNGs for Chrome, and `logo-small.svg`, the simpler drawing behind the 16 px icon |
| `news.js` | Fetches headlines: recent ones (Google News, Bing News, Yahoo Finance) and past dates (Google News) |
| `newsSchema.js` | The JSON schema sent to Gemini, the validator, the streaming item parser and the prompts |
| `llm.js` | Reads `.env`, streams from Gemini, validates and retries once; also makes the agent's tool-calling requests |
| `ticker.js` | The scrolling news banner |
| `tests/` (repo root) | Offline tests, and scripts that run the comparison and the Chart Detective on live data |
| `logs/` (repo root) | Full LLM logs of the Chart Detective examples |
| `tools/build_cap_list.py` (repo root) | Rebuilds `capList.js` from AMFI's Excel file |
| `bench/run_bench.js` (repo root) | Runs the baseline task set on two models and writes `bench/results.md` |

## Results (two models)
`node bench/run_bench.js` runs a baseline task set of 10 NSE companies (RELIANCE, TCS, HDFCBANK, INFY, ICICIBANK, TMPV, ADANIENT, ETERNAL, ITC, PAYTM) through two Gemini models. Both models get the same saved headlines. Each reply must pass the schema checks, and a failed reply is retried once with the errors.

**First run** (2026-12-18 07:13 UTC). It shows the retry at work: gemini-3.5-flash-lite returned broken JSON twice, and both were fixed by the one retry. Files: [bench/results_first_run.csv](bench/results_first_run.csv), [bench/results_first_run.md](bench/results_first_run.md).

| Model | Success | Valid JSON, first try | Retries used | Avg time to first item | Avg total latency | Cost per task at paid list price |
|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 10/10 (100%) | 80% | 2 | 2.55 s | 3.79 s | $0.0017 |
| gemini-3.1-flash-lite | 10/10 (100%) | 100% | 0 | 2.62 s | 4.22 s | $0.0014 |

**Latest run** (2026-12-18 07:30 UTC, company news only). Files: [bench/results.csv](bench/results.csv), [bench/results.md](bench/results.md).

| Model | Success | Valid JSON, first try | Retries used | Avg time to first item | Avg total latency | Cost per task at paid list price |
|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 10/10 (100%) | 100% | 0 | 1.15 s | 1.60 s | $0.0010 |
| gemini-3.1-flash-lite | 10/10 (100%) | 100% | 0 | 1.17 s | 1.89 s | $0.0010 |

Cost on the free tier is $0. The paid figures use list prices per 1M tokens (gemini-3.5-flash-lite $0.30 in / $2.50 out, gemini-3.1-flash-lite $0.25 in / $1.50 out); check [Google's pricing page](https://ai.google.dev/gemini-api/docs/pricing) for current prices. Full per-company runs are in `bench/results.json`.

Demo video: _add the YouTube link here_.

## Data
- Prices come from Yahoo Finance public endpoints. NSE symbols end in `.NS` and BSE symbols end in `.BO`.
- The extension loads two years of daily candles and calculates every indicator in your browser.
- Data may be delayed.
- Company sizes come from AMFI and sector index members from NSE. Both are saved in the extension, so they need a refresh when the lists change.
- **Known limits**: Yahoo has only a few weeks of BSE prices for some large companies, such as Reliance and Tata Steel. The dashboard then says "Listed on NSE only" although the company is on BSE too. Yahoo also stopped returning results for numeric BSE codes such as 500325, so searching by code may fail.
- Permissions used: `storage` (recent searches and the "Show agent steps" setting), `contextMenus` (right-click menu) and access to `query1` and `query2.finance.yahoo.com`, `news.google.com` and `www.bing.com` (headlines) and `generativelanguage.googleapis.com` (Gemini).

## Disclaimer
This tool is for learning and information only. It is not investment advice. News sentiment, impact and the Chart Detective's verdicts are an AI model's reading of headlines and prices, and can be wrong.
