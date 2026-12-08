const open = (q) => {
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html?q=" + encodeURIComponent(q)) });
  window.close();
};

document.getElementById("f").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = document.getElementById("q").value.trim();
  if (q) open(q);
});

chrome.storage.local.get({ recent: [] }, ({ recent }) => {
  const box = document.getElementById("recent");
  recent.slice(0, 8).forEach((r) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.type = "button";
    b.textContent = r.symbol.replace(/\.(NS|BO)$/, "");
    b.title = r.name;
    b.addEventListener("click", () => open(r.symbol));
    box.appendChild(b);
  });
});
