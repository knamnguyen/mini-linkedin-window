// Service worker for Mini LinkedIn Window Chrome Extension
console.log("🔧 [BACKGROUND] Service worker started/restarted");

let linkedinWindowId = null;
let linkedinTabId = null;
let latestPostCount = 0;
let activationListenerAttached = false;

chrome.action.onClicked.addListener(() => {
  console.log("🖱️ [BACKGROUND] Extension icon clicked - starting process");

  // Get screen dimensions and position window at top-right
  chrome.system.display.getInfo((displays) => {
    const primaryDisplay =
      displays.find((display) => display.isPrimary) || displays[0];
    const screenWidth = primaryDisplay.bounds.width;
    const windowWidth = 200;
    const windowHeight = 200;

    // Position at top-right corner - very top so it's always visible
    const leftPosition = screenWidth - windowWidth - 50; // 20px margin from right edge
    const topPosition = -50; // 20px above screen top - only bottom portion visible

    console.log(
      `📺 [BACKGROUND] Screen width: ${screenWidth}px, positioning window at (${leftPosition}, ${topPosition})`
    );

    // Create the popup window
    chrome.windows.create(
      {
        url: "https://www.linkedin.com/?mlp=1",
        type: "popup",
        width: windowWidth,
        height: windowHeight,
        left: leftPosition,
        top: topPosition,
      },
      (newWindow) => {
        console.log("Window created:", newWindow);

        if (chrome.runtime.lastError) {
          console.error("Error creating window:", chrome.runtime.lastError);
          return;
        }

        if (newWindow && newWindow.id) {
          linkedinWindowId = newWindow.id;
          console.log("LinkedIn window ID stored:", linkedinWindowId);

          // Try to capture the tab ID inside the popup window
          const tryGetTab = (attempts = 0) => {
            chrome.tabs.query({ windowId: newWindow.id }, (tabs) => {
              if (chrome.runtime.lastError) {
                console.warn(
                  "[BACKGROUND] tabs.query error:",
                  chrome.runtime.lastError.message
                );
              }
              if (tabs && tabs.length > 0) {
                linkedinTabId = tabs[0].id;
                console.log("LinkedIn tab ID stored:", linkedinTabId);

                // Broadcast that popup exists (initial count 0)
                broadcastPopupState({ exists: true, count: latestPostCount });

                // Ensure the LinkedIn tab activates its content-script auto-scroll
                tryActivateAutoScrollWithRetries(linkedinTabId);
                attachActivationOnUpdatedListener();

                // Tell the LinkedIn tab to activate its auto-scroll logic explicitly
                try {
                  chrome.tabs.sendMessage(
                    linkedinTabId,
                    { action: "activateAutoScroll" },
                    () => {
                      // Ignore errors if the content script isn't ready yet
                    }
                  );
                } catch (_) {
                  // ignore
                }
              } else if (attempts < 10) {
                setTimeout(() => tryGetTab(attempts + 1), 200);
              } else {
                console.warn(
                  "[BACKGROUND] Unable to find tab in popup window after retries"
                );
              }
            });
          };
          tryGetTab();
        }
      }
    );
  });
});

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // From universal widget: get current popup state
  if (message.action === "getPopupState") {
    const exists = Boolean(linkedinWindowId);
    sendResponse({ exists, count: exists ? latestPostCount : 0 });
    return true;
  }

  // From universal widget: focus popup window
  if (message.action === "focusPopup" && linkedinWindowId) {
    chrome.windows.update(linkedinWindowId, { focused: true }, () => {
      if (chrome.runtime.lastError) {
        sendResponse({
          success: false,
          error: chrome.runtime.lastError.message,
        });
      } else {
        sendResponse({ success: true });
      }
    });
    return true;
  }

  // From universal widget: move popup tab into current window and focus
  if (
    message.action === "movePopupTabToCurrentWindow" &&
    linkedinTabId &&
    linkedinWindowId
  ) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const currentWindowId = tabs && tabs[0] ? tabs[0].windowId : null;
      if (!currentWindowId) {
        sendResponse({ success: false, error: "No active window found" });
        return;
      }
      chrome.tabs.move(
        linkedinTabId,
        { windowId: currentWindowId, index: -1 },
        (movedTab) => {
          if (chrome.runtime.lastError || !movedTab) {
            sendResponse({
              success: false,
              error: chrome.runtime.lastError?.message || "Move failed",
            });
            return;
          }
          chrome.tabs.update(movedTab.id, { active: true }, () => {
            chrome.windows.remove(linkedinWindowId, () => {
              if (chrome.runtime.lastError) {
                console.warn(
                  "[BACKGROUND] Error removing popup window:",
                  chrome.runtime.lastError.message
                );
              }
              // Clear popup state, as popup no longer exists
              linkedinWindowId = null;
              latestPostCount = 0;
              // Keep linkedinTabId as the moved tab id, or clear to avoid stale use
              linkedinTabId = movedTab.id;
              broadcastPopupState({ exists: false });
              sendResponse({ success: true });
            });
          });
        }
      );
    });
    return true;
  }

  // From universal widget: close popup window
  if (message.action === "closePopup" && linkedinWindowId) {
    chrome.windows.remove(linkedinWindowId, () => {
      if (chrome.runtime.lastError) {
        sendResponse({
          success: false,
          error: chrome.runtime.lastError.message,
        });
        return;
      }
      linkedinWindowId = null;
      linkedinTabId = null;
      latestPostCount = 0;
      broadcastPopupState({ exists: false });
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.action === "focusWindow" && linkedinWindowId) {
    console.log("📞 [BACKGROUND] Content script requesting window focus");

    chrome.windows.update(
      linkedinWindowId,
      {
        focused: true,
      },
      (updatedWindow) => {
        if (chrome.runtime.lastError) {
          console.error(
            "❌ [BACKGROUND] Error focusing window:",
            chrome.runtime.lastError
          );
          sendResponse({
            success: false,
            error: chrome.runtime.lastError.message,
          });
        } else {
          console.log(
            "🎯 [BACKGROUND] LinkedIn window brought to focus after scrolling back to top"
          );
          sendResponse({ success: true });
        }
      }
    );

    return true; // Keep message channel open for async response
  }

  // Handle post count updates from content script
  if (message.action === "postCount") {
    const { stage, count, scrollY, elapsedTime, additionalInfo } = message.data;

    if (typeof count === "number") {
      latestPostCount = count;
      // Broadcast live updates to widgets
      broadcastPopupState({
        exists: Boolean(linkedinWindowId),
        count: latestPostCount,
      });
    }

    switch (stage) {
      case "start":
        console.log(
          `🚀 [BACKGROUND] START | Initial posts: ${count} | ScrollY: ${scrollY}px`
        );
        break;
      case "scroll":
        console.log(
          `🔄 [BACKGROUND] SCROLL | Time: ${elapsedTime}s | ScrollY: ${scrollY}px | Posts: ${count}`
        );
        break;
      case "buttonClick":
        console.log(
          `🖱️ [BACKGROUND] BUTTON CLICK | Posts: ${count} | ${additionalInfo}`
        );
        break;
      case "stopScrolling":
        console.log(
          `⏹️ [BACKGROUND] STOP SCROLLING | Final scroll posts: ${count}`
        );
        break;
      case "scrollToTop":
        console.log(`🔝 [BACKGROUND] SCROLL TO TOP | Posts before: ${count}`);
        break;
      case "backAtTop":
        console.log(
          `✅ [BACKGROUND] BACK AT TOP | Posts after: ${count} | ScrollY: ${scrollY}px`
        );
        break;
      case "windowFocused":
        console.log(
          `🎯 [BACKGROUND] WINDOW FOCUSED | Final posts: ${count} | ScrollY: ${scrollY}px`
        );
        break;
      case "monitoring":
        console.log(
          `📋 [BACKGROUND] MONITORING | ${additionalInfo} | Posts: ${count} | ScrollY: ${scrollY}px`
        );
        break;
    }

    sendResponse({ success: true });
  }
});

// Listen for window removal
chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === linkedinWindowId) {
    console.log("LinkedIn window was closed");
    linkedinWindowId = null;
    linkedinTabId = null;
    latestPostCount = 0;
    broadcastPopupState({ exists: false });
  }
});

// Helper: broadcast popup state to all tabs
function broadcastPopupState(state) {
  try {
    chrome.tabs.query({}, (tabs) => {
      if (!tabs) return;
      for (const tab of tabs) {
        if (!tab.id) continue;
        chrome.tabs.sendMessage(
          tab.id,
          { action: "popupState", ...state },
          () => {
            // Ignore errors for tabs without the widget/content script
          }
        );
      }
    });
  } catch (e) {
    console.warn("[BACKGROUND] broadcastPopupState error:", e);
  }
}

// Helper: retry activation send to guard against early send before content.js is ready
function tryActivateAutoScrollWithRetries(tabId) {
  const maxTries = 8;
  const delayMs = 300;
  let tries = 0;
  const tick = () => {
    tries++;
    try {
      chrome.tabs.sendMessage(tabId, { action: "activateAutoScroll" }, () => {
        // Even if this errors (no receiver), we keep retrying a few times
      });
    } catch (_) {
      // ignore
    }
    if (tries < maxTries) setTimeout(tick, delayMs);
  };
  tick();
}

// Helper: one-time attachment to send activation when the LinkedIn popup tab finishes loading
function attachActivationOnUpdatedListener() {
  if (activationListenerAttached) return;
  activationListenerAttached = true;
  chrome.tabs.onUpdated.addListener(function onUpdated(tabId, changeInfo, tab) {
    if (!linkedinTabId) return;
    if (tabId !== linkedinTabId) return;
    if (changeInfo.status === "complete") {
      tryActivateAutoScrollWithRetries(tabId);
    }
  });
}
