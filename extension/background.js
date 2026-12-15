const BLOCKED_DOMAINS = ["youtube.com", "instagram.com", "x.com", "twitter.com", "tiktok.com", "reddit.com", "facebook.com", "twitch.tv", "pinterest.com"];
const RELEASE_TIMESTAMP = new Date("2026-12-17T00:00:00").getTime();

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;

  const isSocialMedia = BLOCKED_DOMAINS.some((domain) => changeInfo.url.includes(domain));
  if (!isSocialMedia) return;

  const [allWindowTabs, browserWindow] = await Promise.all([
    chrome.tabs.query({ windowId: tab.windowId }),
    chrome.windows.get(tab.windowId)
  ]);

  const workspaceTabs = allWindowTabs.filter((t) => t.workspaceId === tab.workspaceId);
  const pinnedCount = workspaceTabs.filter((t) => t.pinned).length;
  const normalTabs = workspaceTabs.filter((t) => !t.pinned);
  const visualIndex = normalTabs.findIndex((t) => t.id === tabId);
  const isBeforeRelease = Date.now() < RELEASE_TIMESTAMP;

  const payload = JSON.stringify({
    visualIndex: Math.max(0, visualIndex),
    pinnedCount,
    normalTabsCount: normalTabs.length,
    isBeforeRelease,
    winLeft: browserWindow.left ?? 0,
    winTop: browserWindow.top ?? 0,
    winWidth: browserWindow.width ?? 1920,
    winState: browserWindow.state ?? "maximized"
  });

  if (!isBeforeRelease) {
    chrome.tabs.remove(tabId);
    fetch("http://127.0.0.1:8765/blast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload
    }).catch(() => {});
    return;
  }

  try {
    const response = await fetch("http://127.0.0.1:8765/blast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload
    });
    const result = await response.json();
    if (result.blocked) {
      chrome.tabs.remove(tabId);
    }
  } catch (_) {
    // Do not block before Thursday if the overlay is closed
  }
});