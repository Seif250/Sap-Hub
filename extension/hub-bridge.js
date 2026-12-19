// ============================================================================
// SAP Copilot Extension - Hub Bridge (Content Script v1.3.0 - Turbo Port)
// Connects SAP Hub (Cloudflare Pages or Localhost) to Extension Background
// Uses a persistent chrome.runtime.Port to keep the MV3 Service Worker warm!
// ============================================================================

(function () {
  const BRIDGE_VERSION = "1.3.0";

  // Mark the document so the web page knows the extension bridge is installed
  try {
    document.documentElement.setAttribute("data-sap-hub-bridge", BRIDGE_VERSION);
  } catch (e) {}

  // Broadcast readiness event
  try {
    window.postMessage({
      source: "SAP_BRIDGE",
      type: "ANNOUNCE",
      version: BRIDGE_VERSION
    }, "*");
  } catch (e) {}

  let port = null;
  let portHealthy = false;
  let keepAliveTimer = null;

  function postCookiesResp(requestId, res, errMsg) {
    window.postMessage({
      source: "SAP_BRIDGE",
      type: "GET_ACTIVE_COOKIES_RESP",
      requestId,
      ok: !errMsg && res && !res.error,
      cookie: res ? res.cookie : "",
      hasSessionId: res ? res.hasSession : false,
      cookieCount: res ? res.cookieCount : 0,
      updatedAt: res ? res.syncedAt : null,
      error: errMsg || (res && res.error)
    }, "*");
  }

  function postProxyResp(requestId, response, errMsg) {
    if (errMsg) {
      window.postMessage({
        source: "SAP_BRIDGE",
        type: "SAP_PROXY_RESP",
        requestId,
        error: errMsg
      }, "*");
    } else {
      window.postMessage({
        source: "SAP_BRIDGE",
        type: "SAP_PROXY_RESP",
        requestId,
        response
      }, "*");
    }
  }

  function ensurePort() {
    if (port && portHealthy) return port;
    try {
      port = chrome.runtime.connect({ name: "sap-hub-port" });
      portHealthy = true;

      port.onMessage.addListener((msg) => {
        if (!msg || !msg.type) return;
        if (msg.type === "GET_ACTIVE_COOKIES_RESP") {
          postCookiesResp(msg.requestId, msg.res, msg.error);
        } else if (msg.type === "SAP_PROXY_RESP") {
          postProxyResp(msg.requestId, msg.response, msg.error);
        } else if (msg.type === "PONG" && msg.requestId) {
          window.postMessage({
            source: "SAP_BRIDGE",
            type: "PONG",
            requestId: msg.requestId,
            version: msg.version || BRIDGE_VERSION,
            ok: true
          }, "*");
        }
      });

      port.onDisconnect.addListener(() => {
        port = null;
        portHealthy = false;
      });
    } catch (e) {
      port = null;
      portHealthy = false;
    }
    return port;
  }

  function startKeepAlive() {
    if (keepAliveTimer) return;
    keepAliveTimer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const p = ensurePort();
      if (p) {
        try {
          p.postMessage({ type: "PING" });
        } catch (e) {
          port = null;
          portHealthy = false;
        }
      }
    }, 20000);
  }

  // Open warm port immediately on visible pages
  if (document.visibilityState === "visible") {
    ensurePort();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      const p = ensurePort();
      if (p) {
        try { p.postMessage({ type: "PING" }); } catch (e) { port = null; portHealthy = false; }
      }
    }
  });
  startKeepAlive();

  // Handle messages dispatched by the web application (app.js / sap-service.js)
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "SAP_HUB_CLIENT") {
      return;
    }

    const { type, requestId, payload } = event.data;

    // 1. Ping / Handshake
    if (type === "PING") {
      ensurePort();
      window.postMessage({
        source: "SAP_BRIDGE",
        type: "PONG",
        requestId,
        version: BRIDGE_VERSION,
        ok: true
      }, "*");
      return;
    }

    // 2. Direct Cookie Fetching (Persistent Port -> sendMessage fallback)
    if (type === "GET_ACTIVE_COOKIES") {
      const p = ensurePort();
      if (p) {
        try {
          p.postMessage({ type: "GET_ACTIVE_COOKIES", requestId });
          return;
        } catch (e) {
          port = null;
          portHealthy = false;
        }
      }
      try {
        chrome.runtime.sendMessage({ action: "GET_ACTIVE_COOKIES" }, (res) => {
          const lastErr = chrome.runtime.lastError;
          postCookiesResp(requestId, res, lastErr ? lastErr.message : null);
        });
      } catch (err) {
        postCookiesResp(requestId, null, err.message);
      }
      return;
    }

    // 3. Direct SAP Web Dynpro Proxy (Persistent Port -> sendMessage fallback)
    if (type === "SAP_PROXY") {
      const p = ensurePort();
      if (p) {
        try {
          p.postMessage({ type: "SAP_PROXY", requestId, payload });
          return;
        } catch (e) {
          port = null;
          portHealthy = false;
        }
      }
      try {
        chrome.runtime.sendMessage({ action: "SAP_PROXY", payload }, (res) => {
          const lastErr = chrome.runtime.lastError;
          postProxyResp(requestId, res, lastErr ? lastErr.message : null);
        });
      } catch (err) {
        postProxyResp(requestId, null, err.message);
      }
    }
  });

  console.log(`[SAP Copilot Bridge] Active v${BRIDGE_VERSION} (Turbo Port) on ${window.location.origin}`);
})();
