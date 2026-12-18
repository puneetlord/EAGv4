"use strict";

/* The "MF Holdings" tab: are mutual funds buying or selling this stock? Needs mf-data.js and glossary.js. */
const MF = (() => {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const parts = (ym) => { const [y, m] = ym.split("-").map(Number); return { y, m }; };
  const monthShort = (ym) => MONTHS[parts(ym).m - 1];
  const monthLong = (ym) => LONG[parts(ym).m - 1] + " " + parts(ym).y;
  const back = (ym, k) => { let { y, m } = parts(ym); m -= k; while (m < 1) { m += 12; y--; } return y + "-" + String(m).padStart(2, "0"); };
  const crore = (x, sign) => (sign && x > 0 ? "+" : x < 0 ? "−" : "") + "₹" + Math.abs(x).toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " Cr";
  const tone = (x) => (x > 0 ? "up" : x < 0 ? "down" : "flat");

  /* Net flow as a share of what funds hold: within ±0.1% is flat, past ±0.5% is clear buying or selling. */
  function verdict(d, flow) {
    const p = d.holdingCr ? (flow / d.holdingCr) * 100 : 0;
    const label = p > 0.5 ? "Net buying" : p > 0.1 ? "Mild net buying" : p < -0.5 ? "Net selling" : p < -0.1 ? "Mild net selling" : "Roughly flat";
    const pos = Math.max(0, Math.min(100, 50 + (p / 2) * 50)); // ±2% of holdings reaches the end of the track
    return { label, pct: p, pos, tone: p > 0.1 ? "up" : p < -0.1 ? "down" : "flat", arrow: p > 0.1 ? "▲" : p < -0.1 ? "▼" : "●" };
  }

  function summary(d, sym, flow, v) {
    const m = LONG[parts(d.asOf).m - 1];
    const size = Math.abs(v.pct).toFixed(2) + "%";
    const verb = flow < 0 ? "sold" : "bought";
    let s = `Funds ${verb} a net <strong>${crore(Math.abs(flow))}</strong> of ${esc(sym)} in ${m}, about <strong>${size}</strong> of the ${crore(d.holdingCr)} they hold. `;
    if (d.housesBuying != null && d.housesSelling != null) {
      const spread = Math.abs(d.housesBuying - d.housesSelling) <= 2;
      s += flow < 0
        ? `${d.housesSelling} fund houses sold and ${d.housesBuying} bought${spread ? ", so the selling was spread out" : ""}. `
        : `${d.housesBuying} fund houses bought and ${d.housesSelling} sold${spread ? ", so the buying was spread out" : ""}. `;
    }
    if (Math.abs(v.pct) < 0.5) s += flow < 0 ? "A small trim, not an exit." : "A small top-up.";
    else s += flow < 0 ? "A meaningful cut by funds." : "Funds are clearly adding.";
    return s;
  }

  function flowStrip(d) {
    const months = []; for (let k = 5; k >= 0; k--) months.push(back(d.asOf, k));
    const by = Object.fromEntries((d.flows || []).map((f) => [f.month, f.cr]));
    const vals = months.map((m) => (m in by ? by[m] : null));
    const max = Math.max(1, ...vals.filter((x) => x != null).map(Math.abs));
    const bars = vals.map((x, i) => {
      if (x == null) return `<div class="mf-col"><div class="mf-bar none" title="${monthLong(months[i])}: no data yet"></div></div>`;
      const h = Math.max(3, (Math.abs(x) / max) * 46);
      return `<div class="mf-col"><div class="mf-bar ${tone(x)}" style="height:${h}px" title="${monthLong(months[i])}: ${crore(x, true)}"></div></div>`;
    }).join("");
    const lbls = vals.map((x, i) => `<span class="${x == null ? "" : tone(x)}">${monthShort(months[i])}<b>${x == null ? "no data" : crore(x, true)}</b></span>`).join("");
    const sum = (n) => { const s = vals.slice(-n); return s.every((x) => x != null) ? crore(s.reduce((a, b) => a + b, 0), true) : null; };
    const s3 = sum(3), s6 = sum(6);
    const note = s3 || s6
      ? `3-month net: ${s3 || "needs 3 months"} · 6-month net: ${s6 || "needs 6 months"}`
      : "3-month and 6-month totals appear once those months of data are stored. One month on its own says little.";
    return `<div class="mf-block"><h3>Net MF flow, last 6 months</h3>
      <div class="mf-flow" role="img" aria-label="Net mutual fund flow by month">${bars}</div>
      <div class="mf-flow-lbl">${lbls}</div><div class="mf-note">${note}</div></div>`;
  }

  function body(d, sym, flagHtml) {
    const flow = (d.flows || []).find((f) => f.month === d.asOf);
    const fl = flow ? flow.cr : 0, v = verdict(d, fl);
    const m = monthLong(d.asOf), mShort = LONG[parts(d.asOf).m - 1];
    const buyW = d.housesBuying + d.housesSelling ? Math.round((d.housesBuying / (d.housesBuying + d.housesSelling)) * 100) : 50;
    const own = d.ownershipPrevPct != null
      ? `${d.ownershipQtr} quarter · ${d.ownershipPct - d.ownershipPrevPct >= 0 ? "up" : "down"} ${Math.abs(d.ownershipPct - d.ownershipPrevPct).toFixed(2)} pts on the quarter before`
      : `${d.ownershipQtr} quarter · change on the previous quarter not stored yet`;
    const maxH = Math.max(...d.topHouses.map((h) => h.pct));
    const topSum = d.topHouses.reduce((a, h) => a + h.pct, 0);
    const known = (x, what) => (x == null ? `<span class="muted">not in this data yet</span>` : `<b>${x}</b> ${what}`);

    return `
    <div class="mf-head">
      <div>
        <div class="mf-title"><h2 id="mf-h">Mutual fund activity</h2>${flagHtml}</div>
        <div class="muted">From monthly fund portfolios, ${m}. Next update ${esc(d.nextUpdate)}.</div>
      </div>
      <div class="verdict mf-verdict">
        <div class="vt ${v.tone}" data-term="MF flow signal">${v.arrow} ${v.label}</div>
        <div class="track"><i style="left:${v.pos}%"></i></div>
        <div class="track-lbl"><span>Selling</span><span>Buying</span></div>
      </div>
    </div>
    ${flow ? `<p class="mf-summary ${v.tone}">${summary(d, sym, fl, v)}</p>` : ""}
    <div class="mf-cards">
      <div class="mf-card"><div class="mf-k" data-term="MF ownership">MF ownership of the company</div><div class="mf-v">${d.ownershipPct.toFixed(2)}%</div><div class="mf-s">${own}</div></div>
      <div class="mf-card"><div class="mf-k" data-term="Net MF flow">Net MF flow, ${mShort}</div><div class="mf-v ${tone(fl)}">${flow ? crore(fl, true) : "n/a"}</div><div class="mf-s">of ${crore(d.holdingCr)} held by funds</div></div>
      <div class="mf-card"><div class="mf-k" data-term="Fund houses buying vs selling">Fund houses buying vs selling</div>
        <div class="mf-v"><span class="up">${d.housesBuying}</span> <small>vs</small> <span class="down">${d.housesSelling}</span></div>
        <div class="mf-split" aria-hidden="true"><i class="b" style="width:${buyW}%"></i><i class="s" style="width:${100 - buyW}%"></i></div></div>
      <div class="mf-card"><div class="mf-k" data-term="How widely held">How widely held</div><div class="mf-v">${d.schemes} <small>schemes</small></div><div class="mf-s">across ${d.fundHouses} fund houses</div></div>
    </div>
    <div class="mf-two">
      <div class="mf-block">
        <h3>Biggest moves in ${mShort}</h3>
        <div class="mf-line"><span><b class="up">▲ Top buyer</b> · ${esc(d.topBuyer.name)}</span><b class="up">+${d.topBuyer.lakh.toFixed(2)} lakh shares</b></div>
        <div class="mf-line"><span><b class="down">▼ Top seller</b> · ${esc(d.topSeller.name)}</span><b class="down">−${Math.abs(d.topSeller.lakh).toFixed(2)} lakh shares</b></div>
        <div class="mf-line"><span><b data-term="New entries">New entries</b> <span class="muted">· schemes that bought for the first time</span></span><span>${known(d.newEntries, "schemes")}</span></div>
        <div class="mf-line"><span><b data-term="Full exits">Full exits</b> <span class="muted">· schemes that sold everything</span></span><span>${known(d.exits, "schemes")}</span></div>
        ${d.conviction && d.conviction.length ? `<div class="mf-conv"><b data-term="Conviction">Strongest conviction</b> (share of each scheme's own portfolio): ${d.conviction.map((c) => `${esc(c.scheme)} <b>${c.pct.toFixed(2)}%</b>`).join(", ")}.</div>` : ""}
      </div>
      <div class="mf-block">
        <h3>Largest holders <span class="muted">(% of the company's shares, ${esc(d.ownershipQtr)})</span></h3>
        <table class="mf-table">
          <thead><tr><th scope="col">Fund house</th><th scope="col"><span class="sr">Relative size</span></th><th scope="col" class="r">Stake</th></tr></thead>
          <tbody>${d.topHouses.map((h) => `<tr><th scope="row">${esc(h.name)}</th><td><div class="mf-hbar" style="width:${(h.pct / maxH) * 100}%"></div></td><td class="r">${h.pct.toFixed(2)}%</td></tr>`).join("")}</tbody>
        </table>
        <div class="mf-note">Top ${d.topHouses.length} together hold ${topSum.toFixed(1)}% of the company.</div>
      </div>
    </div>
    ${flowStrip(d)}
    <div class="mf-foot"><span>Fund buying or selling is context, not a buy or sell signal on its own. The direction over several months matters more than one month.</span><span>${esc(d.source)}</span></div>`;
  }

  function wireTerms(box) { box.querySelectorAll("[data-term]").forEach((e) => window.attachTerm && attachTerm(e, e.dataset.term)); }

  const sampleFlag = `<span class="mf-flag" title="These figures were typed in by hand for a demo. They are not verified and are not updated.">SAMPLE DATA</span>`;

  /* box: the section element. company: display name. nse: NSE symbol or null. bse: BSE code or null. */
  function render(box, company, nse, bse) {
    const key = Object.keys(MF_DATA).find((k) => k === nse || (bse && (MF_DATA[k].bse === bse || k === bse)));
    const d = key && MF_DATA[key];
    if (d) {
      box.innerHTML = body(d, key, d.status === "sample" ? sampleFlag : "");
      wireTerms(box); return;
    }
    box.innerHTML = `
      <div class="mf-title"><h2 id="mf-h">Mutual fund activity</h2></div>
      <div class="mf-empty">
        <p><b>No mutual fund data for ${esc(company)} yet.</b></p>
        <p class="muted">Fund houses publish their full portfolios once a month, and NSE and BSE publish the quarterly shareholding pattern, but there is no free service that hands these out stock by stock. Until a data feed is added, this tab only has figures for the sample stock.</p>
        <button type="button" id="mf-preview">See the layout with City Union Bank sample data</button>
      </div>`;
    box.querySelector("#mf-preview").onclick = () => {
      const s = MF_DATA.CUB;
      box.innerHTML = `<div class="mf-other">You are looking at <b>City Union Bank</b> sample figures, not ${esc(company)}.</div>` + body(s, "CUB", sampleFlag);
      wireTerms(box);
    };
  }

  return { render };
})();
