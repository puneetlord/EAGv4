"use strict";

/* Which index each stock is compared with. Edit this file to change a benchmark.
   Loaded by the dashboard page and by the tests (Node 18+). */
(function (root) {
  const isNode = typeof module !== "undefined" && module.exports;
  const Caps = isNode ? require("./capList.js") : root.CapList;

  /* Market index per exchange and company size. Sensex covers only 30 large companies, so mid and small caps
     on BSE use the same Nifty index as on NSE. */
  const MIDCAP = { symbol: "NIFTYMIDCAP150.NS", name: "Nifty Midcap 150" };
  const SMALLCAP = { symbol: "NIFTYSMLCAP250.NS", name: "Nifty Smallcap 250" };
  const MARKET = {
    NSE: { large: { symbol: "^NSEI", name: "Nifty 50" }, mid: MIDCAP, small: SMALLCAP },
    BSE: { large: { symbol: "^BSESN", name: "Sensex" }, mid: MIDCAP, small: SMALLCAP }
  };
  /* Used when a stock's size is unknown (a recent listing, say) or its size index has too little history. */
  const BROAD = { symbol: "^CRSLDX", name: "Nifty 500" };

  const SIZE_LABELS = { large: "Large cap", mid: "Mid cap", small: "Small cap" };
  let sizes = null; // Map of ticker to size, built on first use

  /* "large", "mid" or "small" from AMFI's official list, or null when the ticker isn't in it. */
  function sizeOf(base) {
    if (!sizes) {
      sizes = new Map();
      for (const size of Object.keys(SIZE_LABELS)) for (const t of Caps[size].split(" ")) sizes.set(t, size);
    }
    return sizes.get(base) || null;
  }

  /* Sector indices, used for both NSE and BSE listings because it is the same company. Yahoo returned
     only one day of history for the BSE sector indices (checked 2026-12-24), so they can't be compared over time.
     members:  official constituents from nsearchives.nseindia.com, downloaded 2026-12-24. NSE revises them, so refresh now and then.
     industry: fallback for stocks outside every list, matched against Yahoo's industry label. Kept narrow on purpose.
     Order matters: a stock in several indices gets the first one, so the narrower index comes first. */
  const SECTORS = [
    { symbol: "^NSEBANK", name: "Nifty Bank", industry: /^Banks/,
      members: "AUBANK AXISBANK BANKBARODA CANBK FEDERALBNK HDFCBANK ICICIBANK IDFCFIRSTB INDUSINDBK KOTAKBANK PNB SBIN UNIONBANK YESBANK" },
    { symbol: "^CNXPSUBANK", name: "Nifty PSU Bank", industry: null,
      members: "BANKBARODA BANKINDIA MAHABANK CANBK CENTRALBK INDIANB IOB PSB PNB SBIN UCOBANK UNIONBANK" },
    { symbol: "^CNXIT", name: "Nifty IT", industry: /^Information Technology Services/,
      members: "COFORGE HCLTECH INFY LTM MPHASIS OFSS PERSISTENT TCS TECHM WIPRO" },
    { symbol: "^CNXAUTO", name: "Nifty Auto", industry: /^Auto (Manufacturers|Parts)/,
      members: "ASHOKLEY BAJAJ-AUTO BHARATFORG BOSCHLTD EICHERMOT HEROMOTOCO HYUNDAI M&M MARUTI MOTHERSON SONACOMS TVSMOTOR TMPV TIINDIA UNOMINDA" },
    { symbol: "^CNXPHARMA", name: "Nifty Pharma", industry: /^Drug Manufacturers/,
      members: "ABBOTINDIA AJANTPHARM ALKEM AUROPHARMA BIOCON CIPLA DIVISLAB DRREDDY GLAND GLENMARK IPCALAB LAURUSLABS LUPIN MANKIND PPLPHARMA SAILIFE SUNPHARMA TORNTPHARM WOCKPHARMA ZYDUSLIFE" },
    { symbol: "^CNXFMCG", name: "Nifty FMCG", industry: /^(Tobacco|Household & Personal Products|Packaged Foods|Confectioners|Beverages)/,
      members: "BRITANNIA COLPAL DABUR GODFRYPHLP GODREJCP HINDUNILVR ITC MARICO NESTLEIND PATANJALI RADICO TATACONSUM UBL UNITDSPR VBL" },
    { symbol: "^CNXMETAL", name: "Nifty Metal", industry: /^(Steel|Aluminum|Copper|Other Industrial Metals)/,
      members: "APLAPOLLO ADANIENT HINDALCO HINDCOPPER HINDZINC JSWSTEEL JSL JINDALSTEL LLOYDSME NMDC NATIONALUM SAIL TATASTEEL VAML VEDL" },
    { symbol: "^CNXREALTY", name: "Nifty Realty", industry: /^Real Estate.*Develop/,
      members: "ABREL ANANTRAJ BRIGADE DLF GODREJPROP LODHA OBEROIRLTY PHOENIXLTD PRESTIGE SOBHA" },
    { symbol: "^CNXENERGY", name: "Nifty Energy", industry: /^(Oil & Gas|Utilities.*(Electric|Power|Gas|Renewable)|Thermal Coal)/,
      members: "ABB ADANIENSOL ADANIGREEN ADANIPOWER ATGL AEGISLOG BHEL BPCL CESC CGPOWER CASTROLIND COALINDIA GAIL GVT&D HINDPETRO POWERINDIA IOC IGL INOXWIND JSWENERGY JPPOWER MGL NHPC NLCINDIA NTPCGREEN NTPC NAVA ONGC OIL PETRONET POWERGRID RELIANCE RPOWER ENRIN SIEMENS SUZLON TDPOWERSYS TATAPOWER THERMAX TORNTPOWER" },
    { symbol: "NIFTY_FIN_SERVICE.NS", name: "Nifty Financial Services", industry: /^(Insurance|Credit Services|Asset Management|Capital Markets|Financial Data|Mortgage Finance)/,
      members: "AXISBANK BSE BAJFINANCE BAJAJFINSV CHOLAFIN HDFCBANK HDFCLIFE ICICIBANK ICICIGI JIOFIN KOTAKBANK LICHSGFIN MFSL MUTHOOTFIN PFC RECLTD SBICARD SBILIFE SHRIRAMFIN SBIN" }
  ];

  /* base is the symbol without .NS or .BO. Returns { symbol, name, basis } or null. */
  function sectorByMembership(base) {
    const s = SECTORS.find((x) => x.members.split(" ").includes(base));
    return s ? { symbol: s.symbol, name: s.name, basis: "official member of the index" } : null;
  }
  function sectorByIndustry(industry) {
    const s = industry && SECTORS.find((x) => x.industry && x.industry.test(industry));
    return s ? { symbol: s.symbol, name: s.name, basis: `not a member; matched by its industry, "${industry}"` } : null;
  }

  const api = { MARKET, BROAD, SIZE_LABELS, SIZES_AS_OF: Caps.asOf, sizeOf, SECTORS, sectorByMembership, sectorByIndustry };
  if (isNode) module.exports = api;
  else root.Benchmarks = api;
})(typeof self !== "undefined" ? self : this);
