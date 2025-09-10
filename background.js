/* background.js - MV3 Service Worker */
chrome.runtime.onInstalled.addListener(() => {
  // console.log("Zhihu People Answers Exporter installed");
});

async function isZhihuPeopleUrl(url) {
  try {
    const u = new URL(url);
    if (u.host !== "www.zhihu.com") return false;
    return /^\/people\/[^/]+(\/.*)?$/.test(u.pathname);
  } catch {
    return false;
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab || !tab.url) return;
  if (await isZhihuPeopleUrl(tab.url)) {
    chrome.action.enable(tabId);
    // 固定显示 Z，表示当前页面可用
    chrome.action.setBadgeText({ text: "Z", tabId });
    chrome.action.setBadgeBackgroundColor({ color: "#0084ff", tabId });
  } else {
    // 离开匹配页面时清空
    chrome.action.setBadgeText({ text: "", tabId });
  }
});

const clickDebounce = new Map(); // tabId -> lastClickTs
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id || !tab.url) return;
  if (!(await isZhihuPeopleUrl(tab.url))) return;

  const now = Date.now();
  const last = clickDebounce.get(tab.id) || 0;
  if (now - last < 1000) {
    return; // 1秒内忽略重复点击
  }
  clickDebounce.set(tab.id, now);

  chrome.tabs.sendMessage(tab.id, { type: "START_EXPORT" }, () => {
    if (chrome.runtime.lastError) {
      // 不再二次注入，避免重复监听导致多次下载；提示刷新页面
      try { chrome.tabs.sendMessage(tab.id, { type: "ZAE_NEED_REFRESH" }); } catch {}
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // 不再用进度数字覆盖徽标，保持固定的 “Z”
  // 预留将来如需通知可在此扩展
});