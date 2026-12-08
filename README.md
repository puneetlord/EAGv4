# NSE Technical Dashboard (Chrome extension)

Install: open chrome://extensions, switch on Developer mode, choose "Load unpacked", and select this folder.

Use: click the toolbar icon, type a company name or NSE symbol (for example "Infosys" or "TCS"), and press Open.
You can also select text on any web page, right-click, and choose "NSE dashboard for ...".

If the company has no NSE listing, the dashboard shows: "<input> is not listed on NSE (National Stock Exchange of India)."

Data: Yahoo Finance public endpoints (NSE symbols end in .NS), daily candles, possibly delayed.
Indicators are computed locally: SMA 20/50/200, EMA 12/26, RSI 14, MACD, Stochastic, ADX, Bollinger Bands, ATR, volatility, volume, returns.
Not investment advice.
