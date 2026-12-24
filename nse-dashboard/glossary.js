"use strict";

/* Plain-language explanations. Hidden until someone hovers, focuses (Tab) or taps a dotted-underline term. */
const GLOSSARY = {
  /* price and range */
  "Last close": { t: "Last close", w: "The price at which the stock finished its most recent trading session on the exchange you are viewing.", r: "Every other number on this page is measured against it." },
  "52-week high": { t: "52-week high", w: "The highest price the stock touched in the past year.", r: "Trading close to it shows strength. A move above it is often watched as a breakout." },
  "52-week low": { t: "52-week low", w: "The lowest price the stock touched in the past year.", r: "Trading close to it shows weakness. A move below it can mean sellers are in control." },
  "Position in 52-week range": { t: "Position in 52-week range", w: "Where today's price sits between the 52-week low (0%) and the 52-week high (100%).", r: "Above about 66% is the upper third of the year's range, below about 33% is the lower third." },
  "Support (60-day low)": { t: "Support", w: "A price level where buyers have stepped in before, so falls tend to pause. Here it is the lowest price of the last 60 sessions.", r: "If the price drops below support, it can signal further downside." },
  "Resistance (60-day high)": { t: "Resistance", w: "A price level where sellers have appeared before, so rises tend to stall. Here it is the highest price of the last 60 sessions.", r: "If the price climbs above resistance, it can signal further upside." },

  /* market and sector comparison */
  "Company size": { t: "Large, mid or small cap", w: "Companies ranked by average market value over six months. The top 100 are large caps, 101 to 250 are mid caps and the rest are small caps. AMFI publishes the official list twice a year; this uses the one for 30 June 2026.", r: "Large caps tend to be steadier. Smaller companies can grow faster but usually swing more." },
  "Market index": { t: "Market index", w: "A basket of companies used as the yardstick. It depends on company size: Nifty 50 (NSE) or Sensex (BSE) for large caps, Nifty Midcap 150 for mid caps and Nifty Smallcap 250 for small caps. Nifty 500 is used when the size isn't known.", r: "If the stock and the index moved together, the move was probably market-wide. If the stock is well ahead or behind, look for a reason in its sector or the company." },
  "Sector index": { t: "Sector index", w: "A basket of companies in the same line of business, such as Nifty Auto or Nifty IT. The same index is used on the NSE and BSE tabs.", r: "Ahead of the sector means the stock did better than similar companies over the period. Behind means it did worse." },

  /* trend */
  "SMA 20": { t: "SMA 20 (simple moving average)", w: "The average closing price over the last 20 trading days. It smooths out daily noise to show the short-term trend.", r: "Price above the line suggests an uptrend, below suggests a downtrend." },
  "SMA 50": { t: "SMA 50 (simple moving average)", w: "The average closing price over the last 50 trading days, a medium-term trend line.", r: "Price above the line suggests an uptrend. Traders often treat it as a dynamic support or resistance level." },
  "SMA 200": { t: "SMA 200 (simple moving average)", w: "The average closing price over the last 200 trading days, the classic long-term trend line.", r: "Price above it is generally seen as a healthy long-term trend, below it as a weak one." },
  "EMA 12 vs EMA 26": { t: "EMA 12 and EMA 26 (exponential moving averages)", w: "Moving averages that give more weight to recent days, so they react faster than a simple average.", r: "The 12-day above the 26-day means short-term momentum is up. Below means it is down. MACD is built from these two." },
  "50-day vs 200-day average": { t: "Golden cross and death cross", w: "Compares the 50-day and 200-day averages. A golden cross is when the 50-day moves above the 200-day. A death cross is the opposite.", r: "A golden cross is read as a bullish shift in trend, a death cross as a bearish one. Both lag the price, so they confirm rather than predict." },
  "ADX 14 (trend strength)": { t: "ADX (Average Directional Index)", w: "Measures how strong a trend is, not which way it points. It runs from 0 to 100.", r: "Below 20 usually means a weak or sideways market. Above 25 means a strong trend. The bullish or bearish tag comes from whether upward or downward movement is stronger." },

  /* momentum */
  "RSI 14": { t: "RSI (Relative Strength Index)", w: "A 0 to 100 score of how fast and how far the price has moved over the last 14 days.", r: "Above 70 is called overbought (may be stretched up), below 30 is oversold (may be stretched down). Around 50 is balanced." },
  "MACD (12, 26, 9)": { t: "MACD (Moving Average Convergence Divergence)", w: "The gap between the 12-day and 26-day exponential averages (the MACD line), shown with its own 9-day average (the signal line).", r: "MACD above the signal line means momentum is rising. Below it means momentum is fading." },
  "MACD histogram": { t: "MACD histogram", w: "The difference between the MACD line and the signal line.", r: "Positive and growing means upward momentum is building. Negative and growing means downward momentum is building. Shrinking toward zero means the move is losing steam." },
  "Stochastic %K 14": { t: "Stochastic oscillator", w: "Shows where the latest close sits within the high-low range of the last 14 days, from 0 to 100.", r: "Above 80 means the price is near the top of its recent range (overbought). Below 20 means near the bottom (oversold)." },
  "Rate of change, 10 days": { t: "Rate of change", w: "The percentage the price has changed over the last 10 trading days.", r: "Positive means the price is higher than 10 sessions ago, negative means lower." },

  /* volatility */
  "Bollinger %B (20, 2)": { t: "Bollinger %B", w: "Shows where the price sits inside the Bollinger Bands, which are drawn two standard deviations above and below the 20-day average.", r: "0 means at the lower band, 1 at the upper band, 0.5 at the middle. Above 1 or below 0 means the price has moved outside its usual range and may be stretched." },
  "Bollinger band width": { t: "Bollinger band width", w: "The distance between the upper and lower bands as a percentage of the 20-day average.", r: "A narrow width means a quiet market, which is often followed by a bigger move. A wide width means prices are swinging a lot." },
  "ATR 14": { t: "ATR (Average True Range)", w: "The typical size of the stock's daily price swing over 14 days, including overnight gaps. Shown in rupees and as a percentage of price.", r: "A higher ATR means bigger daily moves. Traders use it to set stop-loss distances and size positions." },
  "Annualised volatility (60-day)": { t: "Annualised volatility", w: "How much the price has been swinging over the last 60 sessions, scaled up to a one-year figure.", r: "Higher means a bumpier ride and more risk. Compare it across stocks to see which are calmer." },

  /* volume */
  "Last session volume": { t: "Volume", w: "The number of shares traded in the latest session. Cr stands for crore (10 million) and L for lakh (100,000).", r: "Moves on high volume are more convincing than moves on thin volume." },
  "20-day average volume": { t: "20-day average volume", w: "The average number of shares traded per day over the last 20 sessions.", r: "Use it as a baseline for what counts as a busy or quiet day." },
  "50-day average volume": { t: "50-day average volume", w: "The average number of shares traded per day over the last 50 sessions.", r: "A slower baseline than the 20-day figure." },
  "20-day vs 50-day volume": { t: "Volume trend", w: "The 20-day average volume divided by the 50-day average volume.", r: "Above 1 means trading activity is picking up recently. Below 1 means it is cooling off." },

  /* returns */
  "Returns": { t: "Returns", w: "How much the closing price has changed over the period, as a percentage. A week is 5 trading days, a month 21, three months 63, six months 126, and a year 252.", r: "Compare periods to see whether a stock is gaining or losing speed. Dividends are not included." },

  /* overall signal */
  "Overall signal": { t: "Overall signal", w: "A simple tally of the bullish and bearish tags across the indicators below. Indicators without a direction, such as volume figures and support levels, are left out.", r: "It summarises what the indicators say right now. It is not a forecast or advice, and indicators can disagree with each other." },

  /* tags */
  "Bullish": { t: "Bullish", w: "This indicator currently points to rising prices.", r: "One indicator is a hint, not proof. Look for agreement across several." },
  "Bearish": { t: "Bearish", w: "This indicator currently points to falling prices.", r: "One indicator is a hint, not proof. Look for agreement across several." },
  "Neutral": { t: "Neutral", w: "This indicator is not clearly pointing either way.", r: "Often seen in sideways markets or when the trend is weak." },
  "Overbought": { t: "Overbought", w: "The price has risen quickly and may be stretched.", r: "It can mean a pause or pullback is due, but strong trends can stay overbought for a long time. It is shown as a caution, so it counts as bearish." },
  "Oversold": { t: "Oversold", w: "The price has fallen quickly and may be stretched.", r: "It can mean a bounce is due, but weak stocks can stay oversold for a long time. It is shown as an opportunity, so it counts as bullish." },
  "Above band": { t: "Above the Bollinger band", w: "The price closed above the upper Bollinger Band, outside its usual range.", r: "It can signal a very strong move or an overextended one. Counted as a caution." },
  "Below band": { t: "Below the Bollinger band", w: "The price closed below the lower Bollinger Band, outside its usual range.", r: "It can signal a very weak move or an oversold bounce setup. Counted as an opportunity." },
  "Rising": { t: "Volume rising", w: "Recent trading activity is clearly higher than the 50-day norm.", r: "Rising volume gives more weight to the current price move." },
  "Fading": { t: "Volume fading", w: "Recent trading activity is clearly lower than the 50-day norm.", r: "Moves on fading volume are less convincing." },

  /* chart legend */
  "Close": { t: "Close", w: "The line of daily closing prices on the exchange you are viewing.", r: "Hover over the chart to see the exact figures for any day." },
  "50-day average": { t: "50-day average", w: "The 50-day simple moving average drawn on the chart.", r: "Price above it suggests a healthy medium-term trend." },
  "200-day average": { t: "200-day average", w: "The 200-day simple moving average drawn on the chart.", r: "The long-term trend line. Price above it is generally seen as strong." },
  "Bollinger band": { t: "Bollinger Bands", w: "The shaded area is two standard deviations above and below the 20-day average price.", r: "Prices usually stay inside the band. A squeeze (narrow band) often comes before a bigger move." }
};

/* One shared popover. Opens on hover, keyboard focus, or tap; Esc or a click elsewhere closes it. */
(function () {
  const pop = document.createElement("div");
  pop.id = "glossary"; pop.setAttribute("role", "tooltip"); pop.hidden = true;
  document.body.appendChild(pop);
  let pinned = null, active = null;

  function place(el) {
    const r = el.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
    pop.style.left = left + "px"; pop.style.top = top + "px";
  }
  function show(el, g) {
    pop.textContent = "";
    const h = document.createElement("div"); h.className = "g-title"; h.textContent = g.t;
    const w = document.createElement("p"); w.textContent = g.w;
    const r = document.createElement("p"); r.className = "g-how";
    const b = document.createElement("strong"); b.textContent = "How to read it: ";
    r.append(b, document.createTextNode(g.r));
    pop.append(h, w, r);
    pop.hidden = false; active = el; place(el);
  }
  function hide() { pop.hidden = true; pinned = null; active = null; }

  window.attachTerm = function (el, key) {
    const g = GLOSSARY[key];
    if (!g || !el) return;
    el.classList.add("term"); el.tabIndex = 0; el.setAttribute("aria-describedby", "glossary");
    el.addEventListener("mouseenter", () => show(el, g));
    el.addEventListener("mouseleave", () => { if (pinned !== el) hide(); });
    el.addEventListener("focus", () => show(el, g));
    el.addEventListener("blur", () => { if (pinned !== el) hide(); });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (pinned === el) { hide(); } else { show(el, g); pinned = el; }
    });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); } });
  };

  document.addEventListener("click", hide);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  window.addEventListener("scroll", () => { if (active && !pop.hidden) place(active); }, { passive: true });
  window.addEventListener("resize", hide);
})();
