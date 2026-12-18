"use strict";

/* Where each fund house (AMC) publishes its monthly portfolio. AMFI's portfolio-disclosure page links to these.
   Most pages build their file lists with JavaScript, so discovery renders each page in Chrome and collects every
   Excel or zip link it sees: in the page, in network responses and inside JSON API replies.

   Per source:
     page    the AMC's monthly-portfolio page
     loose   the file names don't say "portfolio" or "monthly" (e.g. Mirae's maeaf_nov2026.xlsx), so only the date is checked
     custom  async (page, month) => [urls], for sites whose list needs an API call (HDFC)
   AMCs that are not listed here, or whose page changes, can be added by hand: put their files in
   raw/<YYYY-MM>/manual/<Fund house name>/ and run again. */

const SOURCES = [
  { amc: "SBI Mutual Fund", page: "https://www.sbimf.com/portfolios" },
  {
    amc: "HDFC Mutual Fund", page: "https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio",
    // the page lists only the latest month; older months come from the same API the page's month picker calls
    custom: async (page, m) => page.evaluate(async ({ y, mo }) => {
      const fd = new FormData(); fd.append("year", String(y)); fd.append("type", "monthly"); fd.append("month", String(mo));
      const r = await fetch("https://cms.hdfcfund.com/en/hdfc/api/v2/disclosures/monthfortportfolio", { method: "POST", body: fd });
      const t = await r.text();
      return (t.match(/https:[^"\s]+?\.xlsx?(?:\?[^"\s]*)?/gi) || []).map((u) => u.replace(/\\\//g, "/"));
    }, { y: m.y, mo: m.m })
  },
  { amc: "Nippon India Mutual Fund", page: "https://mf.nipponindiaim.com/investor-service/downloads/factsheet-and-other-portfolio-disclosures" },
  { amc: "Aditya Birla Sun Life Mutual Fund", page: "https://mutualfund.adityabirlacapital.com/forms-and-downloads/portfolio" },
  { amc: "Mirae Asset Mutual Fund", page: "https://www.miraeassetmf.co.in/downloads/portfolio", loose: true },
  { amc: "Motilal Oswal Mutual Fund", page: "https://www.motilaloswalmf.com/downloads/scheme-portfolio-details" },
  { amc: "DSP Mutual Fund", page: "https://www.dspim.com/mandatory-disclosures/portfolio-disclosures" },
  { amc: "Tata Mutual Fund", page: "https://www.tatamutualfund.com/schemes-related/portfolio" },
  { amc: "PPFAS Mutual Fund", page: "https://amc.ppfas.com/downloads/portfolio-disclosure/" },
  { amc: "Baroda BNP Paribas Mutual Fund", page: "https://www.barodabnpparibasmf.in/downloads/monthly-portfolio-scheme" },
  { amc: "LIC Mutual Fund", page: "https://www.licmf.com/downloads/monthly-portfolio" },
  { amc: "Invesco Mutual Fund", page: "https://www.invescomutualfund.com/literature-and-form?tab=Complete" },
  { amc: "Groww Mutual Fund", page: "https://growwmf.in/statutory-disclosure/portfolio" },
  { amc: "Shriram Mutual Fund", page: "https://www.shriramamc.in/investor-statutory-disclosures" },
  { amc: "Helios Mutual Fund", page: "https://www.heliosmf.in/portfolio-disclosure/" },
  { amc: "Angel One Mutual Fund", page: "https://www.angelonemf.com/downloads" },
  { amc: "Unifi Mutual Fund", page: "https://unifimf.com/statutorydocuments/" },
  { amc: "Zerodha Mutual Fund", page: "https://www.zerodhafundhouse.com/resources/disclosures" },
  { amc: "Quantum Mutual Fund", page: "https://www.quantumamc.com/portfolio/combined/-1/1/0/0" },
  { amc: "The Wealth Company Mutual Fund", page: "https://www.wealthcompanyamc.in/literature-forms/portfolio-documents/monthly/" },
  { amc: "Bajaj Finserv Mutual Fund", page: "https://www.bajajamc.com/downloads" },
  { amc: "Union Mutual Fund", page: "https://www.unionmf.com/about-us/downloads/monthly-portfolio" },
  { amc: "Samco Mutual Fund", page: "https://www.samcomf.com/StatutoryDisclosure" },
  { amc: "Quant Mutual Fund", page: "https://quantmutual.com/statutory-disclosures" },
  { amc: "Edelweiss Mutual Fund", page: "https://www.edelweissmf.com/statutory" },
  { amc: "Canara Robeco Mutual Fund", page: "https://www.canararobeco.com/documents/statutory-disclosures/scheme-dashboard/scheme-monthly-portfolio/" },
  { amc: "Bandhan Mutual Fund", page: "https://bandhanmutual.com/downloads/disclosures" },
  { amc: "Sundaram Mutual Fund", page: "https://www.sundarammutual.com/Monthly-Fortnightly-Adhoc-Portfolios" },
  { amc: "UTI Mutual Fund", page: "https://www.utimf.com/downloads/consolidate-all-portfolio-disclosure" },
  { amc: "Kotak Mahindra Mutual Fund", page: "https://www.kotakmf.com/Information/statutory-disclosure" },
  { amc: "ICICI Prudential Mutual Fund", page: "https://www.icicipruamc.com/news-and-media/downloads?currentTabFilter=Disclosures" },
  { amc: "Axis Mutual Fund", page: "https://www.axismf.com/statutory-disclosures" },
  { amc: "Franklin Templeton Mutual Fund", page: "https://www.franklintempletonindia.com/downloads/fund-literature" },
  { amc: "HSBC Mutual Fund", page: "https://www.assetmanagement.hsbc.co.in/en/mutual-funds/investor-resources/information-library" },
  { amc: "Mahindra Manulife Mutual Fund", page: "https://www.mahindramanulife.com/downloads" },
  { amc: "JM Financial Mutual Fund", page: "https://www.jmfinancialmf.com/downloads/Portfolio-Disclosure" },
  { amc: "WhiteOak Capital Mutual Fund", page: "https://mf.whiteoakamc.com/regulatory-disclosures/scheme-portfolios" },
  { amc: "Navi Mutual Fund", page: "https://navi.com/mutual-fund/downloads/portfolio" },
  { amc: "ITI Mutual Fund", page: "https://www.itiamc.com/statuory-disclosure" },
  { amc: "Jio BlackRock Mutual Fund", page: "https://www.jioblackrockamc.com/statutory-disclosure/disclosures/monthly-portfolio-disclosure" },
  { amc: "PGIM India Mutual Fund", page: "https://www.pgimindia.com/mutual-funds/disclosures/Portfolios/Monthly-Portfolio" },
  { amc: "360 ONE Mutual Fund", page: "https://www.360.one/asset-management/mutualfund/downloads/disclosures/" },
  { amc: "Trust Mutual Fund", page: "https://www.trustmf.com/disclosures?activeTab=portfolio-disclosures" },
  { amc: "Taurus Mutual Fund", page: "https://taurusmutualfund.com/monthly-portfolio" },
  { amc: "Bank of India Mutual Fund", page: "https://www.boimf.in/" }
];

const FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const SKIP = /fortnight|debt|risk|idcw|dividend|complaint|tracking|aaum|\baum\b|\bnav\b|\bter\b|factsheet|fact-sheet|commission|vot(e|ing)|annual|half[-_ ]?year|replication|bank[-_ ]?list|dashboard|yield|exposure|riskometer|potential|stress|liquidity|ytm|sid|kim|addend|notice|financial|derivative|unclaimed|performance|overlap|scheme[-_ ]?summary|investor|top[-_ ]?10|alignment/i;

const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/* Does this URL look like the monthly portfolio for month m ({y, m})? */
function matchesMonth(url, m, loose) {
  let s; try { s = decodeURIComponent(url); } catch (e) { s = url; }
  s = s.toLowerCase();
  const name = s.split("?")[0].split("/").pop();
  if (SKIP.test(name)) return false;
  const full = FULL[m.m - 1], short = full.slice(0, 3), yyyy = String(m.y), yy = yyyy.slice(2);
  const mm = String(m.m).padStart(2, "0"), dd = String(lastDay(m.y, m.m)), d2 = dd.padStart(2, "0");
  const sep = "[-_ .,%]*";
  const named = new RegExp(`(^|[^a-z])(${full}|${short})([^a-z]|$)`).test(name) &&
    (new RegExp(`(${full}|${short})${sep}(\\d{1,2}(st|nd|rd|th)?${sep})?(${yyyy}|${yy})([^0-9]|$)`).test(name) || new RegExp(`${yyyy}`).test(name));
  const numeric = new RegExp(`(^|[^0-9])(${d2}|${dd})${sep}${mm}${sep}(${yyyy}|${yy})([^0-9]|$)`).test(name) ||
    new RegExp(`(^|[^0-9])${yyyy}${sep}${mm}${sep}${d2}([^0-9]|$)`).test(name);
  if (!named && !numeric) return false;
  return loose || /portf|monthly|holding|disclosure/.test(name);
}

module.exports = { SOURCES, matchesMonth, FULL };
