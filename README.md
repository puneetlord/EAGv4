# NSE and BSE Technical Dashboard

A Chrome extension (Manifest V3, version 2.0.0) for Indian stocks. Type a company name, NSE symbol or BSE code and it opens a dashboard of key technical indicators for that company, on the NSE (National Stock Exchange of India), the BSE (formerly Bombay Stock Exchange), or both.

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

### MF Holdings tab
- A third tab beside NSE and BSE answers one question for investors: are mutual funds buying or selling this stock?
- It shows a selling-to-buying gauge (last month's net flow as a share of what funds hold), a one-line plain-English summary, MF ownership %, net MF flow, fund houses buying vs selling, how many schemes and fund houses hold the stock, the biggest buyer and seller, new entries and full exits, the strongest-conviction schemes, the top 5 fund houses by stake and a 6-month net flow strip.
- **Real data from a monthly job** (`mf-pipeline/`, below). The tab reads `nse-dashboard/mf/<SYMBOL>.json`. A badge says how many fund houses are tracked; hover it for the list. Fund houses whose files the job cannot collect are not counted, so totals are lower than the industry's. Without built data the tab falls back to the hand-typed City Union Bank sample in `mf-data.js`, marked SAMPLE DATA.

### Monthly MF data job (`mf-pipeline/`)
There is no free per-stock API for mutual fund holdings, so this job builds the data from the fund houses' own monthly portfolio files. Run it once a month after the 10th, when the previous month's files are out:

```
cd mf-pipeline
npm install
node run.js            # latest published month (or: node run.js 2026-11)
```

1. **Download** (`download.js`, `sources.js`): opens each fund house's portfolio page (as listed on AMFI's portfolio-disclosure page) in your installed Chrome, finds the Excel or zip file for the month and saves it to `raw/<YYYY-MM>/<fund house>/`. Set `CHROME_PATH` if Chrome is not in the usual place. If the month before has no stored data, it is downloaded too.
2. **Read** (`parse.js`): one generic reader for every layout. In each sheet it finds the header row with an ISIN column, then the quantity, market value and % of NAV columns by their names, and keeps Indian equity shares (ISIN `INE....01...`).
3. **Add up** (`build.js`): totals per stock, per fund house and per scheme, saved as `data/<YYYY-MM>.json.gz` (kept in git so next month can be compared).
4. **Compare and write**: against earlier months it works out net buying or selling in rupees, fund houses buying vs selling (a change of more than 1% of their shares), the top buyer and seller, schemes that entered or exited, and up to 12 months of net flows. Stocks are matched to NSE symbols with NSE's equity list (ISIN to symbol). Output: `nse-dashboard/mf/<SYMBOL>.json` and `mf/index.json`.

Fund houses the downloader cannot reach (their sites need clicks or block scripts; at the time of writing ICICI Prudential, Kotak, Axis, UTI, Bandhan, Edelweiss, Canara Robeco, Franklin Templeton, HSBC, Invesco, Sundaram, Quant and some smaller ones) can be added by hand: save their monthly portfolio file in `raw/<YYYY-MM>/manual/<Fund house name>/` and run `node run.js <YYYY-MM> --no-download`. No LLM is used: it is fixed-rule data processing. MF ownership as a % of the company is not shown for real data, because it needs the company's share count, which these files don't carry.

### Company logo
- The price card shows the company's logo: the logo file on its Wikidata entry, else its website's icon (via Google's favicon service), else its initials on a coloured tile. Results are cached for 30 days.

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

### Hover glossary
- Every indicator, tag and chart legend item with a dotted underline explains itself in plain language: what it is and how to read it.
- The explanation appears when you hover over the term, Tab to it, or tap it.

### Right-click context menu
- Select a company name on any web page, right-click and choose **NSE and BSE dashboard for "..."** to open its dashboard in a new tab.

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

Reload the extension in `chrome://extensions` after changing it.

## How to use
- Click the extension icon, type a company and pick a suggestion or press Open.
- Or right-click selected text on any page.
- The dashboard opens in a new tab, where you can search again.

## Files
| File | Purpose |
| --- | --- |
| `manifest.json` | Extension settings, permissions and version |
| `popup.html`, `popup.js` | Toolbar popup with search and recent searches |
| `dashboard.html`, `dashboard.js`, `dashboard.css` | The dashboard page, indicator calculations and chart |
| `market.js` | Yahoo Finance access, NSE/BSE symbol helpers and search suggestions |
| `suggest.js` | Type-ahead suggestion list with keyboard support |
| `glossary.js` | Plain-language explanations for the hover glossary |
| `background.js` | Right-click context menu |
| `news.js` | Fetches recent headlines (Google News, Bing News, Yahoo Finance) |
| `newsSchema.js` | The JSON schema sent to Gemini, the validator, the streaming item parser and the prompts |
| `llm.js` | Reads `.env`, streams from Gemini, validates and retries once |
| `ticker.js` | The scrolling news banner |
| `mf.js`, `mf-data.js` | The MF Holdings tab and its fallback sample data |
| `mf/` | Per-stock MF data written by the monthly job |
| `mf-pipeline/` (repo root) | The monthly MF data job: download, read, add up, compare |
| `logo.js` | Company logo lookup with initials fallback |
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
- Permissions used: `storage` (recent searches), `contextMenus` (right-click menu) and access to `query1` and `query2.finance.yahoo.com`, `news.google.com` and `www.bing.com` (headlines) `generativelanguage.googleapis.com` (Gemini) and `www.wikidata.org` (company logos).

## Disclaimer
This tool is for learning and information only. It is not investment advice. News sentiment and impact are an AI model's reading of headlines and can be wrong.
