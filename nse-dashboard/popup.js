const open = (q, sym) => {
  const url = "dashboard.html?q=" + encodeURIComponent(q) + (sym ? "&sym=" + encodeURIComponent(sym) : "");
  chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  window.close();
};

const input = document.getElementById("q");

document.getElementById("f").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (q) open(q);
});

// type-ahead: choosing a suggestion opens that company directly
attachSuggest(input, { inline: true, onPick: (g) => open(g.name, g.listings.NSE || g.listings.BSE) });

chrome.storage.local.get({ recent: [] }, ({ recent }) => {
  const box = document.getElementById("recent");
  recent.slice(0, 8).forEach((r) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.type = "button";
    b.textContent = r.symbol.replace(/\.(NS|BO)$/, "");
    b.title = r.name;
    b.addEventListener("click", () => open(r.name, r.symbol));
    box.appendChild(b);
  });
});
