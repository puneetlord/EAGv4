// Right-click selected text on any page to open its NSE dashboard.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "nse-dashboard",
    title: 'NSE dashboard for "%s"',
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== "nse-dashboard" || !info.selectionText) return;
  const q = info.selectionText.trim().slice(0, 80);
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html?q=" + encodeURIComponent(q)) });
});
