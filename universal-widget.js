// Universal widget content script - renders floating circular button with live post count
// Appears on all sites except LinkedIn when the LinkedIn popup exists

(function () {
  const WIDGET_ID = "mlp-universal-widget-container";
  const BUTTON_ID = "mlp-widget-button";
  const MENU_ID = "mlp-widget-menu";
  let isDragging = false;
  let dragStartY = 0;
  let startTop = 16;
  let cleanupOutsideClick = null;

  function ensureWidgetContainer() {
    let container = document.getElementById(WIDGET_ID);
    if (container) return container;
    container = document.createElement("div");
    container.id = WIDGET_ID;
    container.style.cssText = [
      "position: fixed",
      "top: 16px",
      "right: 16px",
      "z-index: 2147483647",
      "display: none",
      "font-family: -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif",
    ].join(";");
    document.documentElement.appendChild(container);
    return container;
  }

  function createButton() {
    const btn = document.createElement("div");
    btn.id = BUTTON_ID;
    btn.textContent = "0";
    btn.title = "LinkedIn posts loaded";
    btn.style.cssText = [
      "width: 48px",
      "height: 48px",
      "border-radius: 24px",
      "background: #1e90ff",
      "color: #ffffff",
      "display: flex",
      "align-items: center",
      "justify-content: center",
      "font-weight: 700",
      "font-size: 16px",
      "box-shadow: 0 6px 18px rgba(0,0,0,0.25)",
      "cursor: grab",
      "user-select: none",
    ].join(";");

    // Drag vertical only
    btn.addEventListener("mousedown", (e) => {
      isDragging = true;
      dragStartY = e.clientY;
      const rect = btn.getBoundingClientRect();
      startTop = rect.top;
      btn.style.cursor = "grabbing";
      e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!isDragging) return;
      const deltaY = e.clientY - dragStartY;
      let nextTop = startTop + deltaY;
      const minTop = 8;
      const maxTop = Math.max(minTop, window.innerHeight - 56);
      nextTop = Math.min(Math.max(nextTop, minTop), maxTop);
      const container = document.getElementById(WIDGET_ID);
      if (container) container.style.top = `${Math.round(nextTop)}px`;
    });

    window.addEventListener("mouseup", () => {
      if (!isDragging) return;
      isDragging = false;
      const container = document.getElementById(WIDGET_ID);
      if (container) container.style.cursor = "grab";
    });

    // Toggle menu on click if not dragging
    btn.addEventListener("click", () => {
      if (isDragging) return;
      toggleMenu();
    });

    return btn;
  }

  function createMenu() {
    const menu = document.createElement("div");
    menu.id = MENU_ID;
    menu.style.cssText = [
      "position: absolute",
      "top: 56px",
      "right: 0",
      "background: #ffffff",
      "color: #111827",
      "border-radius: 10px",
      "box-shadow: 0 10px 25px rgba(0,0,0,0.15)",
      "padding: 6px",
      "width: 220px",
      "display: none",
    ].join(";");

    function addItem(label, action) {
      const item = document.createElement("button");
      item.textContent = label;
      item.style.cssText = [
        "width: 100%",
        "text-align: left",
        "padding: 10px 12px",
        "border: none",
        "background: transparent",
        "border-radius: 8px",
        "cursor: pointer",
        "font-size: 14px",
      ].join(";");
      item.addEventListener("mouseenter", () => {
        item.style.background = "#f3f4f6";
      });
      item.addEventListener("mouseleave", () => {
        item.style.background = "transparent";
      });
      item.addEventListener("click", async () => {
        hideMenu();
        try {
          const res = await chrome.runtime.sendMessage({ action });
          if (!res || res.success === false) {
            // no-op; silently fail
          }
        } catch (_) {
          // ignore
        }
      });
      menu.appendChild(item);
    }

    addItem("Bring window to top", "focusPopup");
    addItem(
      "Bring window here as tab and focus",
      "movePopupTabToCurrentWindow"
    );
    addItem("Close window", "closePopup");

    return menu;
  }

  function toggleMenu() {
    const menu = document.getElementById(MENU_ID) || createMenu();
    const container = ensureWidgetContainer();
    if (!menu.parentElement) container.appendChild(menu);
    const isOpen = menu.style.display !== "none";
    if (isOpen) {
      hideMenu();
    } else {
      showMenu();
    }
  }

  function showMenu() {
    const menu = document.getElementById(MENU_ID) || createMenu();
    const container = ensureWidgetContainer();
    if (!menu.parentElement) container.appendChild(menu);
    menu.style.display = "block";
    cleanupOutsideClick = (e) => {
      const root = document.getElementById(WIDGET_ID);
      if (root && !root.contains(e.target)) hideMenu();
    };
    window.addEventListener("mousedown", cleanupOutsideClick, true);
  }

  function hideMenu() {
    const menu = document.getElementById(MENU_ID);
    if (menu) menu.style.display = "none";
    if (cleanupOutsideClick) {
      window.removeEventListener("mousedown", cleanupOutsideClick, true);
      cleanupOutsideClick = null;
    }
  }

  function mountIfNeeded() {
    const container = ensureWidgetContainer();
    if (!document.getElementById(BUTTON_ID)) {
      container.appendChild(createButton());
    }
  }

  function showWidget() {
    mountIfNeeded();
    const container = ensureWidgetContainer();
    container.style.display = "block";
  }

  function hideWidget() {
    const container = ensureWidgetContainer();
    container.style.display = "none";
    hideMenu();
  }

  function updateCount(n) {
    const btn = document.getElementById(BUTTON_ID);
    if (btn) btn.textContent = String(n || 0);
  }

  // Listen for background broadcasts
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.action !== "popupState") return;
    if (msg.exists) {
      showWidget();
      if (typeof msg.count === "number") updateCount(msg.count);
    } else {
      hideWidget();
    }
  });

  // Query initial state on load
  try {
    chrome.runtime.sendMessage({ action: "getPopupState" }, (res) => {
      if (!res) return;
      if (res.exists) {
        showWidget();
        updateCount(res.count || 0);
      } else {
        hideWidget();
      }
    });
  } catch (_) {
    // ignore
  }
})();
