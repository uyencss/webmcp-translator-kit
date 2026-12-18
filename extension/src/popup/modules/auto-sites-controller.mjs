// WebMCP Translator Kit — Auto-Translate Sites Controller Module
// Provides domain logic for managing per-site translation rules, host permission checks,
// status dot indicators, and draft origin row lifecycle.

import { normalizeOrigin, normalizeOrigin as extractOrigin } from '../../consent.mjs';

export function showAutoSiteError(autoSiteError, msg) {
  if (!autoSiteError) return;
  autoSiteError.textContent = msg;
  autoSiteError.style.display = 'block';
}

export function hideAutoSiteError(autoSiteError) {
  if (!autoSiteError) return;
  autoSiteError.textContent = '';
  autoSiteError.style.display = 'none';
}

// Shared: grant host permission + enable site consent for an origin.
// Must run inside a user gesture (button click). Adding an origin to the
// auto list alone is NOT enough — the auto-start gate also requires site
// consent + host permission, otherwise auto-translate silently does nothing.
export async function enableSiteForOrigin(origin, sendMsg) {
  const siteOrigin = extractOrigin(origin) || origin;
  let granted = false;
  try {
    if (chrome.permissions && typeof chrome.permissions.contains === 'function') {
      granted = await chrome.permissions.contains({ origins: [siteOrigin + '/*'] });
    }
    if (!granted && chrome.permissions && typeof chrome.permissions.request === 'function') {
      granted = await chrome.permissions.request({ origins: [siteOrigin + '/*'] });
    } else if (!chrome.permissions) {
      granted = true;
    }
  } catch {
    granted = false;
  }
  if (!granted) return { ok: false, reason: 'permission' };
  const resp = await sendMsg({ action: 'SET_SITE_ENABLED', origin: siteOrigin, enabled: true });
  if (chrome.runtime.lastError || !resp || resp.error) {
    return { ok: false, reason: 'save', error: (resp && resp.error) || chrome.runtime.lastError };
  }
  return { ok: true };
}

// Per-row status dots: green = permission granted + autoStart on (auto will
// run); amber = in list but missing permission/consent (auto silent);
// grey = autoStart off.
export async function refreshSiteDots({ autoSitesList, autoTranslateSites = [], currentUiLocale, t }) {
  if (!autoSitesList) return;
  const cards = autoSitesList.querySelectorAll('.auto-site-card');
  for (const card of cards) {
    const origin = card.dataset ? card.dataset.origin : null;
    const dot = card.querySelector('.site-dot');
    const powerBtn = card.querySelector('.btn-site-enable');
    if (!dot || !origin) continue;
    let granted = false;
    try {
      if (chrome.permissions && typeof chrome.permissions.contains === 'function') {
        granted = await chrome.permissions.contains({ origins: [origin + '/*'] });
      }
    } catch {}
    const site = autoTranslateSites.find((s) => (s.origin || s) === origin);
    const autoOn = site && site.autoStart !== false;
    const state = !autoOn ? 'off' : (granted ? 'on' : 'standby');
    dot.dataset.state = state;
    dot.title = state === 'on'
      ? t(currentUiLocale, 'site_state_on', { origin })
      : state === 'standby'
        ? t(currentUiLocale, 'site_state_standby', { origin })
        : t(currentUiLocale, 'site_state_off', { origin });
    if (powerBtn) {
      powerBtn.classList.toggle('enabled', granted);
      powerBtn.title = granted
        ? t(currentUiLocale, 'site_btn_enabled', { origin })
        : t(currentUiLocale, 'site_btn_enable', { origin });
    }
  }
}

// Commit a validated origin to the auto list: save + enable consent in the
// same gesture (the auto-start gate needs both, otherwise silent no-op).
export async function commitAutoSite({
  norm,
  settingsLoaded,
  autoTranslateSites = [],
  savedSettings,
  sendMsg,
  enableSiteForOriginFn,
  currentConsent,
  loadConsent,
  renderAutoSites,
  refreshSiteDotsFn,
  showAutoSiteErrorFn,
  getSettingsNotLoadedMsg,
  currentUiLocale,
  t,
  quiesceAutosave,
  markDirty
}) {
  if (!settingsLoaded) {
    showAutoSiteErrorFn(getSettingsNotLoadedMsg());
    return false;
  }
  if (autoTranslateSites.some((s) => (s.origin || s) === norm)) {
    showAutoSiteErrorFn(t(currentUiLocale, 'err_site_exists', { origin: norm }));
    return false;
  }
  if (autoTranslateSites.length >= 200) {
    showAutoSiteErrorFn(t(currentUiLocale, 'err_site_max_reached'));
    return false;
  }
  const hadPendingAutosave = typeof quiesceAutosave === 'function' ? Boolean(await quiesceAutosave()) : false;
  try {
    const prevList = [...autoTranslateSites];
    const newEntry = { origin: norm, mode: 'inherit', autoStart: true, sourceLanguage: null, targetLanguage: null };
    const updatedList = [...autoTranslateSites, newEntry];
    autoTranslateSites.length = 0;
    autoTranslateSites.push(...updatedList);
    if (savedSettings) {
      savedSettings.autoTranslateSites = JSON.parse(JSON.stringify(updatedList));
    }
    const saveResp = await sendMsg({ action: 'SAVE_SETTINGS', settings: { autoTranslateSites: updatedList } });
    if (chrome.runtime.lastError || !saveResp || saveResp.error) {
      autoTranslateSites.length = 0;
      autoTranslateSites.push(...prevList);
      if (savedSettings) {
        savedSettings.autoTranslateSites = JSON.parse(JSON.stringify(prevList));
      }
      const err = (saveResp && saveResp.error) || chrome.runtime.lastError || {};
      showAutoSiteErrorFn(t(currentUiLocale, 'err_add_site_failed', { error: (err && err.message) || t(currentUiLocale, 'err_cannot_save') }));
      return false;
    }
    if (typeof renderAutoSites === 'function') renderAutoSites();
    const enableRes = await enableSiteForOriginFn(norm);
    if (!enableRes.ok) {
      showAutoSiteErrorFn(enableRes.reason === 'permission'
        ? t(currentUiLocale, 'msg_site_added_need_perm', { origin: norm })
        : t(currentUiLocale, 'msg_site_added_enable_failed', { origin: norm }));
    }
    const targetOrigin = extractOrigin(norm) || norm;
    if (currentConsent && targetOrigin === currentConsent.siteOrigin && typeof loadConsent === 'function') {
      await loadConsent();
    }
    if (typeof refreshSiteDotsFn === 'function') {
      refreshSiteDotsFn();
    }
    return true;
  } finally {
    if (hadPendingAutosave && typeof markDirty === 'function') {
      markDirty();
    }
  }
}

// Draft row: opened by the + icon. Input is prefilled with the current
// page origin, or left empty when the current page is already listed
// (or is not a valid HTTP(S) page).
export function openDraftAutoSite({
  autoSitesList,
  activeTab,
  autoTranslateSites = [],
  currentUiLocale,
  SVG_ICONS,
  commitAutoSiteFn,
  showAutoSiteErrorFn,
  hideAutoSiteErrorFn,
  t
}) {
  if (!autoSitesList) return;
  hideAutoSiteErrorFn();
  if (autoSitesList.querySelector('.auto-site-draft')) {
    const existing = autoSitesList.querySelector('.auto-site-draft input');
    if (existing) existing.focus();
    return;
  }
  let prefill = '';
  const tabUrl = activeTab && activeTab.url ? activeTab.url : '';
  const curOrigin = tabUrl ? normalizeOrigin(tabUrl) : null;
  if (curOrigin && !autoTranslateSites.some((s) => (s.origin || s) === curOrigin)) {
    prefill = curOrigin;
  }

  const draft = document.createElement('div');
  draft.className = 'auto-site-card auto-site-draft';
  draft.setAttribute('role', 'listitem');

  const row = document.createElement('div');
  row.className = 'input-with-button';

  const input = document.createElement('input');
  input.type = 'text';
  input.id = 'input-auto-site-draft';
  input.placeholder = 'https://example.com';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', t(currentUiLocale, 'site_draft_input_aria'));
  input.value = prefill;

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = 'btn-icon btn-sm';
  confirmBtn.title = t(currentUiLocale, 'btn_add_site_confirm_title');
  confirmBtn.setAttribute('aria-label', t(currentUiLocale, 'btn_add_site_confirm_title'));
  confirmBtn.innerHTML = SVG_ICONS.check;

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn-icon btn-sm';
  cancelBtn.title = t(currentUiLocale, 'btn_cancel_title');
  cancelBtn.setAttribute('aria-label', t(currentUiLocale, 'btn_cancel_title'));
  cancelBtn.innerHTML = '<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6l-12 12"/><path d="M6 6l12 12"/></svg>';

  const doConfirm = async () => {
    const val = input.value.trim();
    if (!val) {
      showAutoSiteErrorFn(t(currentUiLocale, 'err_origin_required'));
      return;
    }
    const norm = normalizeOrigin(val);
    if (!norm) {
      showAutoSiteErrorFn(t(currentUiLocale, 'err_origin_invalid'));
      return;
    }
    confirmBtn.disabled = true;
    const ok = await commitAutoSiteFn(norm);
    confirmBtn.disabled = false;
    if (ok && draft.isConnected) draft.remove();
  };
  confirmBtn.addEventListener('click', doConfirm);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doConfirm();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      draft.remove();
    }
  });
  cancelBtn.addEventListener('click', () => draft.remove());

  row.appendChild(input);
  row.appendChild(confirmBtn);
  row.appendChild(cancelBtn);
  draft.appendChild(row);
  autoSitesList.prepend(draft);
  input.focus();
  if (prefill) input.select();
}

export function createAutoSiteCallbacks({
  autoSitesList,
  getAutoTranslateSites = () => [],
  setAutoTranslateSites = () => {},
  savedSettings = {},
  getSavedSettings,
  isSettingsLoaded = () => true,
  currentConsent = {},
  getCurrentConsent,
  currentUiLocale = 'vi',
  t,
  enableSiteForOrigin,
  loadConsent,
  refreshSiteDots,
  renderAutoSites,
  showAutoSiteError,
  hideAutoSiteError,
  markDirty,
  getSettingsNotLoadedMsg,
  quiesceAutosave
} = {}) {
  return {
    onEnable: async (site, enableBtn) => {
      if (typeof hideAutoSiteError === 'function') hideAutoSiteError();
      if (enableBtn) enableBtn.disabled = true;
      const res = await enableSiteForOrigin(site.origin);
      if (enableBtn) enableBtn.disabled = false;
      if (!res.ok && typeof showAutoSiteError === 'function') {
        showAutoSiteError(res.reason === 'permission'
          ? t(currentUiLocale, 'err_perm_site_needed', { origin: site.origin })
          : t(currentUiLocale, 'err_enable_site_failed', { origin: site.origin, error: (res.error && res.error.message) || t(currentUiLocale, 'err_cannot_save') }));
      }
      const consent = typeof getCurrentConsent === 'function' ? getCurrentConsent() : currentConsent;
      if (site.origin === consent?.siteOrigin && typeof loadConsent === 'function') {
        await loadConsent();
      }
      if (typeof refreshSiteDots === 'function') refreshSiteDots();
    },
    onModeChange: () => markDirty(),
    onAutoStartChange: () => {
      markDirty();
      if (typeof refreshSiteDots === 'function') refreshSiteDots();
    },
    onDelete: async (site, deleteBtn) => {
      if (typeof hideAutoSiteError === 'function') hideAutoSiteError();
      if (!isSettingsLoaded()) {
        if (typeof showAutoSiteError === 'function') showAutoSiteError(getSettingsNotLoadedMsg());
        return;
      }
      if (deleteBtn) deleteBtn.disabled = true;
      const hadPendingAutosave = typeof quiesceAutosave === 'function' ? Boolean(await quiesceAutosave()) : false;
      try {
        const sites = getAutoTranslateSites();
        const prevList = [...sites];
        const updatedList = sites.filter((s) => (s.origin || s) !== site.origin);

        setAutoTranslateSites(updatedList);
        const currentSaved = typeof getSavedSettings === 'function' ? getSavedSettings() : savedSettings;
        if (currentSaved) {
          currentSaved.autoTranslateSites = JSON.parse(JSON.stringify(updatedList));
        }

        const saveResp = await new Promise((resolve) => {
          chrome.runtime.sendMessage({
            action: 'SAVE_SETTINGS',
            settings: { autoTranslateSites: updatedList }
          }, resolve);
        });

        if (chrome.runtime.lastError || !saveResp || saveResp.error) {
          setAutoTranslateSites(prevList);
          const revertSaved = typeof getSavedSettings === 'function' ? getSavedSettings() : savedSettings;
          if (revertSaved) {
            revertSaved.autoTranslateSites = JSON.parse(JSON.stringify(prevList));
          }
          const err = saveResp?.error || chrome.runtime.lastError;
          if (typeof showAutoSiteError === 'function') {
            showAutoSiteError(t(currentUiLocale, 'err_delete_site_failed', { error: err?.message || t(currentUiLocale, 'err_cannot_save') }));
          }
          if (deleteBtn) deleteBtn.disabled = false;
          return;
        }

        const removedOrigin = extractOrigin(site.origin || site) || (site.origin || site);
        const stillHasOrigin = updatedList.some(
          (s) => (extractOrigin(s.origin || s) || (s.origin || s)) === removedOrigin
        );
        if (!stillHasOrigin && removedOrigin) {
          await new Promise((resolve) => {
            chrome.runtime.sendMessage({
              action: 'SET_SITE_ENABLED',
              origin: removedOrigin,
              enabled: false
            }, resolve);
          });
          if (typeof loadConsent === 'function') {
            await loadConsent();
          }
        }

        if (typeof renderAutoSites === 'function') renderAutoSites();
        if (typeof refreshSiteDots === 'function') refreshSiteDots();
      } finally {
        if (hadPendingAutosave && typeof markDirty === 'function') {
          markDirty();
        }
      }
    },
    onSourceLangChange: () => markDirty(),
    onTargetLangChange: () => markDirty(),
    onModelChange: () => markDirty(),
    onReasoningChange: () => markDirty()
  };
}

export function createAutoSitePanelController({
  elements,
  SVG_ICONS,
  SOURCE_LANGS,
  TARGET_LANGS,
  getLanguageLabel,
  populateSelect,
  primaryFavorites,
  renderAutoSitesList,
  updateAutoConsentWarningBannerModule,
  sendMsg,
  t,
  getState,
  setAutoTranslateSites,
  loadConsent,
  markDirty,
  getSettingsNotLoadedMsg,
  quiesceAutosave
}) {
  const { bannerAutoConsentWarning, bannerAutoWarningText, btnBannerEnableSite, btnBannerEnableSiteText, autoSiteError, autoSitesList } = elements;
  const showError = (msg) => showAutoSiteError(autoSiteError, msg);
  const hideError = () => hideAutoSiteError(autoSiteError);
  const enableSite = (origin) => enableSiteForOrigin(origin, sendMsg);
  const refreshDots = () => {
    const st = getState();
    return refreshSiteDots({ autoSitesList, autoTranslateSites: st.autoTranslateSites, currentUiLocale: st.currentUiLocale, t });
  };
  const updateWarningBanner = () => {
    const st = getState();
    updateAutoConsentWarningBannerModule({
      bannerAutoConsentWarning, bannerAutoWarningText, btnBannerEnableSite, btnBannerEnableSiteText,
      currentConsent: st.currentConsent, autoTranslateSites: st.autoTranslateSites, currentUiLocale: st.currentUiLocale, t
    });
  };
  const renderList = () => {
    const st = getState();
    // Re-renders triggered by model/favorite updates must not wipe an open add-site draft.
    const draft = autoSitesList ? autoSitesList.querySelector('.auto-site-draft') : null;
    const draftInput = draft ? draft.querySelector('input') : null;
    const hadDraftFocus = Boolean(draftInput && typeof document !== 'undefined' && document.activeElement === draftInput);
    const selStart = hadDraftFocus ? draftInput.selectionStart : null;
    const selEnd = hadDraftFocus ? draftInput.selectionEnd : null;
    if (draft && draft.parentNode) draft.parentNode.removeChild(draft);
    renderAutoSitesList({
      container: autoSitesList, autoTranslateSites: st.autoTranslateSites, currentUiLocale: st.currentUiLocale,
      SVG_ICONS, SOURCE_LANGS, TARGET_LANGS, getLanguageLabel, populateSelect, primaryFavorites,
      primaryModel: st.primaryModel, primaryReasoningEffort: st.primaryReasoningEffort,
      discoveredModels: st.discoveredModels,
      getFavoriteReasoning: st.getFavoriteReasoning,
      t, refreshSiteDots: refreshDots,
      callbacks: createAutoSiteCallbacks({
        autoSitesList,
        getAutoTranslateSites: () => getState().autoTranslateSites,
        setAutoTranslateSites,
        getSavedSettings: () => getState().savedSettings,
        isSettingsLoaded: () => getState().settingsLoaded,
        getCurrentConsent: () => getState().currentConsent,
        currentUiLocale: st.currentUiLocale, t, enableSiteForOrigin: enableSite, loadConsent,
        refreshSiteDots: refreshDots, renderAutoSites: renderList,
        showAutoSiteError: showError, hideAutoSiteError: hideError, markDirty,
        getSettingsNotLoadedMsg, quiesceAutosave
      })
    });
    if (draft && autoSitesList) {
      autoSitesList.prepend(draft);
      if (hadDraftFocus && draftInput) {
        try {
          draftInput.focus();
          if (selStart !== null && selEnd !== null) draftInput.setSelectionRange(selStart, selEnd);
        } catch {}
      }
    }
  };
  const commitSite = (norm) => {
    const st = getState();
    return commitAutoSite({
      norm, settingsLoaded: st.settingsLoaded, autoTranslateSites: st.autoTranslateSites,
      savedSettings: st.savedSettings, sendMsg, enableSiteForOriginFn: enableSite,
      currentConsent: st.currentConsent, loadConsent, renderAutoSites: renderList,
      refreshSiteDotsFn: refreshDots, showAutoSiteErrorFn: showError,
      getSettingsNotLoadedMsg, currentUiLocale: st.currentUiLocale, t, quiesceAutosave, markDirty
    });
  };
  const openDraft = () => {
    const st = getState();
    openDraftAutoSite({
      autoSitesList, activeTab: st.activeTab, autoTranslateSites: st.autoTranslateSites,
      currentUiLocale: st.currentUiLocale, SVG_ICONS, commitAutoSiteFn: commitSite,
      showAutoSiteErrorFn: showError, hideAutoSiteErrorFn: hideError, t
    });
  };
  return {
    updateAutoConsentWarningBanner: updateWarningBanner,
    showAutoSiteError: showError,
    hideAutoSiteError: hideError,
    enableSiteForOrigin: enableSite,
    refreshSiteDots: refreshDots,
    renderAutoSites: renderList,
    commitAutoSite: commitSite,
    openDraftAutoSite: openDraft
  };
}
