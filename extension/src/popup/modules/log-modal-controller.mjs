// WebMCP Translator Kit — Popup Module: Modal, Navigation & Runtime Helpers
// Extracts focus restoration, roving tab keyboard nav, version lookup, and runtime messaging.

export function getAppVersion() {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
      const ver = chrome.runtime.getManifest()?.version;
      if (typeof ver === 'string' && ver.trim()) return `v${ver.trim()}`;
    }
  } catch {}
  return 'v0.1.4';
}

export function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        const err = chrome.runtime.lastError;
        resolve(err ? { error: { code: 'RUNTIME_MESSAGE_FAILED', message: err.message || 'Extension message failed' } } : response);
      });
    } catch (err) {
      resolve({ error: { code: 'ERROR', message: String((err && err.message) || err) } });
    }
  });
}

export function setConfigToastMessage(targetEl, msg, isError = false) {
  if (!targetEl) return;
  targetEl.textContent = msg;
  targetEl.className = 'config-message ' + (isError ? 'error' : 'success');
  setTimeout(() => { if (targetEl.textContent === msg) targetEl.textContent = ''; }, 4000);
}

export function resolveModalOpener(options, { modalOverlay, menuOverlay, btnHeaderMenu }) {
  const inModal = (el) => Boolean(modalOverlay && (el === modalOverlay || (typeof modalOverlay.contains === 'function' && modalOverlay.contains(el))));
  const inMenu = (el) => Boolean(menuOverlay && typeof menuOverlay.contains === 'function' && menuOverlay.contains(el));

  if (options && options.opener && !inModal(options.opener)) {
    return options.opener;
  }
  if (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body && !inMenu(document.activeElement) && !inModal(document.activeElement)) {
    return document.activeElement;
  }
  return btnHeaderMenu;
}

export function handleRovingTabKeydown(e, buttons, currentIdx, onSelect) {
  if (currentIdx === -1 || !Array.isArray(buttons) || buttons.length === 0) return;
  let nextIdx = -1;
  if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % buttons.length;
  else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = buttons.length - 1;

  if (nextIdx !== -1) {
    e.preventDefault();
    const nextBtn = buttons[nextIdx];
    if (typeof onSelect === 'function') onSelect(nextBtn);
    if (nextBtn && typeof nextBtn.focus === 'function') nextBtn.focus();
  }
}

export function exposeWindowHelpers(map) {
  if (typeof window !== 'undefined' && map && typeof map === 'object') {
    Object.assign(window, map);
  }
}

export async function removeFallbackEntry(fb, idx, {
  isSettingsLoaded,
  setConfigMsg,
  configMessageConnect,
  getSettingsNotLoadedMsg,
  fallbackKeyPresence,
  fallbacks,
  renderFallbackRows,
  renderAllModelDropdowns,
  flushAutosave
}) {
  if (!isSettingsLoaded()) {
    setConfigMsg(configMessageConnect, getSettingsNotLoadedMsg(), true);
    return;
  }
  if (fb.id) {
    const res = await sendRuntimeMessage({ action: 'DELETE_FALLBACK_KEY', id: fb.id });
    if (!res || res.error || res.ok === false) {
      setConfigMsg(configMessageConnect, res?.error?.message || 'Failed to delete fallback key', true);
      return;
    }
    delete fallbackKeyPresence[fb.id];
  }
  fallbacks.splice(idx, 1);
  renderFallbackRows();
  renderAllModelDropdowns();
  flushAutosave();
}
