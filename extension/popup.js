function showToast(message, isLegacy) {
  const toast = document.getElementById("modeToast");
  if (!toast) return;
  toast.textContent = message;
  toast.className = "toast show " + (isLegacy ? "toast-red" : "toast-green");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.remove("show");
  }, 2600);
}

function pulseButton(btn) {
  if (!btn) return;
  btn.classList.remove("btn-pop");
  void btn.offsetWidth; // trigger reflow
  btn.classList.add("btn-pop");
}

function updateUI() {
  chrome.storage.local.get(["lastSync", "hasSession", "status", "legacyGlobalCookieMode"], (res) => {
    const badge = document.getElementById("statusBadge");
    const lastTxt = document.getElementById("lastSyncTxt");
    const sessTxt = document.getElementById("sessionTxt");
    const modeBadge = document.getElementById("modeBadge");
    const modeCard = document.getElementById("modeCard");
    const legacyOnBtn = document.getElementById("legacyOnBtn");
    const legacyOffBtn = document.getElementById("legacyOffBtn");

    const isLegacy = !!res.legacyGlobalCookieMode;

    if (isLegacy) {
      modeBadge.className = "badge badge-red pulse-badge";
      modeBadge.innerHTML = '<span class="dot"></span>Legacy (Bug ON)';
      modeCard.classList.add("card-danger");
      modeCard.classList.remove("card-safe");
      legacyOnBtn.classList.add("btn-active-red");
      legacyOffBtn.classList.remove("btn-active-green");
      legacyOnBtn.textContent = "✓ Legacy Active";
      legacyOffBtn.textContent = "Restore Safe Mode";
    } else {
      modeBadge.className = "badge badge-green";
      modeBadge.innerHTML = '<span class="dot"></span>Isolated (Safe)';
      modeCard.classList.add("card-safe");
      modeCard.classList.remove("card-danger");
      legacyOffBtn.classList.add("btn-active-green");
      legacyOnBtn.classList.remove("btn-active-red");
      legacyOnBtn.textContent = "Enable Legacy (Bug)";
      legacyOffBtn.textContent = "✓ Safe Mode Active";
    }

    if (res.lastSync) {
      const dt = new Date(res.lastSync);
      lastTxt.innerText = dt.toLocaleTimeString();
      badge.className = "badge badge-green";
      badge.innerHTML = '<span class="dot"></span>Active';
    } else {
      lastTxt.innerText = "Waiting for SAP...";
      badge.className = "badge badge-amber";
      badge.innerHTML = '<span class="dot"></span>Waiting';
    }

    if (res.hasSession) {
      sessTxt.innerText = "SAP_SESSIONID: Detected & Fresh ✅";
      sessTxt.style.color = "#047857";
    } else {
      sessTxt.innerText = "SAP_SESSIONID: Not found yet";
      sessTxt.style.color = "#b45309";
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const syncBtn = document.getElementById("syncBtn");
  const legacyOnBtn = document.getElementById("legacyOnBtn");
  const legacyOffBtn = document.getElementById("legacyOffBtn");

  syncBtn.addEventListener("click", () => {
    pulseButton(syncBtn);
    syncBtn.textContent = "⏳ Syncing...";
    chrome.runtime.sendMessage({ action: "forceSync" }, () => {
      syncBtn.textContent = "✅ Synced!";
      updateUI();
      setTimeout(() => {
        syncBtn.textContent = "🔄 Sync Now";
      }, 1500);
    });
  });

  legacyOnBtn.addEventListener("click", () => {
    pulseButton(legacyOnBtn);
    chrome.runtime.sendMessage({ action: "SET_LEGACY_MODE", enabled: true }, () => {
      updateUI();
      showToast("⚠️ Legacy Bug Mode Activated!", true);
    });
  });

  legacyOffBtn.addEventListener("click", () => {
    pulseButton(legacyOffBtn);
    chrome.runtime.sendMessage({ action: "SET_LEGACY_MODE", enabled: false }, () => {
      updateUI();
      showToast("✅ Safe Isolated Mode Restored!", false);
    });
  });

  updateUI();
});
