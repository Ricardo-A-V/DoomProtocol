const BLOCKED_DOMAINS = ["youtube.com", "instagram.com", "x.com", "twitter.com", "tiktok.com", "reddit.com", "facebook.com", "twitch.tv", "tumblr.com", "pinterest.com"];
const OVERLAY_ENDPOINT = "http://127.0.0.1:8765/blast";
const REQUEST_TIMEOUT_MS = 400;

function isBlockedUrl(rawUrl) {
  try {
    const { protocol, hostname } = new URL(rawUrl);
    if (protocol !== "http:" && protocol !== "https:") return false;

    const host = hostname.toLowerCase();
    // Match exact host or subdomain so sites like netflix.com or search URLs never trigger "x.com"
    return BLOCKED_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch (_) {
    return false;
  }
}

async function requestBlastConfirmation(payload) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(OVERLAY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!response.ok) return false;

    const result = await response.json();
    return Boolean(result && result.blocked);
  } catch (_) {
    // Fail open when the desktop app is closed or unreachable so tabs stay intact
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url || !isBlockedUrl(changeInfo.url)) return;

  let allWindowTabs;
  let browserWindow;
  try {
    [allWindowTabs, browserWindow] = await Promise.all([
      chrome.tabs.query({ windowId: tab.windowId }),
      chrome.windows.get(tab.windowId)
    ]);
  } catch (_) {
    return;
  }

  const workspaceTabs = allWindowTabs.filter((t) => t.workspaceId === tab.workspaceId);
  const pinnedCount = workspaceTabs.filter((t) => t.pinned).length;
  const normalTabs = workspaceTabs.filter((t) => !t.pinned);
  const visualIndex = normalTabs.findIndex((t) => t.id === tabId);

  const shouldBlock = await requestBlastConfirmation({
    visualIndex: Math.max(0, visualIndex),
    pinnedCount,
    normalTabsCount: normalTabs.length,
    winLeft: browserWindow.left ?? 0,
    winTop: browserWindow.top ?? 0,
    winWidth: browserWindow.width ?? 1920,
    winState: browserWindow.state ?? "maximized"
  });

  if (shouldBlock) {
    // Suppress unhandled rejections if the user closed the tab during the local HTTP round-trip
    chrome.tabs.remove(tabId).catch(() => {});
  }
});