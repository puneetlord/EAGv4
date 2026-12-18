"use strict";

/* Step 2: read portfolio files of any layout and return equity holdings.
   Every AMC formats its Excel differently, so instead of one parser per AMC this looks, in each sheet, for the
   header row that has an "ISIN" column, then finds the quantity, market value and % of NAV columns by their
   header text. A holding is kept when its ISIN is an Indian equity share (INE......01..). */
const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");
const AdmZip = require("adm-zip");

const EQUITY_ISIN = /^INE[A-Z0-9]{4}01[A-Z0-9]{3}$/; // INE + issuer (4) + security type 01 = equity shares + serial and check digit (3)
const txt = (c) => (c == null ? "" : String(c)).replace(/\s+/g, " ").trim();

function num(c) {
  if (typeof c === "number") return c;
  const s = txt(c).replace(/,/g, "").replace(/^\((.*)\)$/, "-$1");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return parseFloat(s);
}

/* Scheme name: a "Scheme name :" label, else the first meaningful line above the header, else the sheet name. */
function schemeName(rows, hi, sheet, file) {
  for (let i = 0; i < hi; i++) {
    const r = rows[i].map(txt).filter(Boolean);
    const k = r.findIndex((x) => /^scheme\s*name\s*:?$/i.test(x));
    if (k >= 0 && r[k + 1]) return r[k + 1];
    const inline = r.find((x) => /^scheme\s*name\s*:/i.test(x));
    if (inline) return inline.replace(/^scheme\s*name\s*:\s*/i, "");
  }
  for (let i = 0; i < hi; i++) {
    const r = rows[i].map(txt).filter(Boolean);
    const c = r.find((x) => /fund|scheme|plan|etf|\bfof\b|portfolio of/i.test(x) && !/^(monthly )?portfolio (statement )?as (on|at)|mutual fund$|registration no|back to index|^index$|suitable for|consult/i.test(x) && x.length < 200);
    if (c) {
      const n = c.replace(/\s*\(.*\)\s*$/, "").replace(/^(monthly )?portfolio (statement )?(of|for)( the)?\s*/i, "").replace(/\s+as (on|at)\b.*$/i, "").trim();
      if (n) return n;
    }
  }
  return /^(sheet\d*|portfolio)$/i.test(sheet) ? path.basename(file).replace(/\.\w+$/, "") : sheet;
}

function columns(head) {
  const find = (re, not) => head.findIndex((h) => re.test(h) && !(not && not.test(h)));
  const isin = find(/\bisin\b/i);
  const qty = find(/quantit|no\.? ?of shares|no\. of units|^units$|holding \(no/i);
  const val = find(/market|fair value|value|mkt\.? ?val/i, /face value|%|percent/i);
  const pct = find(/%|percent/i, /ytm|yield|ytc|coupon|rating/i);
  let unit = 1e5; // rupees per unit of the value column; lakh is the most common
  const vh = val >= 0 ? head[val].toLowerCase() : "";
  if (/crore|\bcr\b|cr\.?\)/.test(vh)) unit = 1e7;
  else if (/lakh|lac|lkh/.test(vh)) unit = 1e5;
  else if (/thousand|'000|000s/.test(vh)) unit = 1e3;
  else if (/\(rs\.?\)|\(₹\)|\(inr\)|in rs\.?$|rupees/.test(vh)) unit = 1;
  return { isin, qty, val, pct, unit };
}

/* One sheet -> { scheme, rows: [{isin, name, qty, valueRs, pct}] } or null */
function parseSheet(ws, sheet, file) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
  const hi = rows.findIndex((r) => r.some((c) => /^\s*isin( code| no\.?)?\s*$/i.test(txt(c))));
  if (hi < 0) return null;
  // headers sometimes continue on the next row ("Market value" / "(Rs. in Lakhs)")
  const next = rows[hi + 1] || [];
  const nextIsHead = !next.some((c) => EQUITY_ISIN.test(txt(c)) || typeof c === "number");
  const width = Math.max(rows[hi].length, next.length);
  const head = Array.from({ length: width }, (_, i) => txt(rows[hi][i]) + (nextIsHead ? " " + txt(next[i]) : ""));
  const col = columns(head);
  if (col.qty < 0 || col.val < 0) return null;
  const nameCol = head.findIndex((h) => /name|instrument|issuer|security|company/i.test(h));
  const out = new Map();
  let shift = 0; // some files have an extra code column in the data rows that the header row doesn't (Nippon)
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    let j = EQUITY_ISIN.test(txt(r[col.isin]).toUpperCase()) ? col.isin : r.findIndex((c) => EQUITY_ISIN.test(txt(c).toUpperCase()));
    if (j < 0) continue;
    const isin = txt(r[j]).toUpperCase(), o = j - col.isin; shift = o;
    const qty = num(r[col.qty + o]), val = num(r[col.val + o]);
    if (qty == null || val == null || qty <= 0 || val <= 0) continue; // futures and short legs are not holdings
    const pct = col.pct >= 0 ? num(r[col.pct + o]) : null;
    const prev = out.get(isin) || { isin, name: nameCol >= 0 ? txt(r[nameCol + o]) : "", qty: 0, valueRs: 0, pct: 0 };
    prev.qty += qty; prev.valueRs += val * col.unit; prev.pct += pct || 0;
    out.set(isin, prev);
  }
  if (!out.size) return null;
  // some files store % of NAV as a fraction (0.0432 for 4.32%): then the whole % column adds up to about 1, not 100
  if (col.pct >= 0) {
    let all = 0; for (let i = hi + 1; i < rows.length; i++) { const v = num(rows[i][col.pct + shift]); if (v != null && Math.abs(v) <= 100) all += v; }
    // subtotal and grand-total rows add a few more "1"s; a % column adds up to hundreds
    if (all > 0.5 && all < 10) out.forEach((x) => (x.pct *= 100));
  }
  return { scheme: schemeName(rows, hi, sheet, file), rows: [...out.values()] };
}

function parseWorkbook(buf, file) {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: false, dense: false });
  const res = [];
  for (const sn of wb.SheetNames) {
    try { const s = parseSheet(wb.Sheets[sn], sn, file); if (s) res.push(s); } catch (e) { /* skip a broken sheet */ }
  }
  return res;
}

/* A file on disk (xls, xlsx or zip of those) -> [{ scheme, rows }] */
function parseFile(file) {
  const buf = fs.readFileSync(file);
  if (/\.zip$/i.test(file)) { // (an .xlsx is a zip too, and some .xls files are really .xlsx, so go by the extension)
    const zip = new AdmZip(buf), out = [];
    for (const e of zip.getEntries()) {
      if (e.isDirectory || !/\.(xlsx?|xlsb)$/i.test(e.entryName)) continue;
      try { out.push(...parseWorkbook(e.getData(), e.entryName)); } catch (err) { /* unreadable entry */ }
    }
    return out;
  }
  return parseWorkbook(buf, file);
}

module.exports = { parseFile, EQUITY_ISIN };
