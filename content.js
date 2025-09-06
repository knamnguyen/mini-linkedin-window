// Content script for LinkedIn auto-scrolling
console.log("LinkedIn auto-scrolling content script loaded");

let scrollingActive = false;
let scrollInterval = null;
let startTime = null;
let countdownOverlay = null;
let countdownInterval = null;
let autoScrollActivated = false; // Only start when background explicitly activates

// Inject CSS to hide both vertical and horizontal scrollbars while keeping scroll functional
function injectHideScrollbarsIfNeeded() {
  if (document.getElementById("mlp-hide-scrollbars")) return;
  const style = document.createElement("style");
  style.id = "mlp-hide-scrollbars";
  style.textContent = `
    /* WebKit-based (Chrome, Safari, Edge Chromium) */
    *::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
    html::-webkit-scrollbar, body::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
    /* Firefox */
    html, body, * { scrollbar-width: none !important; }
    /* Legacy IE/Edge */
    html, body, * { -ms-overflow-style: none !important; }
  `;
  (document.head || document.documentElement).appendChild(style);
}

// Early hide: if query flag present (popup load), hide immediately at document_start to avoid flashes
try {
  const url = new URL(window.location.href);
  if (url.searchParams.get("mlp") === "1") {
    injectHideScrollbarsIfNeeded();
  }
} catch (_) {}

// Function to count fie-impression-container elements
function countImpressionContainers() {
  const containers = document.querySelectorAll(".fie-impression-container");
  console.log(
    `🔍 [DEBUG] Found ${containers.length} .fie-impression-container elements`
  );

  // Also check alternative selectors in case the class name changed
  const alternativeSelectors = [
    '[data-urn*="urn:li:activity"]',
    ".feed-shared-update-v2",
    ".occludable-update",
    '[data-id*="urn:li:activity"]',
    ".feed-shared-update-v2__description-wrapper",
  ];

  for (const selector of alternativeSelectors) {
    const altElements = document.querySelectorAll(selector);
    if (altElements.length > containers.length) {
      console.log(
        `🔍 [DEBUG] Alternative selector '${selector}' found ${altElements.length} elements (more than .fie-impression-container)`
      );
    }
  }

  return containers.length;
}

// Function to scroll down and click load more button
function autoScroll() {
  if (!scrollingActive) return;

  const currentTime = Date.now();
  const elapsedTime = currentTime - startTime;
  const currentScrollY = window.scrollY;
  const impressionCount = countImpressionContainers();

  console.log(
    `🔄 [SCROLL EVENT] Time: ${(elapsedTime / 1000).toFixed(
      1
    )}s | ScrollY: ${currentScrollY}px | Posts (.fie-impression-container): ${impressionCount}`
  );

  // Send scroll event to background
  sendPostCountToBackground("scroll");

  // Stop after 10 seconds
  if (elapsedTime >= 10000) {
    console.log("⏹️ [STOP SCROLLING] 10 seconds elapsed, stopping auto-scroll");
    sendPostCountToBackground("stopScrolling");
    stopAutoScrolling();

    // Scroll back to top after stopping
    setTimeout(() => {
      const beforeScrollBackCount = countImpressionContainers();
      console.log(
        `🔝 [SCROLL TO TOP] Starting scroll back to top | Posts before scroll back: ${beforeScrollBackCount}`
      );
      sendPostCountToBackground("scrollToTop");
      window.scrollTo({ top: 0, behavior: "smooth" });

      // Wait for scroll to complete, then count and request window focus
      setTimeout(() => {
        const afterScrollBackCount = countImpressionContainers();
        console.log(
          `✅ [BACK AT TOP] Scrolled back to top completed | Posts after scroll back: ${afterScrollBackCount} | ScrollY: ${window.scrollY}px`
        );
        sendPostCountToBackground("backAtTop");

        console.log(
          "📞 [FOCUS REQUEST] Requesting window focus after scrolling to top"
        );
        chrome.runtime.sendMessage({ action: "focusWindow" }, (response) => {
          if (response && response.success) {
            const finalCount = countImpressionContainers();
            console.log(
              `🎯 [WINDOW FOCUSED] Window focus successful | Final post count: ${finalCount} | ScrollY: ${window.scrollY}px`
            );
            sendPostCountToBackground("windowFocused");

            // Start monitoring post count every second for 5 seconds after window focus
            startPostCountMonitoring();
          } else {
            console.error(
              "❌ [FOCUS ERROR] Window focus request failed:",
              response?.error
            );
          }
        });
      }, 1000); // Wait 1 second for smooth scroll to complete
    }, 500);

    return;
  }

  // Scroll down by a small amount
  window.scrollBy({ top: 200, behavior: "smooth" });

  // Look for and click the "Load more" button
  const loadMoreButton = document.querySelector(
    ".scaffold-finite-scroll__load-button"
  );
  if (loadMoreButton && loadMoreButton.offsetParent !== null) {
    console.log(
      `🖱️ [BUTTON CLICK] Found and clicking primary load more button | Posts: ${impressionCount}`
    );
    sendPostCountToBackground(
      "buttonClick",
      "Primary .scaffold-finite-scroll__load-button"
    );
    loadMoreButton.click();
  }

  // Also try alternative selectors for load more buttons
  const alternativeButtons = [
    'button[aria-label*="more"]',
    "button[data-finite-scroll-hotkey]",
    ".infinite-scroller-show-more-button",
  ];

  for (const selector of alternativeButtons) {
    const button = document.querySelector(selector);
    if (button && button.offsetParent !== null) {
      console.log(
        `🖱️ [ALT BUTTON CLICK] Found and clicking button with selector: ${selector} | Posts: ${impressionCount}`
      );
      sendPostCountToBackground(
        "buttonClick",
        `Alternative selector: ${selector}`
      );
      button.click();
      break;
    }
  }
}

// Function to send post count to background script
function sendPostCountToBackground(stage, additionalInfo = "") {
  const count = countImpressionContainers();
  const scrollY = window.scrollY;
  const elapsedTime = startTime
    ? ((Date.now() - startTime) / 1000).toFixed(1)
    : "0.0";

  console.log(
    `📤 [CONTENT] Sending message to background: ${stage} | Posts: ${count}`
  );

  chrome.runtime.sendMessage(
    {
      action: "postCount",
      data: {
        stage,
        count,
        scrollY,
        elapsedTime,
        additionalInfo,
      },
    },
    (response) => {
      if (chrome.runtime.lastError) {
        console.error(
          "❌ [CONTENT] Error sending message to background:",
          chrome.runtime.lastError.message
        );
      } else {
        console.log(
          `✅ [CONTENT] Message sent successfully: ${stage}`,
          response
        );
      }
    }
  );
}

// Function to create countdown overlay
function createCountdownOverlay() {
  console.log("🎨 [OVERLAY] Creating countdown overlay");

  // Remove existing overlay if any
  removeCountdownOverlay();

  // Create overlay element
  countdownOverlay = document.createElement("div");
  countdownOverlay.id = "linkedin-autoScroll-overlay";
  countdownOverlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background-color: rgba(0, 0, 0, 0.9);
    z-index: 99999;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    pointer-events: none;
  `;

  // Create countdown number element
  const countdownNumber = document.createElement("div");
  countdownNumber.id = "countdown-number";
  countdownNumber.style.cssText = `
    color: white;
    font-size: 120px;
    font-weight: bold;
    text-align: center;
    text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.8);
  `;
  countdownNumber.textContent = "10";

  countdownOverlay.appendChild(countdownNumber);
  document.body.appendChild(countdownOverlay);

  console.log("✅ [OVERLAY] Countdown overlay created and added to DOM");
}

// Function to update countdown overlay
function updateCountdownOverlay(seconds) {
  if (countdownOverlay) {
    const countdownNumber = countdownOverlay.querySelector("#countdown-number");
    if (countdownNumber) {
      countdownNumber.textContent = seconds.toString();
      console.log(`🔢 [OVERLAY] Countdown updated: ${seconds}`);
    }
  }
}

// Function to remove countdown overlay
function removeCountdownOverlay() {
  if (countdownOverlay) {
    countdownOverlay.remove();
    countdownOverlay = null;
    console.log("🗑️ [OVERLAY] Countdown overlay removed");
  }
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

// Function to start countdown timer
function startCountdownTimer() {
  console.log("⏱️ [COUNTDOWN] Starting 10-second countdown timer");

  let secondsRemaining = 10;

  countdownInterval = setInterval(() => {
    secondsRemaining--;
    updateCountdownOverlay(secondsRemaining);

    if (secondsRemaining <= 0) {
      clearInterval(countdownInterval);
      countdownInterval = null;
      removeCountdownOverlay();
      console.log("✅ [COUNTDOWN] Countdown timer completed");
    }
  }, 1000);
}

// Function to start auto-scrolling
function startAutoScrolling() {
  if (scrollingActive) return;

  const initialCount = countImpressionContainers();
  console.log(
    `🚀 [START] Starting auto-scrolling for 10 seconds | Initial posts: ${initialCount} | ScrollY: ${window.scrollY}px`
  );

  // Create and start countdown overlay
  createCountdownOverlay();
  startCountdownTimer();

  // Send to background script
  sendPostCountToBackground("start");

  scrollingActive = true;
  startTime = Date.now();

  // Scroll immediately
  autoScroll();

  // Set interval to scroll every 500ms
  scrollInterval = setInterval(autoScroll, 500);
}

// Function to stop auto-scrolling
function stopAutoScrolling() {
  scrollingActive = false;
  if (scrollInterval) {
    clearInterval(scrollInterval);
    scrollInterval = null;
  }
  console.log("Auto-scrolling stopped");
}

// Function to monitor post count for 5 seconds after window focus
function startPostCountMonitoring() {
  console.log(
    "📋 [MONITOR] Starting 5-second post count monitoring after window focus"
  );

  let monitoringSeconds = 0;
  const maxMonitoringSeconds = 5;

  const monitorInterval = setInterval(() => {
    monitoringSeconds++;
    const currentCount = countImpressionContainers();
    const scrollY = window.scrollY;

    console.log(
      `📋 [MONITOR] Second ${monitoringSeconds}/${maxMonitoringSeconds} | Posts: ${currentCount} | ScrollY: ${scrollY}px`
    );

    // Send to background script too
    chrome.runtime.sendMessage({
      action: "postCount",
      data: {
        stage: "monitoring",
        count: currentCount,
        scrollY: scrollY,
        elapsedTime: `${monitoringSeconds}s`,
        additionalInfo: `Post-focus monitoring ${monitoringSeconds}/${maxMonitoringSeconds}`,
      },
    });

    if (monitoringSeconds >= maxMonitoringSeconds) {
      clearInterval(monitorInterval);
      console.log(
        `✅ [MONITOR] Post count monitoring completed after ${maxMonitoringSeconds} seconds | Final count: ${currentCount}`
      );
    }
  }, 1000); // Every second for 5 seconds
}

// Function to wait for LinkedIn posts to load
function waitForPostsToLoad() {
  console.log("🕰️ [LOADING] Waiting for LinkedIn posts to load...");

  let attempts = 0;
  const maxAttempts = 10; // Try for 10 seconds

  const checkInterval = setInterval(() => {
    attempts++;
    const postCount = countImpressionContainers();

    console.log(
      `🕰️ [LOADING] Attempt ${attempts}/${maxAttempts} | Found ${postCount} posts`
    );

    // If we found posts or tried too many times, start scrolling
    if (postCount > 1 || attempts >= maxAttempts) {
      clearInterval(checkInterval);

      if (postCount > 1) {
        console.log(
          `✅ [LOADING] Posts loaded! Found ${postCount} posts. Starting auto-scroll.`
        );
      } else {
        console.log(
          `⚠️ [LOADING] Timeout waiting for posts. Starting anyway with ${postCount} posts.`
        );
      }

      startAutoScrolling();
    }
  }, 1000); // Check every second
}

// Start auto-scrolling only when activated by background (popup launch)
// Wait a bit for the page to fully load
setTimeout(() => {
  if (!autoScrollActivated) {
    console.log(
      "[AUTO] Not activated by background; skipping auto-scroll init"
    );
    return;
  }
  if (
    window.location.pathname === "/feed/" ||
    window.location.pathname === "/" ||
    window.location.pathname.includes("/feed")
  ) {
    console.log("LinkedIn feed detected, waiting for posts to load");
    // Ensure scrollbars are hidden in popup flow
    injectHideScrollbarsIfNeeded();
    waitForPostsToLoad();
  } else {
    console.log("Not on LinkedIn feed, skipping auto-scroll");
  }
}, 3000); // Wait 3 seconds for initial page load

// Handle page navigation (for single-page app behavior)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    console.log("Page navigation detected:", url);

    // Stop any existing scrolling
    stopAutoScrolling();

    // Start scrolling if we're on the feed and activated
    setTimeout(() => {
      if (
        autoScrollActivated &&
        (url.includes("/feed") || url === "https://www.linkedin.com/")
      ) {
        console.log("Navigated to feed, starting auto-scroll");
        startAutoScrolling();
      }
    }, 2000);
  }
}).observe(document, { subtree: true, childList: true });

// Listen for activation from background to enable auto-scroll/countdown logic
chrome.runtime.onMessage.addListener((message) => {
  if (message && message.action === "activateAutoScroll") {
    autoScrollActivated = true;
    console.log("[AUTO] Activation received from background");
    injectHideScrollbarsIfNeeded();
    // If we're already on feed, kick off load wait immediately
    if (
      window.location.pathname === "/feed/" ||
      window.location.pathname === "/" ||
      window.location.pathname.includes("/feed")
    ) {
      waitForPostsToLoad();
    }
  }
});
