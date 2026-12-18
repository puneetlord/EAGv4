"use strict";

/* Mutual fund holdings, one entry per stock, keyed by NSE symbol (and BSE code in `bse`).
   status "sample": figures collected by hand from public trackers for a demo. Not verified, not refreshed.
   status "live":   built from AMC monthly portfolio disclosures (not wired up yet).

   Fields
   asOf            month of the portfolio disclosures, YYYY-MM
   nextUpdate      when the next month's disclosures are expected
   ownershipPct    % of the company's shares held by all mutual funds (quarterly shareholding pattern)
   ownershipQtr    quarter of that figure; ownershipPrevPct is the quarter before (null if unknown)
   holdingCr       market value of all MF holdings in the stock, Rs crore
   flows           net MF buying (+) or selling (-) per month, Rs crore, oldest first
   housesBuying / housesSelling   fund houses that added or cut shares in asOf month
   schemes, fundHouses            how many schemes and fund houses hold the stock
   topBuyer / topSeller           largest change in shares, in lakh shares
   newEntries / exits             schemes that started or stopped holding the stock (null if unknown)
   conviction      schemes with the largest share of their own portfolio in this stock
   topHouses       fund houses with the largest stake, % of the company's shares */
const MF_DATA = {
  CUB: {
    status: "sample",
    company: "City Union Bank",
    bse: "532210",
    asOf: "2026-11",
    nextUpdate: "around 10 January 2027",
    ownershipPct: 37.32, ownershipQtr: "Sep 2026", ownershipPrevPct: null,
    holdingCr: 8675,
    flows: [{ month: "2026-11", cr: -30.3 }],
    housesBuying: 8, housesSelling: 9,
    schemes: 142, fundHouses: 29,
    topBuyer: { name: "LIC Mutual Fund", lakh: 15.70 },
    topSeller: { name: "Baroda BNP Paribas MF", lakh: -17.42 },
    newEntries: null, exits: null,
    conviction: [
      { scheme: "LIC MF Banking & Financial Services", pct: 4.32 },
      { scheme: "LIC MF Small Cap", pct: 3.92 },
      { scheme: "SBI Quality Fund", pct: 3.74 }
    ],
    topHouses: [
      { name: "HDFC MF", pct: 6.31 }, { name: "SBI MF", pct: 5.62 }, { name: "Edelweiss MF", pct: 3.69 },
      { name: "HSBC MF", pct: 3.33 }, { name: "Axis MF", pct: 3.29 }
    ],
    source: "Sample figures gathered from public trackers (Trendlyne, Fund Tracker India, Gajamudra) for November 2026"
  }
};
